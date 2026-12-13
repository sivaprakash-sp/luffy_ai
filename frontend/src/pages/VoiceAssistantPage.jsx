import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AudioLines,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Radio,
  RotateCcw,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/Toast';
import MarkdownRenderer from '../components/MarkdownRenderer';

export default function VoiceAssistantPage() {
  const { addToast } = useToast();

  const [status, setStatus] = useState('idle'); // 'idle' | 'listening' | 'recording' | 'thinking' | 'speaking'
  const [transcript, setTranscript] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [conversationId, setConversationId] = useState(null);
  const [turns, setTurns] = useState([]);

  const [autoSpeak, setAutoSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [responseStyle, setResponseStyle] = useState('concise');
  const [language, setLanguage] = useState('English (US)');
  const [speechRate, setSpeechRate] = useState(1.0);
  const [voices, setVoices] = useState([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const analyserRafRef = useRef(null);
  const transcriptRef = useRef('');
  const handsFreeRef = useRef(false);
  const statusRef = useRef('idle');
  const fallbackToRecordingRef = useRef(false);

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Load browser Text-to-Speech voices
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices() || [];
      setVoices(list);
      if (!selectedVoiceURI && list.length > 0) {
        const preferred =
          list.find((v) => v.lang.startsWith('en') && v.localService) ||
          list.find((v) => v.lang.startsWith('en')) ||
          list[0];
        if (preferred) setSelectedVoiceURI(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.onvoiceschanged = null;
      }
      cleanupMicStreams();
    };
  }, []);

  const cleanupMicStreams = () => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if (statusRef.current === 'speaking') {
      setStatus('idle');
    }
  };

  const speakText = (textToSpeak) => {
    if (!textToSpeak || typeof window === 'undefined' || !window.speechSynthesis) {
      setStatus('idle');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    const chosenVoice = voices.find((v) => v.voiceURI === selectedVoiceURI);
    if (chosenVoice) utterance.voice = chosenVoice;
    utterance.rate = speechRate;
    utterance.pitch = 1.0;

    utterance.onstart = () => setStatus('speaking');
    utterance.onend = () => {
      setStatus('idle');
      if (handsFreeRef.current) {
        setTimeout(() => startVoiceCapture(), 350);
      }
    };
    utterance.onerror = () => setStatus('idle');

    setStatus('speaking');
    window.speechSynthesis.speak(utterance);
  };

  const submitToBackend = async ({ text = '', audioBlob = null }) => {
    const clean = (text || '').trim();
    if (!clean && !audioBlob) {
      setStatus('idle');
      return;
    }

    setStatus('thinking');
    setTranscript('');
    transcriptRef.current = '';

    try {
      const res = await api.voiceRespond({
        transcript: clean,
        conversationId,
        language,
        responseStyle,
        audioBlob,
      });

      setConversationId(res.conversation_id);
      setTurns((prev) => [
        ...prev,
        {
          id: res.user_message?.id || `u-${Date.now()}`,
          role: 'user',
          content: res.user_message?.content || clean || '🎤 Voice audio message',
          created_at: res.user_message?.created_at,
        },
        {
          id: res.assistant_message?.id || `a-${Date.now()}`,
          role: 'assistant',
          content: res.assistant_message?.content || '',
          speechText: res.speech_text || res.assistant_message?.content || '',
          created_at: res.assistant_message?.created_at,
        },
      ]);

      if (autoSpeak && res.speech_text) {
        speakText(res.speech_text);
      } else {
        setStatus('idle');
      }
    } catch (err) {
      setStatus('idle');
      addToast(err?.response?.data?.detail || err.message || 'Voice AI request failed.', 'error');
    }
  };

  const startAudioLevelMeter = (stream) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(dataArray);
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        setAudioLevel(Math.min(1, avg / 90));
        analyserRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // ignore audio meter if restricted
    }
  };

  // Fallback audio recording using MediaRecorder -> sends audio directly to Gemini
  const startAudioRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      addToast('Microphone recording is not available in this browser. Type your message below.', 'error');
      return;
    }
    try {
      stopSpeaking();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      startAudioLevelMeter(stream);

      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        cleanupMicStreams();
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          await submitToBackend({ audioBlob: blob });
        } else {
          setStatus('idle');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setStatus('recording');
    } catch (err) {
      cleanupMicStreams();
      setStatus('idle');
      addToast(err?.message || 'Microphone permission denied.', 'error');
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupMicStreams();
      setStatus('idle');
    }
  };

  const startVoiceCapture = () => {
    stopSpeaking();
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    // If Web Speech API is unavailable (e.g. Brave / Firefox), use MediaRecorder -> Gemini Audio!
    if (!SpeechRecognition) {
      startAudioRecording();
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = language === 'Japanese' ? 'ja-JP' : language === 'Spanish' ? 'es-ES' : language === 'French' ? 'fr-FR' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;

      transcriptRef.current = '';
      fallbackToRecordingRef.current = false;
      setTranscript('');

      rec.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript;
        }
        transcriptRef.current = combined;
        setTranscript(combined);
      };

      rec.onerror = (event) => {
        recognitionRef.current = null;
        if (event.error === 'network' || event.error === 'service-not-allowed') {
          fallbackToRecordingRef.current = true;
          startAudioRecording();
        } else if (event.error !== 'aborted') {
          setStatus('idle');
          addToast(`Speech recognition error: ${event.error}. Trying audio clip or text input.`, 'info');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (fallbackToRecordingRef.current) {
          fallbackToRecordingRef.current = false;
          return;
        }
        const finalText = transcriptRef.current.trim();
        if (finalText) {
          submitToBackend({ text: finalText });
        } else if (statusRef.current === 'listening') {
          setStatus('idle');
        }
      };

      recognitionRef.current = rec;
      setStatus('listening');
      rec.start();
    } catch {
      startAudioRecording();
    }
  };

  const handleMicToggle = () => {
    if (status === 'listening' && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (status === 'recording') {
      stopAudioRecording();
      return;
    }
    if (status === 'speaking') {
      stopSpeaking();
      return;
    }
    if (status === 'thinking') return;
    startVoiceCapture();
  };

  const handleTextSubmit = async (e) => {
    e.preventDefault();
    if (!typedInput.trim() || status === 'thinking') return;
    const text = typedInput.trim();
    setTypedInput('');
    await submitToBackend({ text });
  };

  const resetSession = () => {
    stopSpeaking();
    setConversationId(null);
    setTurns([]);
    setTranscript('');
  };

  const orbScale =
    status === 'listening' || status === 'recording'
      ? 1 + audioLevel * 0.22
      : status === 'speaking'
      ? 1.08
      : 1;

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-5xl mx-auto flex flex-col gap-gutter-lg">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
              Voice AI Assistant
            </h1>
            <p className="text-body-md text-on-surface-variant">
              Speak naturally with Luffy AI — real-time speech &amp; audio understanding powered by Gemini.
            </p>
          </div>
          <div className="flex items-center gap-gutter-xs">
            {conversationId && (
              <Link
                to={`/chat/${conversationId}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-surface-container border border-outline-variant text-label-md text-primary hover:border-primary"
              >
                <span>Open in Main Chat</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={resetSession}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-surface-container border border-outline-variant text-label-md text-on-surface-variant hover:text-on-surface hover:border-primary"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New Voice Session</span>
            </button>
          </div>
        </header>

        {/* Main Interactive Voice Orb + Controls */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
          <div className="lg:col-span-7 bg-surface border border-outline-variant rounded-xl p-gutter-lg md:p-gutter-xl flex flex-col items-center justify-between gap-gutter-lg relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.12)_0%,transparent_65%)] pointer-events-none" />

            {/* Status Pill */}
            <div className="relative z-10 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-container border border-outline-variant">
              <span
                className={`w-2 h-2 rounded-full ${
                  status === 'listening' || status === 'recording'
                    ? 'bg-success animate-ping'
                    : status === 'thinking'
                    ? 'bg-warning animate-pulse'
                    : status === 'speaking'
                    ? 'bg-primary animate-pulse'
                    : 'bg-on-surface-variant'
                }`}
              />
              <span className="font-label text-label-sm text-on-surface uppercase tracking-wider">
                {status === 'idle'
                  ? 'Ready · Tap Mic to Speak'
                  : status === 'listening'
                  ? 'Listening (Speech-to-Text)...'
                  : status === 'recording'
                  ? 'Recording Audio Clip · Tap to Send'
                  : status === 'thinking'
                  ? 'Luffy AI Thinking...'
                  : 'Speaking Response...'}
              </span>
            </div>

            {/* Animated Golden Orb */}
            <div className="relative z-10 flex items-center justify-center py-6">
              <motion.div
                animate={{
                  scale: status === 'idle' ? [1, 1.06, 1] : [orbScale, orbScale + 0.14, orbScale],
                  opacity: status === 'idle' ? 0.25 : 0.6,
                }}
                transition={{ duration: status === 'idle' ? 3 : 1.1, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute w-48 h-48 rounded-full border border-primary/50"
              />
              <motion.div
                animate={{
                  scale: status === 'idle' ? [1, 1.03, 1] : [orbScale + 0.05, orbScale + 0.22, orbScale + 0.05],
                  opacity: status === 'idle' ? 0.15 : 0.35,
                }}
                transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute w-60 h-60 rounded-full bg-gradient-to-tr from-primary/30 to-secondary/20 blur-xl"
              />

              <button
                type="button"
                onClick={handleMicToggle}
                disabled={status === 'thinking'}
                aria-label={
                  status === 'listening' || status === 'recording'
                    ? 'Stop listening'
                    : status === 'speaking'
                    ? 'Stop speaking'
                    : 'Start voice assistant'
                }
                className={`relative w-32 h-32 rounded-full flex flex-col items-center justify-center gap-1.5 border-2 shadow-2xl transition-all active:scale-95 ${
                  status === 'listening' || status === 'recording'
                    ? 'bg-gradient-to-br from-primary to-secondary text-on-primary border-secondary'
                    : status === 'thinking'
                    ? 'bg-surface-container-high text-primary border-primary/60 cursor-wait'
                    : status === 'speaking'
                    ? 'bg-primary-container text-primary border-primary'
                    : 'bg-surface-container text-primary border-primary/50 hover:border-primary hover:bg-surface-container-high'
                }`}
              >
                {status === 'thinking' ? (
                  <Loader2 className="w-9 h-9 animate-spin" />
                ) : status === 'listening' || status === 'recording' ? (
                  <Square className="w-8 h-8 fill-current" />
                ) : status === 'speaking' ? (
                  <AudioLines className="w-9 h-9 animate-pulse" />
                ) : (
                  <Mic className="w-9 h-9" />
                )}
                <span className="font-label text-label-sm">
                  {status === 'listening'
                    ? 'Stop'
                    : status === 'recording'
                    ? 'Send Audio'
                    : status === 'speaking'
                    ? 'Stop Voice'
                    : status === 'thinking'
                    ? 'Processing'
                    : 'Speak'}
                </span>
              </button>
            </div>

            {/* Live Transcript + Alternate Audio Record Button */}
            <div className="relative z-10 w-full flex flex-col items-center gap-3">
              {transcript ? (
                <p className="text-body-md text-secondary text-center bg-surface-container px-4 py-2 rounded-lg border border-primary/30 max-w-lg">
                  &ldquo;{transcript}&rdquo;
                </p>
              ) : (
                <p className="text-body-sm text-on-surface-variant text-center">
                  Tap <strong>Speak</strong> for live voice recognition, or record an audio clip directly for Gemini.
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={status === 'recording' ? stopAudioRecording : startAudioRecording}
                  disabled={status === 'thinking' || status === 'listening'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container border border-outline-variant text-label-sm text-on-surface-variant hover:text-primary hover:border-primary disabled:opacity-50"
                >
                  {status === 'recording' ? <MicOff className="w-3.5 h-3.5 text-error" /> : <Radio className="w-3.5 h-3.5 text-primary" />}
                  <span>{status === 'recording' ? 'Finish Audio Clip' : 'Record Direct Audio'}</span>
                </button>

                {status === 'speaking' && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-error/15 border border-error/50 text-label-sm text-error"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Mute Playback</span>
                  </button>
                )}
              </div>

              {/* Quick Text Fallback Input */}
              <form onSubmit={handleTextSubmit} className="w-full flex items-center gap-2 mt-1">
                <input
                  type="text"
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder="Or type a message to hear Luffy AI respond..."
                  className="flex-1 rounded-md bg-surface-container-low border border-outline-variant px-3 py-2 text-body-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!typedInput.trim() || status === 'thinking'}
                  aria-label="Send to Voice AI"
                  className="px-3.5 py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-sm disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>

          {/* Voice Settings Panel */}
          <aside className="lg:col-span-5 bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-title text-title-lg text-on-surface">Voice Controls</h2>

            <label className="flex items-center justify-between gap-2 py-1 cursor-pointer">
              <div>
                <p className="text-body-md text-on-surface">Auto-speak responses</p>
                <p className="text-body-sm text-on-surface-variant">Read Luffy AI replies aloud automatically</p>
              </div>
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="w-5 h-5 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2 py-1 cursor-pointer">
              <div>
                <p className="text-body-md text-on-surface">Hands-free loop</p>
                <p className="text-body-sm text-on-surface-variant">Listen again automatically after speaking</p>
              </div>
              <input
                type="checkbox"
                checked={handsFree}
                onChange={(e) => setHandsFree(e.target.checked)}
                className="w-5 h-5 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Response Style</span>
              <select
                value={responseStyle}
                onChange={(e) => setResponseStyle(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
              >
                <option value="concise">Concise Spoken (2–4 sentences)</option>
                <option value="detailed">Detailed Explanation</option>
              </select>
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
              >
                <option>English (US)</option>
                <option>Japanese</option>
                <option>Spanish</option>
                <option>French</option>
                <option>Tamil</option>
                <option>Hindi</option>
              </select>
            </label>

            {voices.length > 0 && (
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Voice Output</span>
                <select
                  value={selectedVoiceURI}
                  onChange={(e) => setSelectedVoiceURI(e.target.value)}
                  className="w-full rounded-md bg-surface-container-low border border-outline-variant px-3 py-2 text-body-sm text-on-surface focus:border-primary focus:outline-none"
                >
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="flex flex-col gap-gutter-xs">
              <div className="flex justify-between">
                <span className="font-label text-label-md text-on-surface">Speech Speed</span>
                <span className="text-label-sm text-primary tabular-nums">{speechRate.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min="0.8"
                max="1.4"
                step="0.1"
                value={speechRate}
                onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                className="accent-[#D4AF37]"
              />
            </label>
          </aside>
        </section>

        {/* Voice Conversation Transcript */}
        <section className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-lg text-on-surface">Voice Transcript</h2>

          {turns.length === 0 ? (
            <p className="text-body-md text-on-surface-variant py-6 text-center">
              Your voice conversation transcript will appear here and save automatically to MongoDB Chat History.
            </p>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              {turns.map((turn) =>
                turn.role === 'user' ? (
                  <div key={turn.id} className="flex justify-end">
                    <div className="bg-surface-container-high border border-outline-variant rounded-xl rounded-tr-sm px-4 py-3 max-w-xl">
                      <p className="text-body-md text-on-surface">{turn.content}</p>
                    </div>
                  </div>
                ) : (
                  <div key={turn.id} className="flex items-start gap-3">
                    <img
                      src="/assets/luffy-logo.jpg"
                      alt="Luffy AI"
                      className="w-8 h-8 rounded-md object-cover border border-primary/40 shrink-0 mt-1"
                    />
                    <div className="flex-1 bg-surface-container border border-outline-variant rounded-xl rounded-tl-sm p-4 flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="font-label text-label-sm text-primary">Luffy Voice AI</span>
                        <button
                          type="button"
                          onClick={() => speakText(turn.speechText || turn.content)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface border border-outline-variant text-label-sm text-on-surface-variant hover:text-primary hover:border-primary"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Replay Voice</span>
                        </button>
                      </div>
                      <MarkdownRenderer content={turn.content} />
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
