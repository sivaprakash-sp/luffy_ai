import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Calculator,
  Code2,
  FileText,
  FlaskConical,
  GraduationCap,
  Image as ImageIcon,
  Languages,
  PenLine,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/Toast';
import { AI_TOOLS_META, TOOL_CATEGORIES } from '../config/toolsConfig';
import ToolWorkspaceModal from '../components/ToolWorkspaceModal';

const TOOL_ICONS = {
  'writing-assistant': PenLine,
  'code-generator': Code2,
  'image-generator': ImageIcon,
  'study-assistant': GraduationCap,
  summarizer: FileText,
  translator: Languages,
  'data-analyst': BarChart3,
  'pdf-assistant': FileText,
  'research-assistant': FlaskConical,
  'math-assistant': Calculator,
};

export default function ExploreToolsPage() {
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [toolStats, setToolStats] = useState({});
  const [selectedTool, setSelectedTool] = useState(null);

  const loadTools = async () => {
    try {
      const data = await api.listTools();
      const map = {};
      (data?.tools || []).forEach((t) => {
        map[t.id] = t;
      });
      setToolStats(map);
    } catch {
      // fallback to metadata defaults
    }
  };

  useEffect(() => {
    loadTools();
  }, []);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return AI_TOOLS_META.filter((t) => {
      const matchCat = category === 'all' || t.category === category;
      const matchQuery =
        !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [search, category]);

  const toggleFav = async (toolId) => {
    const current = Boolean(toolStats[toolId]?.is_favourite);
    try {
      await api.toggleFavouriteTool(toolId, !current);
      setToolStats((prev) => ({
        ...prev,
        [toolId]: { ...(prev[toolId] || {}), is_favourite: !current },
      }));
    } catch {
      addToast('Could not update favourite tool.', 'error');
    }
  };

  const featuredImageTool = AI_TOOLS_META.find((t) => t.id === 'image-generator');

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-6xl mx-auto flex flex-col gap-gutter-lg">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
              Explore AI Tools
            </h1>
            <p className="text-body-md text-on-surface-variant">
              Specialized AI assistants tuned for writing, coding, research, and analysis.
            </p>
          </div>
          <div className="relative w-full md:w-80 flex items-center">
            <Search className="w-4 h-4 absolute left-3.5 text-on-surface-variant pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search AI tools..."
              className="w-full rounded-md bg-surface border border-outline-variant pl-11 pr-gutter-md py-2.5 text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-colors"
            />
          </div>
        </header>

        {/* Featured Tool Spotlight */}
        <section className="bg-surface border border-outline-variant rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div className="md:col-span-7 p-gutter-lg md:p-gutter-xl flex flex-col justify-between gap-gutter-md">
            <div className="flex flex-col gap-gutter-sm">
              <span className="self-start px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm">
                Featured Tool
              </span>
              <h2 className="font-headline text-headline-md text-on-surface">
                Luffy Studio — AI Image Generator
              </h2>
              <p className="text-body-md text-on-surface-variant max-w-prose">
                Generate high-resolution architectural renders, product concepts, and dark-luxury editorial visuals directly inside your workspace.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setSelectedTool(featuredImageTool)}
                className="inline-flex items-center gap-gutter-sm px-gutter-lg py-2.5 rounded-md bg-gradient-to-r from-primary to-secondary text-on-primary font-label hover:opacity-90 active:scale-95 transition-transform"
              >
                <span className="text-label-lg">Open Studio</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="md:col-span-5 min-h-[200px]">
            <img
              src="/assets/studio-sample.jpg"
              alt="AI generated architectural pavilion"
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-gutter-xs">
          {TOOL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-2 rounded-full font-label text-label-md transition-colors ${
                category === cat
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container border border-outline-variant text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {cat === 'all' ? 'All Tools' : cat === 'Data' ? 'Data & Research' : cat}
            </button>
          ))}
        </div>

        {/* 10 Categorized Tool Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter-md items-stretch">
          {filteredTools.map((tool) => {
            const Icon = TOOL_ICONS[tool.id] || Sparkles;
            const stat = toolStats[tool.id] || {};
            const runs = stat.usage_count || 0;
            const isFav = Boolean(stat.is_favourite);

            return (
              <article
                key={tool.id}
                className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md hover:border-primary hover:-translate-y-0.5 transition-all h-full"
              >
                <div className="flex flex-col gap-gutter-sm">
                  <header className="flex items-start justify-between gap-gutter-sm">
                    <div className="w-11 h-11 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant font-label text-label-sm">
                        {tool.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleFav(tool.id)}
                        aria-label={`Favourite ${tool.name}`}
                        className={`w-8 h-8 rounded-full bg-surface-container flex items-center justify-center ${
                          isFav ? 'text-primary' : 'text-on-surface-variant hover:text-primary'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </header>
                  <div>
                    <h3 className="font-title text-title-md text-on-surface mb-1">{tool.name}</h3>
                    <p className="text-body-md text-on-surface-variant">{tool.description}</p>
                  </div>
                </div>
                <footer className="pt-gutter-sm border-t border-outline-variant flex items-center justify-between">
                  <span className="text-label-sm text-on-surface-variant tabular-nums">
                    {runs} {runs === 1 ? 'run' : 'runs'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTool(tool)}
                    className="inline-flex items-center gap-1 text-label-lg text-primary hover:text-secondary transition-colors"
                  >
                    <span>Open Tool</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </footer>
              </article>
            );
          })}
        </section>
      </div>

      {selectedTool && (
        <ToolWorkspaceModal
          tool={selectedTool}
          onClose={() => setSelectedTool(null)}
          onCompleted={loadTools}
        />
      )}
    </main>
  );
}
