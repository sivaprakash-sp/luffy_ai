import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpenCheck,
  Check,
  Copy,
  Crown,
  Loader2,
  MailPlus,
  MessageSquarePlus,
  Plus,
  Send,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, buildWorkspaceWsUrl, getAuthToken } from '../services/api';
import { useToast } from '../components/Toast';
import MarkdownRenderer from '../components/MarkdownRenderer';

const GRAMMAR_STARTERS = [
  "Check and explain grammar: \"She don't went to college yesterday because she was tired.\"",
  'Explain the difference between "has been" and "had been" with 3 group practice examples.',
  'Give our team 3 quick fill-in-the-blank grammar practice sentences on prepositions.',
];

export default function CollaboratorsPage() {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [workspaces, setWorkspaces] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [activity, setActivity] = useState([]);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [sending, setSending] = useState(false);
  const [typingUser, setTypingUser] = useState('');
  const [wsConnected, setWsConnected] = useState(false);

  const [chatMode, setChatMode] = useState('general');
  const [sideTab, setSideTab] = useState('members'); // 'members' | 'activity'
  const [messageInput, setMessageInput] = useState('');

  // Create Workspace modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [newWsMode, setNewWsMode] = useState('general');
  const [creatingWs, setCreatingWs] = useState(false);

  // Invite Modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [copiedWsId, setCopiedWsId] = useState(false);

  const wsRef = useRef(null);
  const bottomRef = useRef(null);

  const activeWorkspace = workspaces.find((w) => w.id === selectedId) || null;
  const isAdmin = activeWorkspace?.role === 'admin';

  const loadWorkspacesAndInvites = useCallback(async () => {
    setLoadingList(true);
    try {
      const [wsList, invList] = await Promise.all([api.listWorkspaces(), api.listInvitations()]);
      setWorkspaces(wsList || []);
      setInvitations(invList || []);
      if ((wsList || []).length > 0 && (!selectedId || !wsList.some((w) => w.id === selectedId))) {
        setSelectedId(wsList[0].id);
        setChatMode(wsList[0].mode || 'general');
      } else if ((wsList || []).length === 0) {
        setSelectedId(null);
      }
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not load collaborative workspaces.', 'error');
    } finally {
      setLoadingList(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadWorkspacesAndInvites();
  }, []);

  const loadWorkspaceRoomData = useCallback(async (wsId) => {
    if (!wsId) return;
    setLoadingRoom(true);
    try {
      const [mems, msgs, acts] = await Promise.all([
        api.listWorkspaceMembers(wsId),
        api.listWorkspaceMessages(wsId),
        api.listWorkspaceActivity(wsId),
      ]);
      setMembers(mems || []);
      setMessages(msgs || []);
      setActivity(acts || []);
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to load workspace details.', 'error');
    } finally {
      setLoadingRoom(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setMembers([]);
      setMessages([]);
      setActivity([]);
      return;
    }
    const found = workspaces.find((w) => w.id === selectedId);
    if (found?.mode) setChatMode(found.mode);
    loadWorkspaceRoomData(selectedId);
  }, [selectedId, loadWorkspaceRoomData]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUser]);

  // Real-time WebSocket connection for the active workspace
  useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    let socket = null;
    let pingTimer = null;

    const connectSocket = async () => {
      try {
        const token = await getAuthToken();
        if (!token || cancelled) return;
        const url = buildWorkspaceWsUrl(selectedId, token);
        socket = new WebSocket(url);
        wsRef.current = socket;

        socket.onopen = () => {
          if (cancelled) return;
          setWsConnected(true);
          pingTimer = window.setInterval(() => {
            if (socket?.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
        };

        socket.onmessage = (event) => {
          if (cancelled) return;
          try {
            const evt = JSON.parse(event.data);
            if (evt.type === 'typing') {
              setTypingUser(`${evt.sender_name || 'Member'} is consulting Luffy AI...`);
            } else if (evt.type === 'message_created') {
              setTypingUser('');
              setSending(false);
              setMessages((prev) => {
                const existingIds = new Set(prev.map((m) => m.id));
                const next = [...prev];
                if (evt.user_message && !existingIds.has(evt.user_message.id)) next.push(evt.user_message);
                if (evt.assistant_message && !existingIds.has(evt.assistant_message.id)) next.push(evt.assistant_message);
                return next;
              });
              if (evt.activity) {
                setActivity((prev) => [evt.activity, ...prev.filter((a) => a.id !== evt.activity.id)]);
              }
            } else if (evt.type === 'member_joined' || evt.type === 'member_removed') {
              api.listWorkspaceMembers(selectedId).then((mems) => setMembers(mems || [])).catch(() => {});
              if (evt.activity) {
                setActivity((prev) => [evt.activity, ...prev.filter((a) => a.id !== evt.activity.id)]);
              }
            } else if (evt.type === 'error') {
              setTypingUser('');
              setSending(false);
              addToast(evt.detail || 'Workspace chat error.', 'error');
            }
          } catch {
            // ignore non-JSON frame
          }
        };

        socket.onclose = () => {
          if (!cancelled) {
            setWsConnected(false);
            setTypingUser('');
          }
        };

        socket.onerror = () => {
          if (!cancelled) setWsConnected(false);
        };
      } catch {
        if (!cancelled) setWsConnected(false);
      }
    };

    connectSocket();

    return () => {
      cancelled = true;
      setWsConnected(false);
      if (pingTimer) window.clearInterval(pingTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close();
      }
      wsRef.current = null;
    };
  }, [selectedId]);

  const handleCreateWorkspace = async (e) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const created = await api.createWorkspace({
        name: newWsName.trim(),
        description: newWsDesc.trim(),
        mode: newWsMode,
      });
      setWorkspaces((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setChatMode(created.mode || 'general');
      setShowCreateModal(false);
      setNewWsName('');
      setNewWsDesc('');
      addToast(`Workspace "${created.name}" created!`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to create workspace.', 'error');
    } finally {
      setCreatingWs(false);
    }
  };

  const handleInviteMember = async (e) => {
    e.preventDefault();
    if (!selectedId || !inviteEmail.trim()) return;
    setInviting(true);
    try {
      await api.inviteWorkspaceMember(selectedId, inviteEmail.trim());
      addToast(`Invitation sent to ${inviteEmail.trim()}.`, 'success');
      setInviteEmail('');
      setShowInviteModal(false);
      api.listWorkspaceActivity(selectedId).then((acts) => setActivity(acts || [])).catch(() => {});
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not send invitation.', 'error');
    } finally {
      setInviting(false);
    }
  };

  const handleAcceptInvite = async (inv) => {
    try {
      await api.acceptInvitation(inv.id);
      setInvitations((prev) => prev.filter((i) => i.id !== inv.id));
      addToast(`Joined "${inv.workspace_name}"!`, 'success');
      await loadWorkspacesAndInvites();
      setSelectedId(inv.workspace_id);
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to accept invitation.', 'error');
    }
  };

  const handleRejectInvite = async (inv) => {
    try {
      await api.rejectInvitation(inv.id);
      setInvitations((prev) => prev.filter((i) => i.id !== inv.id));
      addToast(`Declined invitation to "${inv.workspace_name}".`, 'info');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to reject invitation.', 'error');
    }
  };

  const handleRemoveMember = async (member) => {
    if (!selectedId) return;
    try {
      await api.removeWorkspaceMember(selectedId, member.user_id);
      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id));
      addToast(`${member.display_name || member.email} removed from workspace.`, 'info');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not remove member.', 'error');
    }
  };

  const handleSendSharedMessage = async (e, overrideText = null) => {
    if (e) e.preventDefault();
    const clean = (overrideText ?? messageInput).trim();
    if (!clean || !selectedId || sending) return;

    setSending(true);
    if (!overrideText) setMessageInput('');

    // Use WebSocket when connected for real-time sync; fall back to REST API otherwise
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat_message', content: clean, mode: chatMode }));
      return;
    }

    try {
      const res = await api.sendWorkspaceMessage(selectedId, { content: clean, mode: chatMode });
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const next = [...prev];
        if (res.user_message && !existingIds.has(res.user_message.id)) next.push(res.user_message);
        if (res.assistant_message && !existingIds.has(res.assistant_message.id)) next.push(res.assistant_message);
        return next;
      });
      if (res.activity) {
        setActivity((prev) => [res.activity, ...prev]);
      }
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to send shared message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const copyWorkspaceId = async () => {
    if (!activeWorkspace) return;
    try {
      await navigator.clipboard.writeText(activeWorkspace.id);
      setCopiedWsId(true);
      setTimeout(() => setCopiedWsId(false), 1500);
    } catch {
      addToast('Clipboard unavailable.', 'error');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen pb-20 lg:pb-0">
      {/* Page Header */}
      <header className="px-gutter-md md:px-gutter-xl py-4 border-b border-outline-variant bg-surface/60 backdrop-blur-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary-container border border-primary/40 flex items-center justify-center text-primary">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">Collaborators & Shared Workspaces</h1>
            <p className="text-body-sm text-on-surface-variant">
              Co-chat with teammates in real time, invite members, track activity, and practice grammar together.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-lg hover:opacity-90 active:scale-95 transition-transform"
        >
          <Plus className="w-4 h-4" />
          <span>Create Workspace</span>
        </button>
      </header>

      {/* Pending Invitations Banner */}
      {invitations.length > 0 && (
        <section className="px-gutter-md md:px-gutter-xl pt-4">
          <div className="rounded-xl bg-primary-container/25 border border-primary/40 p-gutter-md flex flex-col gap-3">
            <div className="flex items-center gap-2 text-primary font-label text-label-lg">
              <MailPlus className="w-4 h-4" />
              <span>Pending Workspace Invitations ({invitations.length})</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="rounded-lg bg-surface border border-outline-variant p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-label text-label-lg text-on-surface truncate">{inv.workspace_name}</p>
                    <p className="text-body-sm text-on-surface-variant truncate">
                      Invited by {inv.inviter_name || inv.inviter_email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAcceptInvite(inv)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-primary text-on-primary font-label text-label-sm hover:opacity-90"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectInvite(inv)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant text-on-surface-variant hover:text-error hover:border-error font-label text-label-sm"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Main Split Layout */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-gutter-md md:p-gutter-xl min-h-0">
        {/* Workspaces Column */}
        <section className="lg:col-span-3 flex flex-col gap-3 bg-surface border border-outline-variant rounded-xl p-gutter-md h-fit lg:max-h-[calc(100vh-12rem)] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-on-surface">Your Workspaces</h2>
            <span className="text-label-sm text-on-surface-variant">{workspaces.length}</span>
          </div>

          {loadingList ? (
            <div className="py-8 text-center text-body-sm text-on-surface-variant">Loading workspaces...</div>
          ) : workspaces.length === 0 ? (
            <div className="py-6 px-3 rounded-lg bg-surface-container-low border border-dashed border-outline-variant text-center flex flex-col items-center gap-3">
              <Users className="w-7 h-7 text-primary/80" />
              <p className="text-body-sm text-on-surface-variant">
                No workspaces yet. Create a shared workspace to invite collaborators or start group grammar practice.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="px-3 py-1.5 rounded-md bg-primary-container text-on-primary-container font-label text-label-sm border border-primary/40"
              >
                + New Workspace
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {workspaces.map((ws) => {
                const active = ws.id === selectedId;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => setSelectedId(ws.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      active
                        ? 'bg-primary-container/30 border-primary text-on-surface'
                        : 'bg-surface-container-low border-outline-variant hover:border-primary/50 text-on-surface-variant'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-lg text-on-surface truncate">{ws.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-label uppercase ${
                          ws.role === 'admin'
                            ? 'bg-primary/20 text-primary border border-primary/40'
                            : 'bg-surface-container text-on-surface-variant border border-outline-variant'
                        }`}
                      >
                        {ws.role}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-label-sm text-on-surface-variant">
                      <span>{ws.mode === 'grammar' ? 'Grammar Practice' : 'Shared AI Chat'}</span>
                      <span>{ws.member_count} {ws.member_count === 1 ? 'member' : 'members'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Shared Conversation Area */}
        <section className="lg:col-span-6 flex flex-col bg-surface border border-outline-variant rounded-xl overflow-hidden min-h-[540px] lg:max-h-[calc(100vh-10rem)]">
          {!activeWorkspace ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-primary-container border border-primary/40 flex items-center justify-center text-primary">
                <MessageSquarePlus className="w-7 h-7" />
              </div>
              <h2 className="font-headline text-headline-sm text-on-surface">Select or Create a Workspace</h2>
              <p className="text-body-md text-on-surface-variant max-w-md">
                Every workspace has its own shared Gemini AI thread, member roles (Admin &amp; Member), activity log, and Grammar Practice mode.
              </p>
            </div>
          ) : (
            <>
              {/* Workspace Chat Toolbar */}
              <div className="px-4 py-3 border-b border-outline-variant bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-headline text-title-lg text-on-surface truncate">{activeWorkspace.name}</h2>
                    <button
                      type="button"
                      onClick={copyWorkspaceId}
                      title="Copy Workspace ID"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface border border-outline-variant text-[11px] font-mono text-on-surface-variant hover:border-primary"
                    >
                      <span>ID: {activeWorkspace.id.slice(-8)}</span>
                      {copiedWsId ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                  {activeWorkspace.description && (
                    <p className="text-body-sm text-on-surface-variant truncate">{activeWorkspace.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-label-sm border ${
                      wsConnected
                        ? 'bg-success/10 border-success/40 text-success'
                        : 'bg-surface border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                    <span>{wsConnected ? 'Live WebSocket' : 'HTTP Sync'}</span>
                  </span>

                  {/* Mode Switch: Shared Chat vs Grammar Practice */}
                  <div className="inline-flex rounded-md bg-surface border border-outline-variant p-0.5">
                    <button
                      type="button"
                      onClick={() => setChatMode('general')}
                      className={`px-2.5 py-1 rounded text-label-sm font-label transition-colors ${
                        chatMode === 'general' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      Shared Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => setChatMode('grammar')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-label-sm font-label transition-colors ${
                        chatMode === 'grammar' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <BookOpenCheck className="w-3.5 h-3.5" />
                      Grammar Practice
                    </button>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setShowInviteModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary-container border border-primary/50 text-on-primary-container font-label text-label-sm hover:opacity-90"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Invite Members</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Grammar Practice Helper Pills */}
              {chatMode === 'grammar' && (
                <div className="px-4 py-2.5 bg-primary-container/15 border-b border-primary/25 flex flex-wrap items-center gap-2">
                  <span className="text-label-sm font-label text-primary flex items-center gap-1">
                    <BookOpenCheck className="w-3.5 h-3.5" />
                    Shared Grammar Practice:
                  </span>
                  {GRAMMAR_STARTERS.map((starter, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendSharedMessage(null, starter)}
                      disabled={sending}
                      className="text-left text-label-sm px-2.5 py-1 rounded-full bg-surface border border-outline-variant hover:border-primary text-on-surface-variant hover:text-on-surface transition-colors truncate max-w-[260px]"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
                {loadingRoom ? (
                  <div className="py-12 text-center text-body-sm text-on-surface-variant">Loading shared conversation...</div>
                ) : messages.length === 0 ? (
                  <div className="my-auto text-center py-10 px-4 flex flex-col items-center gap-2">
                    <Sparkles className="w-7 h-7 text-primary" />
                    <p className="font-headline text-title-md text-on-surface">Start collaborating with Luffy AI</p>
                    <p className="text-body-sm text-on-surface-variant max-w-md">
                      Messages sent here sync across all workspace members in real time. Every prompt shows who sent it.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isAi = msg.role === 'assistant';
                    const isSelf = msg.sender_uid === user?.uid;
                    return (
                      <article
                        key={msg.id}
                        className={`flex flex-col gap-1.5 ${isAi ? 'items-start' : isSelf ? 'items-end' : 'items-start'}`}
                      >
                        <div className="flex items-center gap-2 text-label-sm text-on-surface-variant px-1">
                          <span className="font-label text-on-surface">
                            {msg.sender_name || (isAi ? 'Luffy AI' : 'Member')}
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-label uppercase ${
                              isAi
                                ? 'bg-primary/20 text-primary'
                                : msg.sender_role === 'admin'
                                ? 'bg-secondary/20 text-secondary'
                                : 'bg-surface-container text-on-surface-variant'
                            }`}
                          >
                            {isAi ? 'AI' : msg.sender_role}
                          </span>
                          {msg.mode === 'grammar' && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] bg-primary-container/50 text-primary">
                              Grammar
                            </span>
                          )}
                          <span>
                            {msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                        </div>

                        {isAi ? (
                          <div className="max-w-[92%] bg-surface-container border border-outline-variant rounded-xl rounded-tl-sm p-4">
                            <MarkdownRenderer content={msg.content} />
                          </div>
                        ) : (
                          <div
                            className={`max-w-[85%] rounded-xl px-4 py-2.5 text-body-md border ${
                              isSelf
                                ? 'bg-primary-container/60 border-primary/50 text-on-surface rounded-tr-sm'
                                : 'bg-surface-container-high border-outline-variant text-on-surface rounded-tl-sm'
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                          </div>
                        )}
                      </article>
                    );
                  })
                )}

                {typingUser && (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container border border-outline-variant text-label-sm text-primary w-fit">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{typingUser}</span>
                  </div>
                )}

                <div ref={bottomRef} />
              </div>

              {/* Shared Chat Composer */}
              <form
                onSubmit={(e) => handleSendSharedMessage(e)}
                className="p-3 border-t border-outline-variant bg-surface-container-low flex items-center gap-2"
              >
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  disabled={sending}
                  placeholder={
                    chatMode === 'grammar'
                      ? 'Share a sentence to correct or ask a grammar question for the group...'
                      : 'Send a message to the workspace & Luffy AI...'
                  }
                  className="flex-1 rounded-lg bg-surface border border-outline-variant focus:border-primary px-3.5 py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !messageInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </section>

        {/* Right Panel: Members (Admin / Member roles) & Activity History */}
        <section className="lg:col-span-3 flex flex-col bg-surface border border-outline-variant rounded-xl overflow-hidden h-fit lg:max-h-[calc(100vh-10rem)]">
          <div className="grid grid-cols-2 border-b border-outline-variant bg-surface-container-low">
            <button
              type="button"
              onClick={() => setSideTab('members')}
              className={`py-3 px-2 flex items-center justify-center gap-1.5 font-label text-label-md border-b-2 transition-colors ${
                sideTab === 'members'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>Members ({members.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab('activity')}
              className={`py-3 px-2 flex items-center justify-center gap-1.5 font-label text-label-md border-b-2 transition-colors ${
                sideTab === 'activity'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>Activity ({activity.length})</span>
            </button>
          </div>

          <div className="p-3 overflow-y-auto max-h-[480px] flex flex-col gap-2.5">
            {!activeWorkspace ? (
              <p className="text-body-sm text-on-surface-variant text-center py-6">
                Select a workspace to inspect members and activity history.
              </p>
            ) : sideTab === 'members' ? (
              <>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="w-full py-2 px-3 rounded-lg border border-dashed border-primary/50 text-primary hover:bg-primary-container/20 font-label text-label-sm flex items-center justify-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite Collaborator by Email</span>
                  </button>
                )}
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-primary-container border border-primary/40 flex items-center justify-center text-primary font-label text-label-sm shrink-0">
                        {(m.display_name || m.email || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-label text-label-md text-on-surface truncate">
                            {m.display_name || 'Luffy User'}
                          </span>
                          {m.role === 'admin' ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[10px] font-label uppercase">
                              <Crown className="w-2.5 h-2.5" /> Admin
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant text-[10px] font-label uppercase border border-outline-variant">
                              <Shield className="w-2.5 h-2.5" /> Member
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-on-surface-variant truncate">{m.email}</p>
                      </div>
                    </div>

                    {isAdmin && m.user_id !== activeWorkspace.owner_uid && m.user_id !== user?.uid && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m)}
                        aria-label={`Remove ${m.display_name || m.email}`}
                        title="Remove member"
                        className="p-1.5 rounded-md text-on-surface-variant hover:text-error hover:bg-error/10 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </>
            ) : activity.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant text-center py-6">No activity recorded yet.</p>
            ) : (
              activity.map((item) => (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant flex flex-col gap-1"
                >
                  <p className="text-body-sm text-on-surface">{item.summary}</p>
                  <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                    <span>{item.actor_name}</span>
                    <span>{item.created_at ? new Date(item.created_at).toLocaleString() : ''}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Create Workspace Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-surface border border-outline-variant p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-headline-sm text-on-surface">Create Shared Workspace</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-full text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWorkspace} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">Workspace Name</span>
                <input
                  type="text"
                  required
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="e.g., AI Study Squad or Grammar Club"
                  className="rounded-md bg-surface-container-low border border-outline-variant px-3 py-2.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">Description (Optional)</span>
                <textarea
                  rows={2}
                  value={newWsDesc}
                  onChange={(e) => setNewWsDesc(e.target.value)}
                  placeholder="What will your team collaborate on?"
                  className="rounded-md bg-surface-container-low border border-outline-variant px-3 py-2 text-body-md text-on-surface focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">Default Room Mode</span>
                <select
                  value={newWsMode}
                  onChange={(e) => setNewWsMode(e.target.value)}
                  className="rounded-md bg-surface-container-low border border-outline-variant px-3 py-2.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
                >
                  <option value="general">Shared AI Chat</option>
                  <option value="grammar">Shared Grammar Practice</option>
                </select>
              </label>

              <div className="flex items-center justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-md border border-outline-variant text-on-surface-variant hover:text-on-surface font-label text-label-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingWs || !newWsName.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md disabled:opacity-50"
                >
                  {creatingWs && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Create</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invite Member Modal */}
      {showInviteModal && activeWorkspace && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-surface border border-outline-variant p-6 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-headline-sm text-on-surface">Invite Collaborator</h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1 rounded-full text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-body-sm text-on-surface-variant">
              Invite a registered Luffy AI user by email to join <strong>{activeWorkspace.name}</strong>.
            </p>
            <form onSubmit={handleInviteMember} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">User Email Address</span>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@example.com"
                  className="rounded-md bg-surface-container-low border border-outline-variant px-3 py-2.5 text-body-md text-on-surface focus:border-primary focus:outline-none"
                />
              </label>

              <div className="flex items-center justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2 rounded-md border border-outline-variant text-on-surface-variant hover:text-on-surface font-label text-label-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting || !inviteEmail.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-md disabled:opacity-50"
                >
                  {inviting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Send Invite</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
