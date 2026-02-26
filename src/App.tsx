import React, { useState } from 'react';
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
  Calendar
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Mock Data ---

const chartData = [
  { date: 'Feb 18', current: 1200, previous: 950 },
  { date: 'Feb 19', current: 1450, previous: 1100 },
  { date: 'Feb 20', current: 1600, previous: 1050 },
  { date: 'Feb 21', current: 1350, previous: 1200 },
  { date: 'Feb 22', current: 1800, previous: 1400 },
  { date: 'Feb 23', current: 2100, previous: 1600 },
  { date: 'Feb 24', current: 1950, previous: 1550 },
];

const topBlogs = [
  {
    id: '1',
    title: '10 Ways to Optimize Your React App Performance',
    thumbnail: 'https://picsum.photos/seed/react/100/100',
    sessions: { value: 4520, change: 12.5 },
    pageviews: { value: 5100, change: 14.2 },
    avgDuration: { value: 185, change: 5.1 }, // seconds
    bounceRate: { value: 42.3, change: -2.1 }, // percentage
  },
  {
    id: '2',
    title: 'Understanding the New CSS Features in 2026',
    thumbnail: 'https://picsum.photos/seed/css/100/100',
    sessions: { value: 3840, change: 8.4 },
    pageviews: { value: 4200, change: 9.1 },
    avgDuration: { value: 142, change: -1.2 },
    bounceRate: { value: 55.1, change: 4.5 },
  },
  {
    id: '3',
    title: 'A Guide to Modern Typography in Web Design',
    thumbnail: 'https://picsum.photos/seed/type/100/100',
    sessions: { value: 2950, change: -3.2 },
    pageviews: { value: 3150, change: -2.8 },
    avgDuration: { value: 210, change: 15.4 },
    bounceRate: { value: 38.5, change: -5.6 },
  },
  {
    id: '4',
    title: 'How to Build a Design System from Scratch',
    thumbnail: 'https://picsum.photos/seed/design/100/100',
    sessions: { value: 2100, change: 24.5 },
    pageviews: { value: 2450, change: 28.1 },
    avgDuration: { value: 165, change: 8.9 },
    bounceRate: { value: 48.2, change: -1.5 },
  },
  {
    id: '5',
    title: 'The Future of AI in Frontend Development',
    thumbnail: 'https://picsum.photos/seed/ai/100/100',
    sessions: { value: 1850, change: 45.2 },
    pageviews: { value: 2100, change: 50.5 },
    avgDuration: { value: 195, change: 12.3 },
    bounceRate: { value: 41.8, change: -8.4 },
  },
];

const overviewMetrics = [
  {
    id: 'sessions',
    label: 'Total Sessions',
    value: '11,450',
    change: 18.5,
    icon: Users,
  },
  {
    id: 'pageviews',
    label: 'Pageviews',
    value: '14,200',
    change: 22.1,
    icon: FileText,
  },
  {
    id: 'avgDuration',
    label: 'Avg. Session Duration',
    value: '2m 45s',
    change: 4.2,
    icon: Clock,
  },
  {
    id: 'bounceRate',
    label: 'Bounce Rate',
    value: '45.2%',
    change: -3.5, // Negative bounce rate is good
    icon: MousePointerClick,
  },
];

// --- Helper Components ---

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

function TrendBadge({ change, invertColors = false }: { change: number; invertColors?: boolean }) {
  const isPositive = change > 0;
  const isGood = invertColors ? !isPositive : isPositive;
  
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        isGood
          ? 'bg-emerald-100 text-emerald-700'
          : 'bg-rose-100 text-rose-700'
      )}
    >
      {isPositive ? (
        <TrendingUp className="h-3 w-3" />
      ) : (
        <TrendingDown className="h-3 w-3" />
      )}
      <span>{Math.abs(change)}%</span>
    </div>
  );
}

// --- Main App ---

export default function App() {
  const [comparePeriod, setComparePeriod] = useState(true);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Top Navigation / Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-[#4295a5] p-2 rounded-lg">
              <FileText className="h-5 w-5 text-white" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight">Blog Analytics</h1>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 text-sm text-slate-600 bg-slate-100 px-3 py-1.5 rounded-md">
              <Calendar className="h-4 w-4" />
              <span>Last 7 Days</span>
            </div>
            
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
        
        {/* Overview Metrics */}
        <section>
          <h2 className="text-lg font-medium text-slate-900 mb-4">Overview</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {overviewMetrics.map((metric) => {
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
                    <p className="text-xs text-slate-500 mt-2">vs previous 7 days</p>
                  )}
                </div>
              );
            })}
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
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorCurrent" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4295a5" stopOpacity={0.1}/>
                    <stop offset="95%" stopColor="#4295a5" stopOpacity={0}/>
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
                    name="Previous 7 Days"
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
                  name="Current 7 Days"
                  stroke="#4295a5" 
                  strokeWidth={2}
                  fillOpacity={1} 
                  fill="url(#colorCurrent)" 
                  activeDot={{ r: 6, fill: '#4295a5', stroke: '#fff', strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Top Blogs Table */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-lg font-medium text-slate-900">Top Performing Blogs</h2>
            <p className="text-sm text-slate-500">Based on total sessions in the current period</p>
          </div>
          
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
                {topBlogs.map((blog) => (
                  <tr key={blog.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        <img 
                          src={blog.thumbnail} 
                          alt="" 
                          className="w-12 h-12 rounded-md object-cover border border-slate-200"
                          referrerPolicy="no-referrer"
                        />
                        <div className="max-w-md">
                          <p className="text-sm font-medium text-slate-900 line-clamp-1" title={blog.title}>
                            {blog.title}
                          </p>
                          <p className="text-xs text-slate-500 mt-1">/blog/{blog.title.toLowerCase().replace(/\s+/g, '-')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-sm font-medium text-slate-900">
                          {blog.sessions.value.toLocaleString()}
                        </span>
                        {comparePeriod && (
                          <TrendBadge change={blog.sessions.change} />
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-sm font-medium text-slate-900">
                          {formatDuration(blog.avgDuration.value)}
                        </span>
                        {comparePeriod && (
                          <TrendBadge change={blog.avgDuration.change} />
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-sm font-medium text-slate-900">
                          {blog.bounceRate.value}%
                        </span>
                        {comparePeriod && (
                          <TrendBadge change={blog.bounceRate.change} invertColors />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

      </main>
    </div>
  );
}
