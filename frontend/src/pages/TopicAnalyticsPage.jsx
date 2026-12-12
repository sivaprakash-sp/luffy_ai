import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Compass, Lightbulb, MessageSquare, MessagesSquare, Zap } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../components/Toast';

const DONUT_COLORS = ['#D4AF37', '#F2D675', '#F5F5F5', '#A1A1AA', '#71717A'];
const BAR_COLORS = ['#A1A1AA', '#F5F5F5', '#D4AF37', '#A1A1AA', '#F2D675', '#F5F5F5', '#D4AF37'];

export default function TopicAnalyticsPage() {
  const { addToast } = useToast();
  const [period, setPeriod] = useState('weekly');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getAnalyticsOverview(period)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) addToast(err?.response?.data?.detail || 'Failed to load analytics.', 'error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const kpis = data?.kpis || {
    total_conversations: 0,
    total_messages: 0,
    hours_saved: 0,
    active_streak_days: 0,
    avg_messages_per_chat: 0,
    most_discussed_topic: 'No data yet',
    most_discussed_pct: 0,
    weekly_messages: 0,
  };

  const dailyUsage = data?.daily_usage || [];
  const maxDaily = Math.max(1, ...dailyUsage.map((d) => d.messages || 0));

  const monthlyActivity = data?.monthly_activity || [];
  const maxMonthly = Math.max(1, ...monthlyActivity.map((m) => m.messages || 0));

  const topicDist = data?.topic_distribution || [];
  const circumference = 2 * Math.PI * 52; // ~326.7

  let runningOffset = 0;
  const donutSegments = topicDist.slice(0, 5).map((item, idx) => {
    const segLen = (item.percentage / 100) * circumference;
    const seg = {
      ...item,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      dasharray: `${segLen} ${circumference}`,
      dashoffset: -runningOffset,
    };
    runningOffset += segLen;
    return seg;
  });

  const monthlyPoints = monthlyActivity.map((m, idx) => {
    const x = 30 + idx * 71;
    const y = 120 - Math.round(((m.messages || 0) / maxMonthly) * 90);
    return { x, y, ...m };
  });
  const polylinePoints = monthlyPoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    monthlyPoints.length > 0
      ? `M ${monthlyPoints[0].x} ${monthlyPoints[0].y} ` +
        monthlyPoints.slice(1).map((p) => `L ${p.x} ${p.y}`).join(' ') +
        ` L ${monthlyPoints[monthlyPoints.length - 1].x} 125 L ${monthlyPoints[0].x} 125 Z`
      : '';

  const formatTimelineDate = (iso) => {
    if (!iso) return '';
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  return (
    <main className="flex-1 min-w-0 px-gutter-md py-gutter-lg md:px-gutter-xl md:py-gutter-xl pb-24 lg:pb-gutter-xl">
      <div className="max-w-6xl mx-auto flex flex-col gap-gutter-lg">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div>
            <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface">
              Topic Analytics &amp; Insights
            </h1>
            <p className="text-body-md text-on-surface-variant">
              Track your real MongoDB AI usage, learning interests, and productivity patterns.
            </p>
          </div>
          <div className="flex items-center gap-gutter-xs bg-surface-container border border-outline-variant rounded-full p-1 self-start">
            {['weekly', 'monthly'].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1 rounded-full font-label text-label-sm capitalize transition-colors ${
                  period === p ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </header>

        {loading && !data ? (
          <div className="py-16 text-center text-on-surface-variant">Loading analytics from MongoDB...</div>
        ) : (
          <>
            {/* Top KPI Metrics */}
            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-md items-stretch">
              <article className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-xs h-full">
                <div className="flex items-center justify-between">
                  <span className="text-label-md text-on-surface-variant">Total Conversations</span>
                  <MessagesSquare className="w-4 h-4 text-primary" />
                </div>
                <p className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface tabular-nums">
                  {kpis.total_conversations.toLocaleString()}
                </p>
                <span className="text-body-sm text-primary tabular-nums">
                  {kpis.active_streak_days} day active streak
                </span>
              </article>

              <article className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-xs h-full">
                <div className="flex items-center justify-between">
                  <span className="text-label-md text-on-surface-variant">Total Messages</span>
                  <MessageSquare className="w-4 h-4 text-secondary" />
                </div>
                <p className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface tabular-nums">
                  {kpis.total_messages.toLocaleString()}
                </p>
                <span className="text-body-sm text-on-surface-variant tabular-nums">
                  Avg {kpis.avg_messages_per_chat} per chat
                </span>
              </article>

              <article className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-xs h-full">
                <div className="flex items-center justify-between">
                  <span className="text-label-md text-on-surface-variant">Most Discussed Topic</span>
                  <Compass className="w-4 h-4 text-primary" />
                </div>
                <p className="font-headline text-headline-md text-on-surface truncate">
                  {kpis.most_discussed_topic}
                </p>
                <span className="text-body-sm text-on-surface-variant tabular-nums">
                  {kpis.most_discussed_pct}% of all sessions
                </span>
              </article>

              <article className="bg-surface border border-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-xs h-full">
                <div className="flex items-center justify-between">
                  <span className="text-label-md text-on-surface-variant">Estimated Time Saved</span>
                  <Zap className="w-4 h-4 text-secondary" />
                </div>
                <p className="font-headline text-headline-lg-mobile md:text-headline-lg text-on-surface tabular-nums">
                  {kpis.hours_saved} hrs
                </p>
                <span className="text-body-sm text-primary tabular-nums">
                  {kpis.weekly_messages} messages this week
                </span>
              </article>
            </section>

            {/* Charts Row 1: Daily/Weekly Bar Chart & Topic Distribution Donut Chart */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
              {/* Daily & Weekly Usage Bar Chart */}
              <div className="lg:col-span-7 bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col justify-between gap-gutter-md">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-title text-title-lg text-on-surface">Daily &amp; Weekly Usage</h2>
                    <p className="text-body-sm text-on-surface-variant">Messages exchanged per day (last 7 days)</p>
                  </div>
                  <span className="text-label-md text-primary tabular-nums">{kpis.weekly_messages} this week</span>
                </div>
                <svg viewBox="0 0 420 180" className="w-full h-48" role="img" aria-label="Weekly usage bar chart">
                  <line x1="20" y1="30" x2="400" y2="30" stroke="#313030" strokeDasharray="4 4" />
                  <line x1="20" y1="80" x2="400" y2="80" stroke="#313030" strokeDasharray="4 4" />
                  <line x1="20" y1="130" x2="400" y2="130" stroke="#313030" />
                  {dailyUsage.map((d, idx) => {
                    const barHeight = Math.max(6, Math.round((d.messages / maxDaily) * 100));
                    const x = 35 + idx * 53;
                    const y = 130 - barHeight;
                    return (
                      <g key={d.date}>
                        <rect x={x} y={y} width="28" height={barHeight} rx="6" fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                        <text x={x + 14} y={y - 6} fill="#A1A1AA" fontSize="10" textAnchor="middle">
                          {d.messages}
                        </text>
                        <text x={x + 14} y="155" fill="#A1A1AA" fontSize="11" textAnchor="middle">
                          {d.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Topic Distribution Donut Chart */}
              <div className="lg:col-span-5 bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col justify-between gap-gutter-md">
                <div>
                  <h2 className="font-title text-title-lg text-on-surface">Topic Distribution</h2>
                  <p className="text-body-sm text-on-surface-variant">Breakdown by conversation subject</p>
                </div>
                {topicDist.length === 0 ? (
                  <p className="text-body-sm text-on-surface-variant py-8 text-center">
                    Start conversations to populate your topic distribution.
                  </p>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-gutter-lg">
                    <svg viewBox="0 0 140 140" className="w-36 h-36 shrink-0" role="img" aria-label="Topic distribution donut chart">
                      <circle cx="70" cy="70" r="52" fill="none" stroke="#313030" strokeWidth="18" />
                      {donutSegments.map((seg) => (
                        <circle
                          key={seg.topic}
                          cx="70"
                          cy="70"
                          r="52"
                          fill="none"
                          stroke={seg.color}
                          strokeWidth="18"
                          strokeDasharray={seg.dasharray}
                          strokeDashoffset={seg.dashoffset}
                          transform="rotate(-90 70 70)"
                        />
                      ))}
                      <text x="70" y="74" fill="#F5F5F5" fontSize="14" fontWeight="600" textAnchor="middle">
                        {topicDist.length} {topicDist.length === 1 ? 'Topic' : 'Topics'}
                      </text>
                    </svg>
                    <ul className="flex flex-col gap-gutter-xs w-full">
                      {donutSegments.map((seg) => (
                        <li key={seg.topic} className="flex items-center justify-between text-body-sm">
                          <span className="flex items-center gap-2 text-on-surface truncate">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                            <span className="truncate">{seg.topic}</span>
                          </span>
                          <span className="tabular-nums text-on-surface-variant shrink-0">{seg.percentage}%</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>

            {/* Monthly Activity Graph & Frequently Used AI Tools */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
              <div className="lg:col-span-7 bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col justify-between gap-gutter-md">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-title text-title-lg text-on-surface">Monthly Activity Graph</h2>
                    <p className="text-body-sm text-on-surface-variant">6-month message activity trend</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-label-sm tabular-nums">
                    6 Months
                  </span>
                </div>
                <svg viewBox="0 0 420 150" className="w-full h-40" role="img" aria-label="Monthly activity line graph">
                  <defs>
                    <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {areaPath && <path d={areaPath} fill="url(#goldArea)" />}
                  {polylinePoints && (
                    <polyline
                      fill="none"
                      stroke="#D4AF37"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />
                  )}
                  {monthlyPoints.map((p, idx) => (
                    <g key={p.month}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={idx === monthlyPoints.length - 1 ? 5 : 4}
                        fill={idx === monthlyPoints.length - 1 ? '#F5F5F5' : '#F2D675'}
                        stroke={idx === monthlyPoints.length - 1 ? '#D4AF37' : 'none'}
                        strokeWidth="2"
                      />
                      <text
                        x={p.x}
                        y="143"
                        fill={idx === monthlyPoints.length - 1 ? '#D4AF37' : '#A1A1AA'}
                        fontSize="11"
                        textAnchor="middle"
                      >
                        {p.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>

              <div className="lg:col-span-5 bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
                <h2 className="font-title text-title-lg text-on-surface">Frequently Used AI Tools</h2>
                {data?.frequently_used_tools?.length ? (
                  <div className="flex flex-col gap-gutter-sm">
                    {data.frequently_used_tools.slice(0, 5).map((tool, idx) => (
                      <div key={tool.tool_id} className="flex flex-col gap-1">
                        <div className="flex justify-between text-body-sm">
                          <span className="text-on-surface">{tool.name}</span>
                          <span className="tabular-nums text-primary">
                            {tool.percentage}% ({tool.count})
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${tool.percentage}%`,
                              backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-body-sm text-on-surface-variant py-6">
                    No specialized tool runs recorded yet. Visit Explore AI Tools to try one.
                  </p>
                )}
              </div>
            </section>

            {/* Timeline, Learning Categories & Productivity Insights */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-stretch">
              <div className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col gap-gutter-md">
                <h2 className="font-title text-title-lg text-on-surface">Conversation Activity Timeline</h2>
                {data?.timeline?.length ? (
                  <div className="flex flex-col gap-gutter-md border-l border-outline-variant pl-gutter-md ml-2">
                    {data.timeline.map((item, idx) => (
                      <Link key={item.id} to={`/chat/${item.id}`} className="relative group">
                        <span
                          className={`w-2.5 h-2.5 rounded-full absolute -left-[21px] top-1.5 ${
                            idx === 0 ? 'bg-primary' : idx === 1 ? 'bg-secondary' : 'bg-on-surface-variant'
                          }`}
                        />
                        <p className="font-title text-title-md text-on-surface group-hover:text-primary transition-colors truncate">
                          {item.title}
                        </p>
                        <p className="text-body-sm text-on-surface-variant tabular-nums">
                          {formatTimelineDate(item.updated_at)} · {item.message_count} messages · {item.tool_name}
                        </p>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-body-sm text-on-surface-variant">No recent session activity yet.</p>
                )}
              </div>

              <div className="bg-surface border border-outline-variant rounded-xl p-gutter-lg flex flex-col justify-between gap-gutter-md">
                <div className="flex flex-col gap-gutter-sm">
                  <h2 className="font-title text-title-lg text-on-surface">Learning Interest Categories</h2>
                  <div className="flex flex-wrap gap-gutter-xs">
                    {data?.learning_categories?.length ? (
                      data.learning_categories.map((cat, idx) => (
                        <span
                          key={cat}
                          className={`px-3 py-1.5 rounded-full font-label text-label-md ${
                            idx === 0
                              ? 'bg-primary-container text-on-primary-container'
                              : 'bg-surface-container-high border border-outline-variant text-on-surface'
                          }`}
                        >
                          {cat}
                        </span>
                      ))
                    ) : (
                      <span className="text-body-sm text-on-surface-variant">
                        Categories appear automatically as you chat.
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-gutter-md rounded-lg bg-surface-container border border-primary/30 flex items-start gap-gutter-sm">
                  <Lightbulb className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-title text-title-md text-on-surface">Productivity Insight</h3>
                    <p className="text-body-sm text-on-surface-variant text-pretty">{data?.productivity_insight}</p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
