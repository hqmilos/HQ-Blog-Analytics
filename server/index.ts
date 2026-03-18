import express from 'express';
import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(rootDir, '.env') });

const app = express();
app.use(express.json());

// ─── Config ─────────────────────────────────────────────────────────────────

const CLIENT_ID = process.env.GA4_CLIENT_ID!;
const CLIENT_SECRET = process.env.GA4_CLIENT_SECRET!;
const PROPERTY_ID = process.env.GA4_PROPERTY_ID!;
const REDIRECT_URI = process.env.GA4_REDIRECT_URI || 'http://localhost:3000/auth/callback';
const ENV_PATH = path.join(rootDir, '.env');

// In-memory token store (refresh token is persisted to .env)
let accessToken: string | null = null;
let refreshToken: string | null = process.env.GA4_REFRESH_TOKEN || null;
let tokenExpiry = 0;

// ─── OAuth2 Client ───────────────────────────────────────────────────────────

function createOAuth2Client() {
  const client = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);
  if (refreshToken) {
    client.setCredentials({ refresh_token: refreshToken });
  }
  return client;
}

async function getValidClient() {
  const client = createOAuth2Client();
  if (!refreshToken) return null;

  const now = Date.now();
  if (!accessToken || now >= tokenExpiry - 60_000) {
    try {
      const { credentials } = await client.refreshAccessToken();
      accessToken = credentials.access_token!;
      tokenExpiry = credentials.expiry_date ?? now + 3600_000;
      client.setCredentials(credentials);
    } catch (err) {
      console.error('[Auth] Failed to refresh token:', err);
      return null;
    }
  } else {
    client.setCredentials({ access_token: accessToken });
  }
  return client;
}

function persistRefreshToken(token: string) {
  refreshToken = token;
  let envContent = '';
  try {
    envContent = fs.readFileSync(ENV_PATH, 'utf-8');
  } catch {
    // file may not exist yet
  }
  const lines = envContent.split('\n');
  const idx = lines.findIndex(l => l.startsWith('GA4_REFRESH_TOKEN='));
  const newLine = `GA4_REFRESH_TOKEN="${token}"`;
  if (idx >= 0) {
    lines[idx] = newLine;
  } else {
    lines.push(newLine);
  }
  fs.writeFileSync(ENV_PATH, lines.join('\n'));
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function dateNDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

const ALLOWED_DAYS = [7, 14, 30, 60, 90] as const;
function getDaysParam(req: express.Request): number {
  const raw = req.query.days;
  if (raw === undefined) return 7;
  const n = parseInt(String(raw), 10);
  return ALLOWED_DAYS.includes(n as (typeof ALLOWED_DAYS)[number]) ? n : 7;
}

// Restrict to blog post URLs only: /blog/<single-slug> (excludes /blog, /blog/, /blog/category/foo, etc.)
const BLOG_POST_PATH_FILTER = {
  filter: {
    fieldName: 'pagePath',
    stringFilter: {
      matchType: 'FULL_REGEXP' as const,
      value: '^/blog/[^/]+$',
      caseSensitive: false,
    },
  },
};

// Returns YYYY-MM-DD for chart X-axis labels
function formatDateLabel(ga4DateStr: string): string {
  // GA4 returns dates as YYYYMMDD
  const y = ga4DateStr.slice(0, 4);
  const m = parseInt(ga4DateStr.slice(4, 6), 10);
  const d = parseInt(ga4DateStr.slice(6, 8), 10);
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[m - 1]} ${d}`;
}

// ─── Auth Endpoints ───────────────────────────────────────────────────────────

app.get('/api/auth/status', (_req, res) => {
  if (refreshToken) {
    res.json({ authed: true });
  } else {
    const client = createOAuth2Client();
    const authUrl = client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: ['https://www.googleapis.com/auth/analytics.readonly'],
    });
    res.json({ authed: false, authUrl });
  }
});

app.get('/api/auth/callback', async (req, res) => {
  const code = req.query.code as string;
  if (!code) {
    res.status(400).json({ error: 'Missing code' });
    return;
  }
  try {
    const client = createOAuth2Client();
    const { tokens } = await client.getToken(code);
    if (tokens.refresh_token) {
      persistRefreshToken(tokens.refresh_token);
    }
    accessToken = tokens.access_token!;
    tokenExpiry = tokens.expiry_date ?? Date.now() + 3600_000;
    res.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Auth] Callback error:', msg);
    res.status(500).json({ error: msg });
  }
});

// ─── Analytics Endpoints ─────────────────────────────────────────────────────

app.get('/api/analytics/overview', async (req, res) => {
  const client = await getValidClient();
  if (!client) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const days = getDaysParam(req);
  const analyticsData = google.analyticsdata({ version: 'v1beta', auth: client });

  try {
    // Run two date ranges in one request: current period & previous period of same length
    const response = await analyticsData.properties.runReport({
      property: `properties/${PROPERTY_ID}`,
      requestBody: {
        dateRanges: [
          { startDate: `${days}daysAgo`, endDate: 'yesterday', name: 'current' },
          { startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo`, name: 'previous' },
        ],
        metrics: [
          { name: 'sessions' },
          { name: 'screenPageViews' },
          { name: 'averageSessionDuration' },
          { name: 'bounceRate' },
        ],
        dimensionFilter: BLOG_POST_PATH_FILTER,
        keepEmptyRows: true,
      },
    });

    const rows = response.data.rows ?? [];

    // GA4 returns one row per date range when no dimensions are specified
    // With multiple date ranges and no dimensions, rows may have dateRange dimension implicitly
    // We sum by dateRangeName
    const metrics: Record<string, Record<string, number>> = { current: {}, previous: {} };

    for (const row of rows) {
      const rangeName = row.dimensionValues?.[0]?.value ?? 'current';
      const mv = row.metricValues ?? [];
      metrics[rangeName] = {
        sessions: parseFloat(mv[0]?.value ?? '0'),
        pageviews: parseFloat(mv[1]?.value ?? '0'),
        avgDuration: parseFloat(mv[2]?.value ?? '0'), // seconds
        bounceRate: parseFloat(mv[3]?.value ?? '0') * 100, // fraction → %
      };
    }

    const cur = metrics['current'];
    const prev = metrics['previous'];

    function pctChange(c: number, p: number): number | null {
      if (p === 0 || !p) return null; // No previous data to compare → "NEW"
      return parseFloat(((c - p) / p * 100).toFixed(1));
    }

    function fmtDuration(sec: number) {
      const m = Math.floor(sec / 60);
      const s = Math.round(sec % 60);
      return `${m}m ${s}s`;
    }

    res.json({
      sessions: {
        value: Math.round(cur.sessions ?? 0).toLocaleString(),
        raw: Math.round(cur.sessions ?? 0),
        change: pctChange(cur.sessions ?? 0, prev.sessions ?? 0),
      },
      pageviews: {
        value: Math.round(cur.pageviews ?? 0).toLocaleString(),
        raw: Math.round(cur.pageviews ?? 0),
        change: pctChange(cur.pageviews ?? 0, prev.pageviews ?? 0),
      },
      avgDuration: {
        value: fmtDuration(cur.avgDuration ?? 0),
        raw: Math.round(cur.avgDuration ?? 0),
        change: pctChange(cur.avgDuration ?? 0, prev.avgDuration ?? 0),
      },
      bounceRate: {
        value: `${(cur.bounceRate ?? 0).toFixed(1)}%`,
        raw: parseFloat((cur.bounceRate ?? 0).toFixed(1)),
        change: pctChange(cur.bounceRate ?? 0, prev.bounceRate ?? 0),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Overview] GA4 error:', msg);
    res.status(500).json({ error: msg });
  }
});

app.get('/api/analytics/chart', async (req, res) => {
  const client = await getValidClient();
  if (!client) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const days = getDaysParam(req);
  const analyticsData = google.analyticsdata({ version: 'v1beta', auth: client });

  try {
    const [currentResp, previousResp] = await Promise.all([
      analyticsData.properties.runReport({
        property: `properties/${PROPERTY_ID}`,
        requestBody: {
          dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }],
          dimensions: [{ name: 'date' }],
          metrics: [{ name: 'sessions' }],
          dimensionFilter: BLOG_POST_PATH_FILTER,
          orderBys: [{ dimension: { dimensionName: 'date' } }],
        },
      }),
      analyticsData.properties.runReport({
        property: `properties/${PROPERTY_ID}`,
        requestBody: {
          dateRanges: [{ startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }],
          dimensions: [{ name: 'date' }],
          metrics: [{ name: 'sessions' }],
          dimensionFilter: BLOG_POST_PATH_FILTER,
          orderBys: [{ dimension: { dimensionName: 'date' } }],
        },
      }),
    ]);

    const currentRows = currentResp.data.rows ?? [];
    const previousRows = previousResp.data.rows ?? [];

    // Build arrays of 7 days sorted by date
    const currentMap: Record<string, number> = {};
    for (const row of currentRows) {
      const date = row.dimensionValues?.[0]?.value ?? '';
      currentMap[date] = parseFloat(row.metricValues?.[0]?.value ?? '0');
    }

    const chartData = currentRows.map((row, i) => {
      const dateStr = row.dimensionValues?.[0]?.value ?? '';
      const prevRow = previousRows[i];
      return {
        date: formatDateLabel(dateStr),
        current: Math.round(parseFloat(row.metricValues?.[0]?.value ?? '0')),
        previous: prevRow ? Math.round(parseFloat(prevRow.metricValues?.[0]?.value ?? '0')) : 0,
      };
    });

    res.json(chartData);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[Chart] GA4 error:', msg);
    res.status(500).json({ error: msg });
  }
});

app.get('/api/analytics/top-pages', async (req, res) => {
  const client = await getValidClient();
  if (!client) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const days = getDaysParam(req);
  const analyticsData = google.analyticsdata({ version: 'v1beta', auth: client });

  try {
    const [currentResp, previousResp] = await Promise.all([
      analyticsData.properties.runReport({
        property: `properties/${PROPERTY_ID}`,
        requestBody: {
          dateRanges: [{ startDate: `${days}daysAgo`, endDate: 'yesterday' }],
          dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }],
          metrics: [
            { name: 'sessions' },
            { name: 'averageSessionDuration' },
            { name: 'bounceRate' },
          ],
          dimensionFilter: BLOG_POST_PATH_FILTER,
          orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
          limit: 10,
        },
      }),
      analyticsData.properties.runReport({
        property: `properties/${PROPERTY_ID}`,
        requestBody: {
          dateRanges: [{ startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }],
          dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }],
          metrics: [
            { name: 'sessions' },
            { name: 'averageSessionDuration' },
            { name: 'bounceRate' },
          ],
          dimensionFilter: BLOG_POST_PATH_FILTER,
          orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
          limit: 10,
        },
      }),
    ]);

    const currentRows = currentResp.data.rows ?? [];
    const previousRows = previousResp.data.rows ?? [];

    // Build map of pagePath → previous metrics
    const prevMap: Record<string, { sessions: number; duration: number; bounceRate: number }> = {};
    for (const row of previousRows) {
      const path = row.dimensionValues?.[0]?.value ?? '';
      prevMap[path] = {
        sessions: parseFloat(row.metricValues?.[0]?.value ?? '0'),
        duration: parseFloat(row.metricValues?.[1]?.value ?? '0'),
        bounceRate: parseFloat(row.metricValues?.[2]?.value ?? '0') * 100,
      };
    }

    function pctChange(c: number, p: number): number | null {
      if (p === 0 || !p) return null; // No previous data to compare → "NEW"
      return parseFloat(((c - p) / p * 100).toFixed(1));
    }

    const topPages = currentRows.map((row, i) => {
      const pagePath = row.dimensionValues?.[0]?.value ?? '';
      const pageTitle = row.dimensionValues?.[1]?.value ?? pagePath;
      const sessions = parseFloat(row.metricValues?.[0]?.value ?? '0');
      const duration = parseFloat(row.metricValues?.[1]?.value ?? '0');
      const bounceRate = parseFloat(row.metricValues?.[2]?.value ?? '0') * 100;
      const prev = prevMap[pagePath] ?? { sessions: 0, duration: 0, bounceRate: 0 };

      return {
        id: String(i + 1),
        title: pageTitle,
        path: pagePath,
        sessions: {
          value: Math.round(sessions),
          change: pctChange(sessions, prev.sessions),
        },
        avgDuration: {
          value: Math.round(duration),
          change: pctChange(duration, prev.duration),
        },
        bounceRate: {
          value: parseFloat(bounceRate.toFixed(1)),
          change: pctChange(bounceRate, prev.bounceRate),
        },
      };
    });

    res.json(topPages);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[TopPages] GA4 error:', msg);
    res.status(500).json({ error: msg });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.API_PORT ?? '3001', 10);
app.listen(PORT, () => {
  console.log(`[Server] GA4 proxy running on http://localhost:${PORT}`);
  console.log(`[Auth]   Authenticated: ${!!refreshToken}`);
});
