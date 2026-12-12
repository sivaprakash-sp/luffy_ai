import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, MessageSquare, Pencil, Pin, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/Toast';

export default function ChatHistoryPage() {
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all'); // 'all' | 'pinned' | 'fav'
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');

  const loadChats = async () => {
    setLoading(true);
    try {
      const data = await api.listConversations({ limit: 200 });
      setConversations(data || []);
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to load chat history.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChats();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (tab === 'pinned' && !c.is_pinned) return false;
      if (tab === 'fav' && !c.is_favourite) return false;
      if (!q) return true;
      return (
        (c.title || '').toLowerCase().includes(q) ||
        (c.topic || '').toLowerCase().includes(q) ||
        (c.last_message_preview || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, query, tab]);

  const groups = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86400000;
    const sevenDaysStart = todayStart - 7 * 86400000;

    const pinned = [];
    const today = [];
    const yesterday = [];
    const last7Days = [];
    const earlier = [];

    for (const chat of filtered) {
      if (chat.is_pinned) {
        pinned.push(chat);
        continue;
      }
      const ts = new Date(chat.updated_at).getTime();
      if (ts >= todayStart) today.push(chat);
      else if (ts >= yesterdayStart) yesterday.push(chat);
      else if (ts >= sevenDaysStart) last7Days.push(chat);
      else earlier.push(chat);
    }

    return [
      { key: 'pinned', label: 'Pinned Chats', isPinnedHeader: true, items: pinned },
      { key: 'today', label: 'Today', items: today },
      { key: 'yesterday', label: 'Yesterday', items: yesterday },
      { key: 'last7', label: 'Last 7 Days', items: last7Days },
      { key: 'earlier', label: 'Earlier', items: earlier },
    ].filter((g) => g.items.length > 0);
  }, [filtered]);

  const togglePin = async (chat) => {
    try {
      const updated = await api.updateConversation(chat.id, { is_pinned: !chat.is_pinned });
      setConversations((prev) => prev.map((c) => (c.id === chat.id ? updated : c)));
    } catch {
      addToast('Could not update pin state.', 'error');
    }
  };

  const toggleFav = async (chat) => {
    try {
      const updated = await api.updateConversation(chat.id, { is_favourite: !chat.is_favourite });
      setConversations((prev) => prev.map((c) => (c.id === chat.id ? updated : c)));
    } catch {
      addToast('Could not update favourite state.', 'error');
    }
  };

  const saveRename = async (chat) => {
    const clean = editTitle.trim();
    if (!clean) return;
    try {
      const updated = await api.updateConversation(chat.id, { title: clean });
      setConversations((prev) => prev.map((c) => (c.id === chat.id ? updated : c)));
      setEditingId(null);
      addToast('Conversation renamed.', 'success');
    } catch {
      addToast('Could not rename conversation.', 'error');
    }
  };

  const handleDelete = async (chat) => {
    try {
      await api.deleteConversation(chat.id);
      setConversations((prev) => prev.filter((c) => c.id !== chat.id));
      addToast('Conversation deleted.', 'success');
    } catch {
      addToast('Could not delete conversation.', 'error');
    }
  };

  const formatTimestamp = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-5xl mx-auto flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
              Chat History
            </h1>
            <p className="text-body-md text-on-surface-variant">
              Search, pin, rename, and organize all your past Luffy AI conversations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/chat')}
            className="self-start md:self-auto inline-flex items-center gap-gutter-xs px-gutter-md py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </header>

        {/* Search & Filter Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-gutter-md">
          <div className="relative flex-1 max-w-md flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations by title or topic..."
              className="w-full rounded-md bg-surface border border-outline-variant pl-11 pr-gutter-md py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
            />
          </div>
          <div className="flex items-center gap-gutter-xs">
            {[
              { id: 'all', label: 'All' },
              { id: 'pinned', label: 'Pinned' },
              { id: 'fav', label: 'Favourites' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2 rounded-full font-label text-label-md transition-colors ${
                  tab === t.id
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation Groups or Empty State */}
        {loading ? (
          <div className="py-16 text-center text-on-surface-variant">Loading conversations...</div>
        ) : groups.length === 0 ? (
          <section className="bg-surface border border-outline-variant rounded-xl p-gutter-xl text-center flex flex-col items-center justify-center gap-gutter-md py-16">
            <svg className="w-24 h-24 text-primary" viewBox="0 0 96 96" fill="none" aria-hidden="true">
              <circle cx="48" cy="48" r="40" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeDasharray="6 6" />
              <rect x="26" y="30" width="44" height="32" rx="8" stroke="currentColor" strokeWidth="2.5" />
              <path d="M36 44H60M36 52H50" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="70" cy="28" r="6" fill="currentColor" />
            </svg>
            <div className="flex flex-col gap-gutter-xs max-w-sm">
              <h2 className="font-headline text-headline-sm text-on-surface">No conversations found</h2>
              <p className="text-body-md text-on-surface-variant">
                Try adjusting your search keywords or start a fresh conversation with Luffy AI.
              </p>
            </div>
            <Link
              to="/chat"
              className="inline-flex items-center gap-gutter-xs px-gutter-lg py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span className="text-label-lg">Start New Chat</span>
            </Link>
          </section>
        ) : (
          <div className="flex flex-col gap-gutter-lg">
            {groups.map((group) => (
              <section key={group.key} className="flex flex-col gap-gutter-sm">
                <div className="flex items-center gap-gutter-xs">
                  {group.isPinnedHeader && <Pin className="w-4 h-4 text-primary" />}
                  <h2
                    className={`font-title text-title-md ${
                      group.isPinnedHeader ? 'text-on-surface' : 'text-on-surface-variant'
                    }`}
                  >
                    {group.label}
                  </h2>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  {group.items.map((chat) => (
                    <div
                      key={chat.id}
                      className="bg-surface border border-outline-variant hover:border-primary rounded-lg p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm transition-colors"
                    >
                      {editingId === chat.id ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveRename(chat);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            autoFocus
                            className="flex-1 rounded-md bg-surface-container-low border border-primary px-3 py-1.5 text-body-md text-on-surface focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => saveRename(chat)}
                            aria-label="Save title"
                            className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel rename"
                            className="w-8 h-8 rounded-full bg-surface-container text-on-surface-variant flex items-center justify-center"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <Link to={`/chat/${chat.id}`} className="flex items-start gap-gutter-sm min-w-0 flex-1">
                          <MessageSquare className="w-4 h-4 text-primary mt-1 shrink-0" />
                          <div className="min-w-0">
                            <h3 className="font-title text-title-md text-on-surface truncate">{chat.title}</h3>
                            <p className="text-body-sm text-on-surface-variant truncate">
                              {chat.last_message_preview || `${chat.topic} · ${chat.message_count} messages`}
                            </p>
                          </div>
                        </Link>
                      )}

                      <div className="flex items-center justify-between sm:justify-end gap-gutter-sm shrink-0">
                        <span className="text-label-sm text-on-surface-variant tabular-nums">
                          {formatTimestamp(chat.updated_at)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Pin conversation"
                            onClick={() => togglePin(chat)}
                            className={`w-8 h-8 rounded-full bg-surface-container flex items-center justify-center hover:bg-surface-container-high ${
                              chat.is_pinned ? 'text-primary' : 'text-on-surface-variant hover:text-primary'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Favourite conversation"
                            onClick={() => toggleFav(chat)}
                            className={`w-8 h-8 rounded-full bg-surface-container flex items-center justify-center hover:bg-surface-container-high ${
                              chat.is_favourite ? 'text-primary' : 'text-on-surface-variant hover:text-primary'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${chat.is_favourite ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            aria-label="Rename conversation"
                            onClick={() => {
                              setEditingId(chat.id);
                              setEditTitle(chat.title);
                            }}
                            className="w-8 h-8 rounded-full bg-surface-container text-on-surface-variant hover:text-on-surface flex items-center justify-center hover:bg-surface-container-high"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete conversation"
                            onClick={() => handleDelete(chat)}
                            className="w-8 h-8 rounded-full bg-surface-container text-on-surface-variant hover:text-error flex items-center justify-center hover:bg-surface-container-high"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
