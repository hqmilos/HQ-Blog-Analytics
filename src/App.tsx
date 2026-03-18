import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Line,
  ComposedChart
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Clock,
  MousePointerClick,
  FileText,
  Users,
  Calendar,
  RefreshCw,
  LogIn,
  AlertCircle,
  ChevronDown,
} from 'lucide-react';
import logoSvg from '@/content/icon.svg?url';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface MetricValue {
  value: string;
  raw: number;
  change: number | null;
}

interface OverviewData {
  sessions: MetricValue;
  pageviews: MetricValue;
  avgDuration: MetricValue;
  bounceRate: MetricValue;
}

interface ChartPoint {
  date: string;
  current: number;
  previous: number;
}

interface TopPage {
  id: string;
  title: string;
  path: string;
  sessions: { value: number; change: number | null };
  avgDuration: { value: number; change: number | null };
  bounceRate: { value: number; change: number | null };
}

type AuthStatus = 'loading' | 'authed' | 'unauthed';

const DATE_RANGE_OPTIONS = [7, 14, 30, 60, 90] as const;
type DateRangeDays = (typeof DATE_RANGE_OPTIONS)[number];

// ─── Helper Components ────────────────────────────────────────────────────────

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

function TrendBadge({ change, invertColors = false }: { change: number | null; invertColors?: boolean }) {
  const isNew = change === null;
  const isZero = change === 0;
  const isPositive = (change ?? 0) > 0;
  const isGood = invertColors ? !isPositive : isPositive;

  if (isNew) {
    return (
      <div className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-600">
        NEW
      </div>
    );
  }

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        isZero
          ? 'bg-slate-100 text-slate-600'
          : isGood
            ? 'bg-emerald-100 text-emerald-700'
            : 'bg-rose-100 text-rose-700'
      )}
    >
      {isZero ? (
        <span className="text-current">—</span>
      ) : isPositive ? (
        <TrendingUp className="h-3 w-3" />
      ) : (
        <TrendingDown className="h-3 w-3" />
      )}
      <span>{Math.abs(change)}%</span>
    </div>
  );
}

function SkeletonBox({ className }: { className?: string }) {
  return (
    <div className={cn('animate-pulse bg-slate-200 rounded', className)} />
  );
}

function MetricCardSkeleton() {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <SkeletonBox className="h-4 w-28" />
        <SkeletonBox className="h-8 w-8 rounded-lg" />
      </div>
      <div className="flex items-baseline gap-3">
        <SkeletonBox className="h-7 w-20" />
        <SkeletonBox className="h-5 w-12 rounded-full" />
      </div>
      <SkeletonBox className="h-3 w-24 mt-2" />
    </div>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [comparePeriod, setComparePeriod] = useState(true);
  const [dateRangeDays, setDateRangeDays] = useState<DateRangeDays>(60);
  const [dateRangeOpen, setDateRangeOpen] = useState(false);
  const dateRangeRef = useRef<HTMLDivElement>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [authUrl, setAuthUrl] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [topPages, setTopPages] = useState<TopPage[]>([]);

  const [overviewLoading, setOverviewLoading] = useState(false);
  const [chartLoading, setChartLoading] = useState(false);
  const [pagesLoading, setPagesLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // ── Auth check & optional OAuth callback ────────────────────────────────

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code) {
      // Exchange auth code via backend
      fetch(`/api/auth/callback?code=${encodeURIComponent(code)}`)
        .then(r => r.json())
        .then(data => {
          if (data.ok) {
            // Remove code from URL cleanly
            window.history.replaceState({}, document.title, window.location.pathname);
            checkAuthStatus();
          } else {
            setError(data.error ?? 'OAuth callback failed');
            setAuthStatus('unauthed');
          }
        })
        .catch(() => {
          setError('Failed to exchange auth code');
          setAuthStatus('unauthed');
        });
    } else {
      checkAuthStatus();
    }
  }, []);

  function checkAuthStatus() {
    fetch('/api/auth/status')
      .then(r => r.json())
      .then(data => {
        if (data.authed) {
          setAuthStatus('authed');
        } else {
          setAuthUrl(data.authUrl ?? null);
          setAuthStatus('unauthed');
        }
      })
      .catch(() => {
        setError('Could not connect to analytics server. Is it running?');
        setAuthStatus('unauthed');
      });
  }

  // ── Load data when authed ────────────────────────────────────────────────

  const loadAnalytics = useCallback(async () => {
    setError(null);
    setOverviewLoading(true);
    setChartLoading(true);
    setPagesLoading(true);

    const handleFetch = async <T,>(url: string): Promise<T | null> => {
      const r = await fetch(url);
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.error ?? `Request failed: ${r.status}`);
      }
      return r.json();
    };

    const daysParam = `days=${dateRangeDays}`;
    // Parallel fetches
    const [ov, chart, pages] = await Promise.allSettled([
      handleFetch<OverviewData>(`/api/analytics/overview?${daysParam}`),
      handleFetch<ChartPoint[]>(`/api/analytics/chart?${daysParam}`),
      handleFetch<TopPage[]>(`/api/analytics/top-pages?${daysParam}`),
    ]);

    setOverviewLoading(false);
    setChartLoading(false);
    setPagesLoading(false);

    if (ov.status === 'fulfilled' && ov.value) setOverview(ov.value);
    else if (ov.status === 'rejected') setError(ov.reason.message);

    if (chart.status === 'fulfilled' && chart.value) setChartData(chart.value);
    if (pages.status === 'fulfilled' && pages.value) setTopPages(pages.value);
  }, [dateRangeDays]);

  useEffect(() => {
    if (authStatus === 'authed') {
      loadAnalytics();
    }
  }, [authStatus, loadAnalytics]);

  // Close date range dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dateRangeRef.current && !dateRangeRef.current.contains(e.target as Node)) {
        setDateRangeOpen(false);
      }
    }
    if (dateRangeOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [dateRangeOpen]);

  // ── Derived metric cards ─────────────────────────────────────────────────

  const overviewMetrics = overview
    ? [
      { id: 'sessions', label: 'Total Sessions', value: overview.sessions.value, change: overview.sessions.change, icon: Users },
      { id: 'pageviews', label: 'Pageviews', value: overview.pageviews.value, change: overview.pageviews.change, icon: FileText },
      { id: 'avgDuration', label: 'Avg. Session Duration', value: overview.avgDuration.value, change: overview.avgDuration.change, icon: Clock },
      { id: 'bounceRate', label: 'Bounce Rate', value: overview.bounceRate.value, change: overview.bounceRate.change, icon: MousePointerClick },
    ]
    : [];

  // ── Render: not authenticated ────────────────────────────────────────────

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <RefreshCw className="h-6 w-6 animate-spin" />
          <p className="text-sm">Connecting to analytics…</p>
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthed') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-md p-10 flex flex-col items-center gap-5 max-w-sm w-full mx-4">
          <div className="bg-[#4295a5] p-3 rounded-xl flex items-center justify-center">
            <img src={logoSvg} alt="" className="h-7 w-7 object-contain" />
          </div>
          <div className="text-center">
            <h1 className="text-xl font-semibold text-slate-900">Blog Analytics</h1>
            <p className="text-sm text-slate-500 mt-1">
              Connect your Google Analytics account to view live data.
            </p>
          </div>
          {error && (
            <div className="w-full bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-rose-500 mt-0.5 shrink-0" />
              <p className="text-xs text-rose-700">{error}</p>
            </div>
          )}
          {authUrl ? (
            <a
              href={authUrl}
              className="w-full flex items-center justify-center gap-2 bg-[#4295a5] hover:bg-[#357b8a] text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors"
            >
              <LogIn className="h-4 w-4" />
              Connect Google Analytics
            </a>
          ) : (
            <p className="text-xs text-slate-400">Unable to reach analytics server.</p>
          )}
        </div>
      </div>
    );
  }

  // ── Render: authenticated dashboard ─────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-[#4295a5] p-2 rounded-lg flex items-center justify-center">
              <img src={logoSvg} alt="" className="h-5 w-5 object-contain" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight">Blog Analytics</h1>
          </div>

          <div className="flex items-center gap-4">
            <div className="relative" ref={dateRangeRef}>
              <button
                type="button"
                onClick={() => setDateRangeOpen((o) => !o)}
                className="flex items-center gap-2 text-sm text-slate-600 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-md transition-colors"
                aria-expanded={dateRangeOpen}
                aria-haspopup="listbox"
                aria-label="Select date range"
              >
                <Calendar className="h-4 w-4" />
                <span>Last {dateRangeDays} Days</span>
                <ChevronDown className={cn('h-4 w-4 transition-transform', dateRangeOpen && 'rotate-180')} />
              </button>
              {dateRangeOpen && (
                <ul
                  role="listbox"
                  className="absolute top-full left-0 mt-1 py-1 w-40 bg-white border border-slate-200 rounded-lg shadow-lg z-20"
                >
                  {DATE_RANGE_OPTIONS.map((days) => (
                    <li key={days} role="option" aria-selected={dateRangeDays === days}>
                      <button
                        type="button"
                        onClick={() => {
                          setDateRangeDays(days);
                          setDateRangeOpen(false);
                        }}
                        className={cn(
                          'w-full text-left px-3 py-2 text-sm transition-colors',
                          dateRangeDays === days
                            ? 'bg-[#4295a5]/10 text-[#357b8a] font-medium'
                            : 'text-slate-700 hover:bg-slate-50'
                        )}
                      >
                        Last {days} Days
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              onClick={loadAnalytics}
              title="Refresh data"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
            >
              <RefreshCw className={cn('h-4 w-4', (overviewLoading || chartLoading || pagesLoading) && 'animate-spin')} />
            </button>

            <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
              <label htmlFor="compare-toggle" className="text-sm font-medium text-slate-700 cursor-pointer select-none">
                Compare to previous week
              </label>
              <button
                id="compare-toggle"
                role="switch"
                aria-checked={comparePeriod}
                onClick={() => setComparePeriod(!comparePeriod)}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#4295a5] focus:ring-offset-2",
                  comparePeriod ? "bg-[#4295a5]" : "bg-slate-200"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                    comparePeriod ? "translate-x-2" : "-translate-x-2"
                  )}
                />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* Error banner */}
        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
            <p className="text-sm text-rose-700">{error}</p>
          </div>
        )}

        {/* Overview Metrics */}
        <section>
          <h2 className="text-lg font-medium text-slate-900 mb-4">Overview</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {overviewLoading
              ? [0, 1, 2, 3].map(i => <MetricCardSkeleton key={i} />)
              : overviewMetrics.map((metric) => {
                const Icon = metric.icon;
                const isBounceRate = metric.id === 'bounceRate';
                return (
                  <div key={metric.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-medium text-slate-500">{metric.label}</h3>
                      <div className="p-2 bg-slate-50 rounded-lg">
                        <Icon className="h-4 w-4 text-slate-400" />
                      </div>
                    </div>
                    <div className="flex items-baseline gap-3">
                      <p className="text-2xl font-semibold text-slate-900">{metric.value}</p>
                      {comparePeriod && (
                        <TrendBadge change={metric.change} invertColors={isBounceRate} />
                      )}
                    </div>
                    {comparePeriod && (
                      <p className="text-xs text-slate-500 mt-2">vs previous {dateRangeDays} days</p>
                    )}
                  </div>
                );
              })
            }
          </div>
        </section>

        {/* Traffic Chart */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-lg font-medium text-slate-900">Traffic Trend</h2>
              <p className="text-sm text-slate-500">Daily sessions over the selected period</p>
            </div>
          </div>

          <div className="h-[300px] w-full">
            {chartLoading ? (
              <div className="h-full flex items-center justify-center">
                <div className="flex flex-col items-center gap-2 text-slate-400">
                  <RefreshCw className="h-5 w-5 animate-spin" />
                  <span className="text-xs">Loading chart…</span>
                </div>
              </div>
            ) : chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                No data available
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorCurrent" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4295a5" stopOpacity={0.1} />
                      <stop offset="95%" stopColor="#4295a5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748b', fontSize: 12 }}
                    dy={10}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748b', fontSize: 12 }}
                  />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                    labelStyle={{ color: '#0f172a', fontWeight: 500, marginBottom: '4px' }}
                  />

                  {comparePeriod && (
                    <Line
                      type="monotone"
                      dataKey="previous"
                      name={`Previous ${dateRangeDays} Days`}
                      stroke="#94a3b8"
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      dot={false}
                      activeDot={{ r: 4, fill: '#94a3b8', stroke: '#fff', strokeWidth: 2 }}
                    />
                  )}

                  <Area
                    type="monotone"
                    dataKey="current"
                    name={`Current ${dateRangeDays} Days`}
                    stroke="#4295a5"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorCurrent)"
                    activeDot={{ r: 6, fill: '#4295a5', stroke: '#fff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Top Blog Pages Table */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-lg font-medium text-slate-900">Top Performing Blog Posts</h2>
            <p className="text-sm text-slate-500">Based on total sessions in the current period</p>
          </div>

          {pagesLoading ? (
            <div className="p-6 space-y-4">
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} className="flex items-center gap-4">
                  <SkeletonBox className="h-10 w-10 rounded-md shrink-0" />
                  <div className="flex-1 space-y-2">
                    <SkeletonBox className="h-4 w-3/4" />
                    <SkeletonBox className="h-3 w-1/3" />
                  </div>
                  <SkeletonBox className="h-5 w-16" />
                  <SkeletonBox className="h-5 w-16" />
                  <SkeletonBox className="h-5 w-16" />
                </div>
              ))}
            </div>
          ) : topPages.length === 0 ? (
            <div className="p-12 text-center text-slate-400 text-sm">
              No blog page data found. Ensure your GA4 property tracks pages matching <code>/blog/*</code>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-6 py-4 font-medium">Blog Post</th>
                    <th className="px-6 py-4 font-medium text-right">Sessions</th>
                    <th className="px-6 py-4 font-medium text-right">Avg. Duration</th>
                    <th className="px-6 py-4 font-medium text-right">Bounce Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {topPages.map((page) => (
                    <tr key={page.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="max-w-md">
                          <p className="text-sm font-medium text-slate-900 line-clamp-1" title={page.title}>
                            {page.title}
                          </p>
                          <p className="text-xs text-slate-500 mt-1">{page.path}</p>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-sm font-medium text-slate-900">
                            {page.sessions.value.toLocaleString()}
                          </span>
                          {comparePeriod && (
                            <TrendBadge change={page.sessions.change} />
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-sm font-medium text-slate-900">
                            {formatDuration(page.avgDuration.value)}
                          </span>
                          {comparePeriod && (
                            <TrendBadge change={page.avgDuration.change} />
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <span className="text-sm font-medium text-slate-900">
                            {page.bounceRate.value}%
                          </span>
                          {comparePeriod && (
                            <TrendBadge change={page.bounceRate.change} invertColors />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

      </main>
    </div>
  );
}
