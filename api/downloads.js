import crypto from 'node:crypto';

const GITHUB_RELEASES_URL = 'https://api.github.com/repos/shiva4040/finAI/releases';

// Default salted SHA-256 hash of "finai-owner-2026" used only when OWNER_STATS_KEY
// env var is not explicitly configured in Vercel Project Settings -> Environment Variables.
const DEFAULT_SALT = 'finai-telemetry-v1:';
const DEFAULT_KEY_HASH = crypto
  .createHash('sha256')
  .update(`${DEFAULT_SALT}finai-owner-2026`)
  .digest('hex');

// Warm serverless instance telemetry buffer + counters (paired with durable GitHub Release counts).
const warmTelemetry = {
  clicksByPlatform: {},
  recentEvents: [],
};

function isAuthorizedOwner(providedKey) {
  if (!providedKey || typeof providedKey !== 'string') return false;
  const trimmed = providedKey.trim();
  if (!trimmed) return false;

  const configuredKey = process.env.OWNER_STATS_KEY;
  if (configuredKey) {
    const a = crypto.createHash('sha256').update(trimmed).digest();
    const b = crypto.createHash('sha256').update(configuredKey.trim()).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const candidateHash = crypto
    .createHash('sha256')
    .update(`${DEFAULT_SALT}${trimmed}`)
    .digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(candidateHash, 'utf8'),
    Buffer.from(DEFAULT_KEY_HASH, 'utf8')
  );
}

function classifyPlatform(filename = '') {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.exe')) return 'windows';
  if (lower.endsWith('.deb') || lower.endsWith('.tar.gz')) return 'linux';
  if (lower.endsWith('.dmg')) return 'macos';
  if (lower.endsWith('.zip')) return 'bundle';
  return 'other';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method === 'POST') {
    let payload = {};
    try {
      if (typeof req.body === 'string') {
        payload = JSON.parse(req.body || '{}');
      } else if (req.body && typeof req.body === 'object') {
        payload = req.body;
      }
    } catch {
      payload = {};
    }

    const platform = String(payload.platform || 'unknown').slice(0, 32);
    const file = String(payload.file || 'unknown').slice(0, 128);
    const country = String(req.headers['x-vercel-ip-country'] || 'unknown');
    const event = {
      timestamp: new Date().toISOString(),
      platform,
      file,
      country,
    };

    warmTelemetry.clicksByPlatform[platform] =
      (warmTelemetry.clicksByPlatform[platform] || 0) + 1;
    warmTelemetry.recentEvents.unshift(event);
    if (warmTelemetry.recentEvents.length > 50) {
      warmTelemetry.recentEvents.length = 50;
    }

    // Durable structured log in Vercel Runtime Logs
    console.log(JSON.stringify({ event: 'FINAI_DOWNLOAD', ...event }));
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'GET') {
    const ownerKey = req.headers['x-owner-key'];
    if (!isAuthorizedOwner(ownerKey)) {
      return res.status(401).json({
        error: 'Unauthorized: valid owner passkey required.',
      });
    }

    try {
      const ghHeaders = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'FinAI-Owner-Telemetry',
      };
      if (process.env.GITHUB_TOKEN) {
        ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
      }

      const ghRes = await fetch(GITHUB_RELEASES_URL, { headers: ghHeaders });
      let releases = [];
      let totalReleaseDownloads = 0;
      const platformTotals = { windows: 0, linux: 0, macos: 0, bundle: 0, other: 0 };
      const assets = [];

      if (ghRes.ok) {
        const data = await ghRes.json();
        if (Array.isArray(data)) {
          releases = data;
          for (const rel of data) {
            for (const asset of rel.assets || []) {
              const count = Number(asset.download_count || 0);
              const osGroup = classifyPlatform(asset.name);
              totalReleaseDownloads += count;
              platformTotals[osGroup] = (platformTotals[osGroup] || 0) + count;
              assets.push({
                tag: rel.tag_name,
                name: asset.name,
                platform: osGroup,
                size: asset.size,
                downloads: count,
                updatedAt: asset.updated_at,
              });
            }
          }
        }
      }

      return res.status(200).json({
        totalReleaseDownloads,
        releaseCount: releases.length,
        platformTotals,
        assets,
        vercelWarmClicks: warmTelemetry.clicksByPlatform,
        recentVercelClicks: warmTelemetry.recentEvents,
        customEnvConfigured: Boolean(process.env.OWNER_STATS_KEY),
      });
    } catch (err) {
      return res.status(500).json({
        error: 'Failed to load telemetry summary',
        detail: err?.message || 'Unknown error',
      });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
