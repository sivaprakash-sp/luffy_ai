import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  Copy,
  Mic,
  MicOff,
  Paperclip,
  Pin,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useToast } from '../components/Toast';
import MarkdownRenderer from '../components/MarkdownRenderer';

export default function MainChatPage() {
  const { conversationId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { addToast } = useToast();

  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [modelName, setModelName] = useState('Gemini AI');

  const bottomRef = useRef(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const initialTriggeredRef = useRef(false);

  const avatarSrc = profile?.photo_url || user?.photoURL || '/assets/default-avatar.jpg';

  useEffect(() => {
    api.health()
      .then((h) => {
        if (h?.gemini_model) setModelName(h.gemini_model);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  useEffect(() => {
    if (!conversationId) {
      setConversation(null);
      setMessages([]);
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    Promise.all([api.getConversation(conversationId), api.listMessages(conversationId)])
      .then(([conv, msgs]) => {
        if (cancelled) return;
        setConversation(conv);
        setMessages(msgs || []);
      })
      .catch((err) => {
        if (!cancelled) addToast(err?.response?.data?.detail || 'Failed to load conversation.', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  // If navigated from HomeDashboard with initialPrompt, stream it immediately
  // Or from Smart Prompt Improver ("Use Prompt") via autoSendPrompt
  useEffect(() => {
    const state = location.state;
    if (conversationId && state?.initialPrompt && !initialTriggeredRef.current) {
      initialTriggeredRef.current = true;
      const initialPrompt = state.initialPrompt;
      const initialFiles = state.initialFiles || [];
      navigate(location.pathname, { replace: true, state: null });
      sendStreamMessage(conversationId, initialPrompt, initialFiles);
      return;
    }

    if (!conversationId && state?.autoSendPrompt && !initialTriggeredRef.current) {
      initialTriggeredRef.current = true;
      const incoming = state.autoSendPrompt.trim();
      setInput(incoming);
      navigate('/chat', { replace: true, state: null });
      if (incoming) {
        api
          .createConversation({
            title: incoming.slice(0, 58) + (incoming.length > 58 ? '...' : ''),
          })
          .then((created) => {
            setConversation(created);
            navigate(`/chat/${created.id}`, { replace: true });
            return sendStreamMessage(created.id, incoming, []);
          })
          .catch((err) => {
            addToast(err?.response?.data?.detail || 'Could not start chat from improved prompt.', 'error');
          });
      }
    }
  }, [conversationId, location.state]);

  const sendStreamMessage = async (targetConvId, text, attachedList = []) => {
    const clean = (text || '').trim();
    if (!clean && attachedList.length === 0) return;
    const effectiveText = clean || 'Analyze the attached file(s) and respond helpfully.';

    setStreaming(true);
    setStreamingText('');
    setInput('');
    setFiles([]);

    let tempUserMsgId = `temp-${Date.now()}`;
    const optimisticUser = {
      id: tempUserMsgId,
      role: 'user',
      content: effectiveText,
      attachments: attachedList.map((f) => ({ filename: f.name })),
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      let acc = '';
      await api.streamChatMessage({
        conversationId: targetConvId,
        content: effectiveText,
        files: attachedList,
        onEvent: (evt) => {
          if (evt.type === 'user_message' && evt.message) {
            setMessages((prev) => prev.map((m) => (m.id === tempUserMsgId ? evt.message : m)));
          } else if (evt.type === 'chunk') {
            acc += evt.text || '';
            setStreamingText(acc);
          } else if (evt.type === 'error') {
            addToast(evt.detail || 'Gemini streaming error.', 'error');
          } else if (evt.type === 'done' && evt.message) {
            setStreamingText('');
            setMessages((prev) => [...prev, evt.message]);
            if (evt.conversation_title) {
              setConversation((prev) =>
                prev ? { ...prev, title: evt.conversation_title, topic: evt.topic || prev.topic } : prev
              );
            }
          }
        },
      });
    } catch (err) {
      addToast(err.message || 'Failed to get AI response.', 'error');
      setStreamingText('');
    } finally {
      setStreaming(false);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (streaming) return;
    const clean = input.trim();
    if (!clean && files.length === 0) return;

    let targetId = conversationId;
    if (!targetId) {
      try {
        const titleSeed = clean || files[0]?.name || 'Attached File';
        const created = await api.createConversation({
          title: titleSeed.slice(0, 58) + (titleSeed.length > 58 ? '...' : ''),
        });
        setConversation(created);
        targetId = created.id;
        navigate(`/chat/${created.id}`, { replace: true });
      } catch (err) {
        addToast(err?.response?.data?.detail || 'Could not create conversation.', 'error');
        return;
      }
    }

    await sendStreamMessage(targetId, clean, files);
  };

  const handleRegenerate = async () => {
    if (!conversationId || streaming) return;
    setStreaming(true);
    try {
      const updatedMsg = await api.regenerateLast(conversationId);
      setMessages((prev) => {
        const copy = [...prev];
        const lastIdx = copy.length - 1;
        if (lastIdx >= 0 && copy[lastIdx].role === 'assistant') {
          copy[lastIdx] = updatedMsg;
        } else {
          copy.push(updatedMsg);
        }
        return copy;
      });
      addToast('Response regenerated.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not regenerate response.', 'error');
    } finally {
      setStreaming(false);
    }
  };

  const handleFeedback = async (msg, nextType) => {
    const newVal = msg.feedback === nextType ? null : nextType;
    try {
      const updated = await api.updateFeedback(msg.id, newVal);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
    } catch (err) {
      addToast('Failed to save feedback.', 'error');
    }
  };

  const handleCopy = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      addToast('Clipboard unavailable.', 'error');
    }
  };

  const togglePin = async () => {
    if (!conversation) return;
    try {
      const updated = await api.updateConversation(conversation.id, { is_pinned: !conversation.is_pinned });
      setConversation(updated);
      addToast(updated.is_pinned ? 'Conversation pinned.' : 'Conversation unpinned.', 'info');
    } catch {
      addToast('Could not update pin state.', 'error');
    }
  };

  const toggleFavourite = async () => {
    if (!conversation) return;
    try {
      const updated = await api.updateConversation(conversation.id, {
        is_favourite: !conversation.is_favourite,
      });
      setConversation(updated);
    } catch {
      addToast('Could not update favourite state.', 'error');
    }
  };

  const handleDeleteChat = async () => {
    if (!conversation) return;
    try {
      await api.deleteConversation(conversation.id);
      addToast('Conversation deleted.', 'success');
      navigate('/chat', { replace: true });
    } catch {
      addToast('Could not delete conversation.', 'error');
    }
  };

  const startDirectAudioMessage = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      addToast('Voice recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecordingAudio(false);
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const audioFile = new File([blob], 'voice-message.webm', { type: blob.type || 'audio/webm' });
          let targetId = conversationId;
          if (!targetId) {
            try {
              const created = await api.createConversation({ title: 'Voice Message' });
              setConversation(created);
              targetId = created.id;
              navigate(`/chat/${created.id}`, { replace: true });
            } catch (err) {
              addToast(err?.response?.data?.detail || 'Could not start conversation.', 'error');
              return;
            }
          }
          await sendStreamMessage(targetId, input.trim() || 'Listen to this voice message and respond.', [audioFile]);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingAudio(true);
      addToast('Recording voice message... Tap mic again to send.', 'info');
    } catch (err) {
      setRecordingAudio(false);
      addToast(err?.message || 'Microphone permission denied.', 'error');
    }
  };

  const toggleVoice = () => {
    if (recordingAudio && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      startDirectAudioMessage();
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = (event) => {
      setListening(false);
      if (event.error === 'network' || event.error === 'service-not-allowed') {
        startDirectAudioMessage();
      } else {
        addToast(`Voice input error: ${event.error}`, 'error');
      }
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const formatTime = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col min-h-screen pb-16 lg:pb-0">
      {/* Chat Header */}
      <header className="sticky top-0 z-20 bg-background/90 backdrop-blur-md border-b border-outline-variant px-gutter-md md:px-gutter-xl py-3.5 flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <h1 className="font-title text-title-lg text-on-surface truncate">
            {conversation?.title || 'New Conversation'}
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-surface-container-high border border-outline-variant text-label-sm text-primary shrink-0">
            {modelName}
          </span>
        </div>

        {conversation && (
          <div className="flex items-center gap-gutter-xs">
            <button
              type="button"
              onClick={togglePin}
              aria-label="Pin conversation"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                conversation.is_pinned
                  ? 'bg-primary-container border-primary text-primary'
                  : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary'
              }`}
            >
              <Pin className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleFavourite}
              aria-label="Favourite conversation"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                conversation.is_favourite
                  ? 'bg-primary-container border-primary text-primary'
                  : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary'
              }`}
            >
              <Star className={`w-4 h-4 ${conversation.is_favourite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleDeleteChat}
              aria-label="Delete conversation"
              className="w-9 h-9 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:text-error hover:border-error flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </header>

      {/* Spacious Conversation Stream */}
      <main className="flex-1 px-gutter-md md:px-gutter-xl py-gutter-lg overflow-y-auto">
        <div className="max-w-3xl mx-auto flex flex-col gap-gutter-lg">
          {loadingMessages ? (
            <div className="py-16 text-center text-on-surface-variant">Loading conversation...</div>
          ) : messages.length === 0 && !streaming ? (
            <div className="py-16 flex flex-col items-center text-center gap-gutter-md">
              <img
                src="/assets/luffy-logo.jpg"
                alt="Luffy AI"
                className="w-16 h-16 rounded-xl object-cover border border-primary/40 shadow-lg"
              />
              <div className="max-w-md flex flex-col gap-2">
                <h2 className="font-headline text-headline-md text-on-surface">Start a conversation with Luffy AI</h2>
                <p className="text-body-md text-on-surface-variant">
                  Ask questions, debug code, upload PDFs or CSVs, or use voice input. All conversations persist securely in MongoDB.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 mt-2">
                {[
                  'Explain React Server Components simply',
                  'Write a FastAPI rate limiter middleware',
                  'Create a 7-day machine learning study plan',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setInput(sample)}
                    className="px-3.5 py-2 rounded-full bg-surface-container border border-outline-variant hover:border-primary text-body-sm text-on-surface transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 inline mr-1.5 text-primary" />
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex items-start justify-end gap-gutter-sm">
                  <div className="bg-surface-container-high border border-outline-variant rounded-xl rounded-tr-sm px-gutter-md py-3.5 max-w-xl">
                    <p className="text-body-md text-on-surface whitespace-pre-wrap">{msg.content}</p>
                    {msg.attachments?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {msg.attachments.map((att, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 rounded-full bg-surface-container text-label-sm text-secondary border border-outline-variant"
                          >
                            📎 {att.filename}
                          </span>
                        ))}
                      </div>
                    )}
                    <span className="block text-label-sm text-on-surface-variant tabular-nums mt-1.5 text-right">
                      {formatTime(msg.created_at)}
                    </span>
                  </div>
                  <img
                    src={avatarSrc}
                    alt="You"
                    onError={(e) => {
                      e.currentTarget.src = '/assets/default-avatar.jpg';
                    }}
                    className="w-8 h-8 rounded-full object-cover shrink-0 mt-1 border border-outline-variant"
                  />
                </div>
              ) : (
                <article key={msg.id} className="flex items-start gap-gutter-sm">
                  <img
                    src="/assets/luffy-logo.jpg"
                    alt="Luffy AI"
                    className="w-8 h-8 rounded-md object-cover bg-on-background border border-primary/40 shrink-0 mt-1"
                  />
                  <div className="flex-1 min-w-0 flex flex-col gap-gutter-sm">
                    <div className="bg-surface border border-outline-variant rounded-xl rounded-tl-sm p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md">
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <span className="font-label text-label-md text-primary">Luffy AI</span>
                        <span className="text-label-sm text-on-surface-variant tabular-nums">
                          {formatTime(msg.created_at)}
                        </span>
                      </div>
                      <MarkdownRenderer content={msg.content} />
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-gutter-xs px-1">
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        aria-label="Copy response"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary transition-colors"
                      >
                        {copiedId === msg.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span className="text-label-sm">{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      {idx === messages.length - 1 && (
                        <button
                          type="button"
                          onClick={handleRegenerate}
                          disabled={streaming}
                          aria-label="Regenerate response"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary transition-colors disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span className="text-label-sm">Regenerate</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (!window.speechSynthesis) return;
                          window.speechSynthesis.cancel();
                          const cleanText = (msg.content || '').replace(/```[\s\S]*?```/g, 'Code snippet.').replace(/[*`#]/g, '');
                          window.speechSynthesis.speak(new SpeechSynthesisUtterance(cleanText));
                        }}
                        aria-label="Read response aloud"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary transition-colors"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span className="text-label-sm">Listen</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleFeedback(msg, 'like')}
                        aria-label="Like response"
                        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                          msg.feedback === 'like'
                            ? 'bg-primary-container border-primary text-primary'
                            : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-primary hover:border-primary'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleFeedback(msg, 'dislike')}
                        aria-label="Dislike response"
                        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                          msg.feedback === 'dislike'
                            ? 'bg-error/20 border-error text-error'
                            : 'bg-surface-container border-outline-variant text-on-surface-variant hover:text-error hover:border-error'
                        }`}
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              )
            )
          )}

          {/* Live Streaming Bubble & Typing Indicator */}
          {streaming && (
            <article className="flex items-start gap-gutter-sm">
              <img
                src="/assets/luffy-logo.jpg"
                alt="Luffy AI"
                className="w-8 h-8 rounded-md object-cover bg-on-background border border-primary/40 shrink-0 mt-1"
              />
              <div className="flex-1 min-w-0">
                {streamingText ? (
                  <div className="bg-surface border border-primary/40 rounded-xl rounded-tl-sm p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-sm">
                    <span className="font-label text-label-md text-primary">Luffy AI · Streaming</span>
                    <MarkdownRenderer content={streamingText} />
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-gutter-sm px-gutter-md py-2.5 rounded-full bg-surface border border-outline-variant">
                    <div className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-primary animate-bounce" />
                      <span className="w-2 h-2 rounded-full bg-secondary animate-bounce [animation-delay:0.15s]" />
                      <span className="w-2 h-2 rounded-full bg-primary animate-bounce [animation-delay:0.3s]" />
                    </div>
                    <span className="text-body-sm text-on-surface-variant">Luffy AI is thinking...</span>
                  </div>
                )}
              </div>
            </article>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      {/* Sticky Bottom Prompt Input */}
      <div className="sticky bottom-14 lg:bottom-0 z-20 bg-gradient-to-t from-background via-background to-background/80 px-gutter-md md:px-gutter-xl py-3">
        <form onSubmit={handleSend} className="max-w-3xl mx-auto flex flex-col gap-2">
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2 px-1">
              {files.map((f, idx) => {
                const isImg = f.type?.startsWith('image/');
                return (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-surface border border-primary/40 text-label-sm text-on-surface"
                  >
                    {isImg && (
                      <img
                        src={URL.createObjectURL(f)}
                        alt={f.name}
                        className="w-7 h-7 rounded object-cover border border-outline-variant"
                      />
                    )}
                    <span className="max-w-[160px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-on-surface-variant hover:text-error"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-gutter-sm bg-surface border border-outline-variant focus-within:border-primary rounded-xl px-3 py-2 shadow-xl transition-colors">
            <label
              aria-label="Attach file"
              className="cursor-pointer w-9 h-9 rounded-full text-on-surface-variant hover:text-primary hover:bg-surface-container flex items-center justify-center shrink-0 transition-colors"
            >
              <Paperclip className="w-4 h-4" />
              <input
                type="file"
                multiple
                accept="image/*,.pdf,.txt,.md,.csv,.json,.py,.js,.ts,.jsx,.tsx,.sql,audio/*"
                className="hidden"
                onChange={(e) => {
                  const selected = Array.from(e.target.files || []);
                  if (selected.length) setFiles((prev) => [...prev, ...selected]);
                  e.target.value = '';
                }}
              />
            </label>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={files.length > 0 ? 'Add a question about your attachment (optional)...' : 'Message Luffy AI...'}
              disabled={streaming}
              className="flex-1 bg-transparent border-0 text-body-md text-on-surface placeholder:text-on-surface-variant focus:ring-0 focus:outline-none py-2"
            />

            <button
              type="button"
              onClick={toggleVoice}
              aria-label="Voice input"
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                listening || recordingAudio
                  ? 'bg-primary-container text-primary animate-pulse'
                  : 'text-on-surface-variant hover:text-primary hover:bg-surface-container'
              }`}
            >
              {listening || recordingAudio ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="submit"
              disabled={streaming || (!input.trim() && files.length === 0)}
              aria-label="Send message"
              className="w-10 h-10 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary flex items-center justify-center shrink-0 hover:opacity-90 active:scale-95 transition-transform disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
