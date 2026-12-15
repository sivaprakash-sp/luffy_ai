import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUp,
  AudioLines,
  BarChart3,
  Clock,
  Code2,
  Compass,
  FileText,
  Flame,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  PenLine,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useToast } from '../components/Toast';
import { AI_TOOLS_META } from '../config/toolsConfig';
import ToolWorkspaceModal from '../components/ToolWorkspaceModal';

const SUGGESTED_PROMPTS = [
  {
    title: 'Architect a SaaS Billing API',
    desc: 'Design webhook retries, idempotency keys, and usage metering tables.',
    prompt: 'Design a resilient SaaS billing API with webhook signature verification, idempotency keys, and usage metering tables.',
    icon: Compass,
    accent: 'text-primary',
  },
  {
    title: 'Summarize Q4 Research PDF',
    desc: 'Extract key risks, metrics, and executive takeaways in 5 bullet points.',
    prompt: 'Help me summarize a quarterly research document into 5 executive bullet points highlighting risks, KPIs, and next steps.',
    icon: FileText,
    accent: 'text-secondary',
  },
  {
    title: 'Draft Launch Announcement',
    desc: 'Write a crisp product changelog post with clear developer highlights.',
    prompt: 'Draft a crisp, developer-focused product launch announcement and changelog for a new AI workspace release.',
    icon: PenLine,
    accent: 'text-primary',
  },
];

const QUICK_TOOLS = [
  { id: 'code-generator', icon: Code2 },
  { id: 'image-generator', icon: ImageIcon },
  { id: 'pdf-assistant', icon: FileText },
  { id: 'data-analyst', icon: BarChart3 },
];

export default function HomeDashboardPage() {
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [prompt, setPrompt] = useState('');
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [listening, setListening] = useState(false);
  const [recentChats, setRecentChats] = useState([]);
  const [kpis, setKpis] = useState({
    total_conversations: 0,
    total_messages: 0,
    hours_saved: 0,
    active_streak_days: 0,
  });
  const [activeTool, setActiveTool] = useState(null);
  const [startingChat, setStartingChat] = useState(false);
  const recognitionRef = useRef(null);

  const firstName =
    (profile?.display_name || user?.displayName || user?.email?.split('@')[0] || 'Friend').split(' ')[0];

  const loadDashboardData = async () => {
    try {
      const [convs, analytics] = await Promise.all([
        api.listConversations({ limit: 4 }),
        api.getAnalyticsOverview('weekly'),
      ]);
      setRecentChats(Array.isArray(convs) ? convs : []);
      if (analytics?.kpis && typeof analytics.kpis.total_conversations === 'number') {
        setKpis(analytics.kpis);
      }
    } catch {
      // Backend may still be starting or unconfigured
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const launchChatWithPrompt = async (initialPrompt, files = []) => {
    const clean = (initialPrompt || '').trim();
    if (!clean && files.length === 0) return;
    const effectivePrompt = clean || 'Analyze the attached file(s) and respond helpfully.';
    setStartingChat(true);
    try {
      const titleSeed = clean || files[0]?.name || 'New Chat';
      const conv = await api.createConversation({
        title: titleSeed.slice(0, 58) + (titleSeed.length > 58 ? '...' : ''),
        tool_id: 'general',
      });
      navigate(`/chat/${conv.id}`, {
        state: { initialPrompt: effectivePrompt, initialFiles: files },
      });
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not start chat.', 'error');
    } finally {
      setStartingChat(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!prompt.trim() && attachedFiles.length === 0) {
      addToast('Type a prompt or attach a file to ask Luffy AI.', 'info');
      return;
    }
    launchChatWithPrompt(prompt, attachedFiles);
  };

  const toggleVoice = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      addToast('Voice input is not supported in this browser.', 'error');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const formatTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-5xl mx-auto flex flex-col gap-section">
        {/* Personalized Welcome & Large AI Greeting */}
        <section className="flex flex-col items-center text-center gap-gutter-md pt-gutter-sm">
          <div className="inline-flex items-center gap-gutter-sm px-3 py-1.5 rounded-full bg-surface-container border border-outline-variant">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="font-label text-label-sm text-on-surface-variant">Welcome back, {firstName}</span>
          </div>

          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-on-surface text-balance max-w-2xl">
            Hello! I&apos;m Luffy AI. What would you like to explore today?
          </h1>

          {/* Central AI Prompt Input Box */}
          <form onSubmit={handleSubmit} className="w-full max-w-3xl mt-2">
            <div className="bg-surface border border-outline-variant focus-within:border-primary rounded-xl p-3 md:p-4 shadow-xl transition-colors">
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder="Ask Luffy AI anything, paste code, or drop a document..."
                className="w-full bg-transparent border-0 text-body-lg text-on-surface placeholder:text-on-surface-variant focus:ring-0 focus:outline-none resize-none p-1"
              />

              {attachedFiles.length > 0 && (
                <div className="flex flex-wrap gap-2 pb-2">
                  {attachedFiles.map((f, idx) => (
                    <span
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-high border border-outline-variant text-label-sm text-on-surface"
                    >
                      {f.name}
                      <button
                        type="button"
                        onClick={() => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-on-surface-variant hover:text-error"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-2 border-t border-outline-variant/60">
                <div className="flex items-center gap-gutter-xs">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors">
                    <Paperclip className="w-4 h-4" />
                    <span className="text-label-sm">Attach</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf,.txt,.md,.csv,.json,.py,.js,.ts,.jsx,.tsx,.sql,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const selected = Array.from(e.target.files || []);
                        if (selected.length) setAttachedFiles((prev) => [...prev, ...selected]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={toggleVoice}
                    aria-label="Voice input"
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors ${
                      listening
                        ? 'bg-primary-container text-on-primary-container border border-primary'
                        : 'bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span className="text-label-sm">{listening ? 'Listening...' : 'Voice'}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/voice')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container hover:bg-surface-container-high border border-primary/30 text-primary hover:text-secondary transition-colors"
                >
                  <AudioLines className="w-4 h-4" />
                  <span className="text-label-sm">Voice AI Mode</span>
                </button>
                <button
                  type="submit"
                  disabled={startingChat}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label hover:opacity-90 active:scale-95 transition-transform disabled:opacity-60"
                >
                  <span className="text-label-lg">{startingChat ? 'Starting...' : 'Ask Luffy'}</span>
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Usage Statistics Row (Live MongoDB KPIs) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-md items-stretch">
          <article className="bg-surface border border-outline-variant rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
            <div className="flex items-center justify-between">
              <span className="text-label-md text-on-surface-variant">Conversations</span>
              <MessageSquare className="w-4 h-4 text-primary" />
            </div>
            <p className="font-headline text-headline-md text-on-surface tabular-nums">
              {kpis.total_conversations.toLocaleString()}
            </p>
          </article>

          <article className="bg-surface border border-outline-variant rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
            <div className="flex items-center justify-between">
              <span className="text-label-md text-on-surface-variant">Messages Sent</span>
              <Zap className="w-4 h-4 text-secondary" />
            </div>
            <p className="font-headline text-headline-md text-on-surface tabular-nums">
              {kpis.total_messages.toLocaleString()}
            </p>
          </article>

          <article className="bg-surface border border-outline-variant rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
            <div className="flex items-center justify-between">
              <span className="text-label-md text-on-surface-variant">Hours Saved</span>
              <Clock className="w-4 h-4 text-primary" />
            </div>
            <p className="font-headline text-headline-md text-on-surface tabular-nums">{kpis.hours_saved} hrs</p>
          </article>

          <article className="bg-surface border border-outline-variant rounded-lg p-gutter-md flex flex-col justify-between gap-gutter-xs h-full">
            <div className="flex items-center justify-between">
              <span className="text-label-md text-on-surface-variant">Active Streak</span>
              <Flame className="w-4 h-4 text-secondary" />
            </div>
            <p className="font-headline text-headline-md text-on-surface tabular-nums">
              {kpis.active_streak_days} {kpis.active_streak_days === 1 ? 'Day' : 'Days'}
            </p>
          </article>
        </section>

        {/* Suggested Prompt Cards */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-on-surface">Suggested Prompts</h2>
            <Link to="/chat" className="text-label-md text-primary hover:text-secondary transition-colors">
              Open Blank Chat
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
            {SUGGESTED_PROMPTS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => launchChatWithPrompt(item.prompt)}
                  className="text-left bg-surface-container border border-outline-variant rounded-lg p-gutter-md flex flex-col gap-gutter-sm hover:border-primary hover:bg-surface-container-high transition-colors h-full"
                >
                  <header className="flex items-center gap-gutter-sm">
                    <Icon className={`w-4 h-4 shrink-0 ${item.accent}`} />
                    <h3 className="font-title text-title-md text-on-surface">{item.title}</h3>
                  </header>
                  <p className="text-body-sm text-on-surface-variant">{item.desc}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Two-Column Lower Section: Recent Conversations & Quick AI Tools */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">
          {/* Recent Conversations */}
          <div className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md h-full">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-on-surface">Recent Conversations</h2>
              <Link to="/history" className="text-label-md text-primary hover:text-secondary">
                View All
              </Link>
            </div>

            {recentChats.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-2">
                <Sparkles className="w-7 h-7 text-primary/70" />
                <p className="text-body-md text-on-surface-variant">
                  No conversations yet. Ask Luffy AI above or launch a tool to begin!
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {recentChats.map((chat) => (
                  <Link
                    key={chat.id}
                    to={`/chat/${chat.id}`}
                    className="flex items-center justify-between gap-gutter-sm p-3 rounded-md bg-surface-container hover:bg-surface-container-high border border-outline-variant/60 hover:border-primary transition-colors"
                  >
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <MessageSquare className="w-4 h-4 text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="font-title text-title-md text-on-surface truncate">{chat.title}</p>
                        <p className="text-body-sm text-on-surface-variant truncate">
                          {chat.last_message_preview || chat.topic}
                        </p>
                      </div>
                    </div>
                    <span className="text-label-sm text-on-surface-variant tabular-nums shrink-0">
                      {formatTime(chat.updated_at)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Quick Access to AI Tools & Featured Capabilities */}
          <div className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md h-full">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-on-surface">Quick Access &amp; Capabilities</h2>
              <Link to="/tools" className="text-label-md text-primary hover:text-secondary">
                Explore Tools
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              {QUICK_TOOLS.map(({ id, icon: Icon }) => {
                const toolMeta = AI_TOOLS_META.find((t) => t.id === id);
                if (!toolMeta) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTool(toolMeta)}
                    className="text-left flex items-center gap-gutter-sm p-3 rounded-md bg-surface-container border border-outline-variant/60 hover:border-primary transition-colors"
                  >
                    <div className="w-10 h-10 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-label text-label-lg text-on-surface truncate">{toolMeta.name}</p>
                      <p className="text-body-sm text-on-surface-variant truncate">{toolMeta.shortDesc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-auto pt-gutter-sm border-t border-outline-variant flex items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-xs">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <span className="text-body-sm text-on-surface-variant">Gemini AI Reasoning Engine Active</span>
              </div>
              <span className="text-label-sm text-primary tabular-nums">Multi-Turn Context</span>
            </div>
          </div>
        </section>
      </div>

      {activeTool && (
        <ToolWorkspaceModal
          tool={activeTool}
          onClose={() => setActiveTool(null)}
          onCompleted={loadDashboardData}
        />
      )}
    </main>
  );
}
