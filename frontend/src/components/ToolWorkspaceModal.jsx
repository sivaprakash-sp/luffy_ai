import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink, Loader2, Paperclip, Sparkles, X } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from './Toast';
import MarkdownRenderer from './MarkdownRenderer';

export default function ToolWorkspaceModal({ tool, onClose, onCompleted }) {
  const navigate = useNavigate();
  const { addToast } = useToast();

  const initialOptions = {};
  (tool?.options || []).forEach((opt) => {
    initialOptions[opt.key] = opt.choices?.[0] || '';
  });

  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState(initialOptions);
  const [file, setFile] = useState(null);
  const [saveToHistory, setSaveToHistory] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  if (!tool) return null;

  const handleRun = async (e) => {
    e.preventDefault();
    if (!prompt.trim()) {
      addToast('Please enter a prompt or input for this tool.', 'error');
      return;
    }
    setRunning(true);
    setResult(null);
    try {
      const data = await api.runTool({
        toolId: tool.id,
        prompt: prompt.trim(),
        options,
        saveToHistory,
        file,
      });
      setResult(data);
      addToast(`${tool.name} completed successfully.`, 'success');
      if (onCompleted) onCompleted();
    } catch (err) {
      addToast(err?.response?.data?.detail || err.message || 'Tool execution failed.', 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-gutter-md bg-black/75 backdrop-blur-sm">
      <div className="bg-surface border border-outline-variant rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <header className="flex items-center justify-between px-gutter-lg py-4 border-b border-outline-variant bg-surface-container">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <div className="w-9 h-9 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-headline text-headline-sm text-on-surface truncate">{tool.name}</h2>
              <p className="text-body-sm text-on-surface-variant truncate">{tool.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tool workspace"
            className="w-9 h-9 rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-primary flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-gutter-lg flex flex-col gap-gutter-md">
          <form onSubmit={handleRun} className="flex flex-col gap-gutter-md">
            {/* Specialized Options */}
            {tool.options?.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                {tool.options.map((opt) => (
                  <label key={opt.key} className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-on-surface">{opt.label}</span>
                    <select
                      value={options[opt.key] || ''}
                      onChange={(e) => setOptions((prev) => ({ ...prev, [opt.key]: e.target.value }))}
                      className="w-full rounded-md bg-surface-container-low border border-outline-variant px-3 py-2.5 text-body-md text-on-surface focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
                    >
                      {opt.choices.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}

            {/* File upload for PDF/CSV/Summarizer/Research */}
            {tool.allowFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-surface-container-low border border-outline-variant">
                <label className="inline-flex items-center gap-2 cursor-pointer text-label-md text-primary hover:text-secondary">
                  <Paperclip className="w-4 h-4" />
                  <span>{file ? file.name : 'Attach document (PDF, CSV, TXT)'}</span>
                  <input
                    type="file"
                    accept={tool.accept || '.pdf,.csv,.txt,.md,.json'}
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
                {file && (
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="text-body-sm text-error hover:underline"
                  >
                    Remove file
                  </button>
                )}
              </div>
            )}

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Your Input</span>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={tool.placeholder}
                className="w-full rounded-md bg-surface-container-low border border-outline-variant p-3 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none resize-y"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer text-body-sm text-on-surface-variant">
                <input
                  type="checkbox"
                  checked={saveToHistory}
                  onChange={(e) => setSaveToHistory(e.target.checked)}
                  className="w-4 h-4 rounded-sm bg-surface-container-low border-outline text-primary focus:ring-primary"
                />
                <span>Save output to Chat History</span>
              </label>

              <button
                type="submit"
                disabled={running}
                className="inline-flex items-center gap-2 px-gutter-lg py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {running ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Running...</span>
                  </>
                ) : (
                  <>
                    <span>Run {tool.name}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Output Area */}
          {result && (
            <div className="mt-2 rounded-lg bg-surface-container border border-primary/30 p-gutter-md flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between border-b border-outline-variant pb-2">
                <span className="font-label text-label-md text-primary">
                  Result · {result.model}
                </span>
                {result.conversation_id && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/chat/${result.conversation_id}`);
                    }}
                    className="inline-flex items-center gap-1 text-label-sm text-secondary hover:underline"
                  >
                    <span>Continue in Main Chat</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {result.image_data_url && (
                <img
                  src={result.image_data_url}
                  alt="AI generated visual"
                  className="w-full max-h-96 object-contain rounded-lg border border-outline-variant bg-background"
                />
              )}

              <MarkdownRenderer content={result.output} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
