import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Edit3,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/Toast';

const EXAMPLE_PROMPTS = [
  'Explain Machine Learning',
  'Write a REST API in Python FastAPI',
  'Help me prepare for a JavaScript interview',
];

const TONES = [
  { id: 'detailed', label: 'Detailed & Structured' },
  { id: 'beginner', label: 'Beginner Friendly' },
  { id: 'technical', label: 'Technical Expert' },
  { id: 'academic', label: 'Academic Study' },
  { id: 'creative', label: 'Creative & Engaging' },
];

export default function SmartPromptImproverPage() {
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [originalPrompt, setOriginalPrompt] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [tone, setTone] = useState('detailed');

  const [activeRecord, setActiveRecord] = useState(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [displayedPrompt, setDisplayedPrompt] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [copied, setCopied] = useState(false);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const list = await api.listPromptHistory();
      setHistory(list || []);
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Could not load prompt history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const applyRecordToView = (record) => {
    setActiveRecord(record);
    const idx = record?.selected_index || 0;
    const suggestions = record?.suggestions || [];
    const text = suggestions[idx] || record?.improved_prompt || '';
    setSelectedIdx(idx);
    setDisplayedPrompt(text);
    setEditDraft(text);
    setIsEditing(false);
  };

  const handleImprove = async (e) => {
    e.preventDefault();
    if (!originalPrompt.trim() || generating) return;
    setGenerating(true);
    try {
      const record = await api.improvePrompt({
        original_prompt: originalPrompt.trim(),
        context: contextInput.trim(),
        tone,
      });
      applyRecordToView(record);
      setHistory((prev) => [record, ...prev.filter((p) => p.id !== record.id)]);
      addToast('Prompt enhanced and saved to MongoDB!', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to improve prompt.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerate = async () => {
    const seed = (originalPrompt || activeRecord?.original_prompt || '').trim();
    if (!seed || generating) return;
    setGenerating(true);
    try {
      const record = await api.regeneratePrompt({
        prompt_id: activeRecord?.id || null,
        original_prompt: seed,
        context: (contextInput || activeRecord?.context || '').trim(),
        tone,
      });
      applyRecordToView(record);
      setHistory((prev) => [record, ...prev.filter((p) => p.id !== record.id)]);
      addToast('Generated fresh prompt variations!', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to regenerate prompt.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectSuggestion = async (idx) => {
    if (!activeRecord?.suggestions?.[idx]) return;
    const text = activeRecord.suggestions[idx];
    setSelectedIdx(idx);
    setDisplayedPrompt(text);
    setEditDraft(text);
    setIsEditing(false);
    if (activeRecord.id) {
      try {
        const updated = await api.updatePrompt(activeRecord.id, {
          improved_prompt: text,
          selected_index: idx,
        });
        setActiveRecord(updated);
        setHistory((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      } catch {
        // Non-blocking preference sync
      }
    }
  };

  const handleSaveEdit = async () => {
    const clean = editDraft.trim();
    if (!clean) return;
    if (!activeRecord?.id) {
      setDisplayedPrompt(clean);
      setIsEditing(false);
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await api.updatePrompt(activeRecord.id, {
        improved_prompt: clean,
        selected_index: selectedIdx,
      });
      applyRecordToView(updated);
      setHistory((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      addToast('Edited prompt saved!', 'success');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to save edited prompt.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteHistory = async (promptId) => {
    try {
      await api.deletePrompt(promptId);
      setHistory((prev) => prev.filter((p) => p.id !== promptId));
      if (activeRecord?.id === promptId) {
        setActiveRecord(null);
        setDisplayedPrompt('');
      }
      addToast('Prompt deleted from history.', 'info');
    } catch (err) {
      addToast(err?.response?.data?.detail || 'Failed to delete prompt.', 'error');
    }
  };

  const handleUsePrompt = () => {
    const finalPrompt = (isEditing ? editDraft : displayedPrompt).trim();
    if (!finalPrompt) return;
    navigate('/chat', { state: { autoSendPrompt: finalPrompt } });
  };

  const handleCopy = async () => {
    const finalPrompt = (isEditing ? editDraft : displayedPrompt).trim();
    if (!finalPrompt) return;
    try {
      await navigator.clipboard.writeText(finalPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      addToast('Clipboard unavailable.', 'error');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen pb-20 lg:pb-0">
      {/* Header */}
      <header className="px-gutter-md md:px-gutter-xl py-4 border-b border-outline-variant bg-surface/60 backdrop-blur-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary-container border border-primary/40 flex items-center justify-center text-primary">
            <Wand2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">Smart Prompt Improver</h1>
            <p className="text-body-sm text-on-surface-variant">
              Turn short ideas into clear, context-rich AI prompts, compare variations, edit, and run directly in Luffy Chat.
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-gutter-md md:p-gutter-xl">
        {/* Left/Center Studio */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* Original Prompt Card */}
          <form
            onSubmit={handleImprove}
            className="bg-surface border border-outline-variant rounded-xl p-gutter-md md:p-gutter-lg flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="original-prompt-input" className="font-headline text-title-md text-on-surface">
                Original Prompt
              </label>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_PROMPTS.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setOriginalPrompt(ex)}
                    className="text-label-sm px-2.5 py-1 rounded-full bg-surface-container border border-outline-variant hover:border-primary text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    Try: &ldquo;{ex}&rdquo;
                  </button>
                ))}
              </div>
            </div>

            <textarea
              id="original-prompt-input"
              rows={3}
              value={originalPrompt}
              onChange={(e) => setOriginalPrompt(e.target.value)}
              placeholder='Enter a simple idea or question, e.g., "Explain Machine Learning"...'
              required
              className="w-full rounded-lg bg-surface-container-low border border-outline-variant focus:border-primary px-3.5 py-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface-variant">
                  Extra Context (Optional)
                </span>
                <input
                  type="text"
                  value={contextInput}
                  onChange={(e) => setContextInput(e.target.value)}
                  placeholder="e.g., for college exam viva, beginners, Python code"
                  className="rounded-md bg-surface-container-low border border-outline-variant focus:border-primary px-3 py-2 text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface-variant">Prompt Style</span>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="rounded-md bg-surface-container-low border border-outline-variant focus:border-primary px-3 py-2 text-body-sm text-on-surface focus:outline-none"
                >
                  {TONES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={generating || !originalPrompt.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-lg hover:opacity-90 active:scale-95 transition-transform disabled:opacity-50"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{generating ? 'Improving Prompt...' : 'Improve Prompt'}</span>
              </button>
            </div>
          </form>

          {/* Improved Prompt Display Area */}
          <section className="bg-surface border border-outline-variant rounded-xl p-gutter-md md:p-gutter-lg flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-title-md text-on-surface">Improved Prompt</h2>
                <p className="text-body-sm text-on-surface-variant">
                  Choose from AI prompt suggestions, refine manually, or launch directly in Luffy Chat.
                </p>
              </div>

              {displayedPrompt && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant hover:border-primary text-label-sm font-label text-on-surface"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isEditing) {
                        setIsEditing(false);
                        setEditDraft(displayedPrompt);
                      } else {
                        setEditDraft(displayedPrompt);
                        setIsEditing(true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant hover:border-primary text-label-sm font-label text-on-surface"
                  >
                    {isEditing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                    <span>{isEditing ? 'Cancel' : 'Edit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRegenerate}
                    disabled={generating}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-surface-container border border-outline-variant hover:border-primary text-label-sm font-label text-on-surface disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                    <span>Regenerate</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleUsePrompt}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary text-label-sm font-label hover:opacity-90"
                  >
                    <span>Use Prompt</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {!displayedPrompt ? (
              <div className="py-12 px-4 rounded-lg bg-surface-container-low border border-dashed border-outline-variant text-center text-body-sm text-on-surface-variant">
                Enter an idea above and click <strong>Improve Prompt</strong> to generate tailored prompt suggestions.
              </div>
            ) : (
              <>
                {activeRecord?.context_summary && (
                  <div className="px-3.5 py-2.5 rounded-lg bg-primary-container/20 border border-primary/30 text-body-sm text-on-surface">
                    <span className="font-label text-primary">Context Added: </span>
                    {activeRecord.context_summary}
                  </div>
                )}

                {/* Multiple Prompt Suggestions Tabs */}
                {(activeRecord?.suggestions?.length || 0) > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-label-sm font-label text-on-surface-variant">Prompt Suggestions:</span>
                    {activeRecord.suggestions.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectSuggestion(idx)}
                        className={`px-3 py-1 rounded-full text-label-sm font-label border transition-colors ${
                          selectedIdx === idx
                            ? 'bg-primary text-on-primary border-primary'
                            : 'bg-surface-container border-outline-variant text-on-surface-variant hover:border-primary'
                        }`}
                      >
                        Option {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                {isEditing ? (
                  <div className="flex flex-col gap-3">
                    <textarea
                      rows={5}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="w-full rounded-lg bg-surface-container-low border border-primary px-3.5 py-3 text-body-md text-on-surface focus:outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleSaveEdit}
                        disabled={savingEdit || !editDraft.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary font-label text-label-md disabled:opacity-50"
                      >
                        {savingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        <span>Save Edit</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-surface-container-low border border-outline-variant p-4 text-body-md text-on-surface whitespace-pre-wrap leading-relaxed">
                    {displayedPrompt}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Right Column: MongoDB Prompt History */}
        <aside className="lg:col-span-4 bg-surface border border-outline-variant rounded-xl p-gutter-md flex flex-col gap-3 h-fit lg:max-h-[calc(100vh-10rem)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary" />
              <h2 className="font-headline text-title-md text-on-surface">Prompt History</h2>
            </div>
            <span className="text-label-sm text-on-surface-variant">{history.length} saved</span>
          </div>

          <div className="overflow-y-auto max-h-[540px] flex flex-col gap-2.5 pr-1">
            {loadingHistory ? (
              <div className="py-8 text-center text-body-sm text-on-surface-variant">Loading prompt history...</div>
            ) : history.length === 0 ? (
              <div className="py-8 text-center text-body-sm text-on-surface-variant">
                Your improved prompts will be saved here in MongoDB for easy reuse.
              </div>
            ) : (
              history.map((item) => {
                const isSelected = activeRecord?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-lg border transition-colors flex flex-col gap-2 ${
                      isSelected
                        ? 'bg-primary-container/25 border-primary'
                        : 'bg-surface-container-low border-outline-variant hover:border-primary/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setOriginalPrompt(item.original_prompt);
                          setContextInput(item.context || '');
                          if (item.tone) setTone(item.tone);
                          applyRecordToView(item);
                        }}
                        className="text-left flex-1 min-w-0"
                      >
                        <p className="font-label text-label-md text-primary truncate">{item.original_prompt}</p>
                        <p className="text-body-sm text-on-surface-variant line-clamp-2 mt-0.5">{item.improved_prompt}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteHistory(item.id)}
                        aria-label="Delete saved prompt"
                        className="p-1 rounded text-on-surface-variant hover:text-error shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                      <span className="capitalize">{item.tone || 'detailed'}</span>
                      <button
                        type="button"
                        onClick={() => navigate('/chat', { state: { autoSendPrompt: item.improved_prompt } })}
                        className="text-primary hover:underline font-label"
                      >
                        Use Prompt &rarr;
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
