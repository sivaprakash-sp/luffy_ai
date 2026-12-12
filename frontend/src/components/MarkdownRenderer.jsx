import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ language, codeText }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="rounded-lg bg-surface-container-lowest border border-outline-variant overflow-hidden my-2">
      <div className="flex items-center justify-between px-gutter-md py-2 bg-surface-container border-b border-outline-variant">
        <span className="font-code text-label-sm text-on-surface-variant">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-label-sm text-primary hover:text-secondary transition-colors duration-state-change"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy code'}</span>
        </button>
      </div>
      <pre className="p-gutter-md overflow-x-auto font-code text-code-md text-on-surface leading-relaxed">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

export default function MarkdownRenderer({ content }) {
  return (
    <div className="flex flex-col gap-gutter-sm text-body-md text-on-surface max-w-none break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="font-headline text-headline-md text-on-surface mt-2">{children}</h1>,
          h2: ({ children }) => <h2 className="font-title text-title-md text-on-surface mt-2">{children}</h2>,
          h3: ({ children }) => <h3 className="font-title text-label-lg text-secondary mt-1">{children}</h3>,
          p: ({ children }) => <p className="text-body-md text-on-surface text-pretty leading-relaxed">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 flex flex-col gap-1.5 text-body-md text-on-surface-variant">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 flex flex-col gap-1.5 text-body-md text-on-surface-variant">{children}</ol>,
          li: ({ children }) => <li className="text-on-surface-variant [&>strong]:text-on-surface">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold text-secondary">{children}</strong>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-primary pl-3 py-1 bg-surface-container-low rounded-r-md text-on-surface-variant">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer" className="text-primary underline hover:text-secondary">
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-md border border-outline-variant">
              <table className="w-full text-left border-collapse text-body-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="bg-surface-container px-3 py-2 font-label text-on-surface border-b border-outline-variant">{children}</th>,
          td: ({ children }) => <td className="px-3 py-2 text-on-surface-variant border-b border-outline-variant/60">{children}</td>,
          code: ({ className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '');
            const text = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || text.includes('\n');
            if (isBlock) {
              return <CodeBlock language={match?.[1] || 'text'} codeText={text} />;
            }
            return (
              <code className="font-code text-code-md text-secondary bg-surface-container px-1.5 py-0.5 rounded-sm" {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
