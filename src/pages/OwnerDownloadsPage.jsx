import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Lock,
  RefreshCw,
  Download,
  ShieldCheck,
  ArrowLeft,
  Monitor,
  Terminal,
  Laptop,
  Package,
} from 'lucide-react';
import { playClickSound } from '../utils/sound';

function formatBytes(bytes) {
  if (!bytes) return '—';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export const OwnerDownloadsPage = () => {
  const [ownerKey, setOwnerKey] = useState('');
  const [unlockedKey, setUnlockedKey] = useState('');
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchStats = async (keyToUse) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/downloads', {
        headers: { 'x-owner-key': keyToUse },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Access denied');
      }
      setStats(data);
      setUnlockedKey(keyToUse);
    } catch (err) {
      setError(err.message || 'Unable to unlock owner stats');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    playClickSound('confirm');
    fetchStats(ownerKey);
  };

  const totalWarmClicks = stats
    ? Object.values(stats.vercelWarmClicks || {}).reduce((sum, n) => sum + Number(n || 0), 0)
    : 0;

  return (
    <div className="min-h-screen bg-white text-slate-900 px-4 py-12">
      <div className="max-w-3xl mx-auto space-y-6 animate-fade-up">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            onClick={() => playClickSound('soft')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to FinAIOS</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Owner Private View</span>
          </span>
        </div>

        {!stats ? (
          <div className="max-w-md mx-auto rounded-3xl bg-white border border-slate-200 shadow-lg shadow-slate-200/50 p-7 space-y-5">
            <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Owner Download Counter
              </h1>
              <p className="text-xs text-slate-500">
                Private telemetry exclusively for the project owner. Enter your owner key to inspect download counts.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <input
                type="password"
                value={ownerKey}
                onChange={(e) => setOwnerKey(e.target.value)}
                placeholder="Enter owner passkey"
                autoFocus
                required
                className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900 transition-all"
              />
              {error && (
                <p className="text-xs font-medium text-rose-600">{error}</p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="btn-tactile w-full py-2.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-50"
              >
                {loading ? 'Verifying...' : 'Unlock Download Counter'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6 animate-fade-up">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl bg-slate-50 border border-slate-200 p-6">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Native Software Downloads
                </p>
                <div className="flex items-baseline gap-3 mt-1">
                  <span className="text-4xl font-bold tracking-tight text-slate-900">
                    {stats.totalReleaseDownloads}
                  </span>
                  <span className="text-xs text-slate-500">
                    GitHub Release downloads (+{totalWarmClicks} live session clicks)
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  playClickSound('click');
                  fetchStats(unlockedKey);
                }}
                disabled={loading}
                className="btn-tactile inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh Counts</span>
              </button>
            </div>

            {/* Platform Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { key: 'windows', label: 'Windows (.exe)', icon: Monitor },
                { key: 'linux', label: 'Linux (.deb/.tar.gz)', icon: Terminal },
                { key: 'macos', label: 'macOS (.dmg)', icon: Laptop },
                { key: 'bundle', label: 'Universal (.zip)', icon: Package },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2 hover-lift"
                  >
                    <div className="flex items-center justify-between text-slate-500">
                      <Icon className="w-4 h-4" />
                      <Download className="w-3 h-3 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900">
                      {stats.platformTotals?.[item.key] ?? 0}
                    </p>
                    <p className="text-[11px] text-slate-500">{item.label}</p>
                  </div>
                );
              })}
            </div>

            {/* Per-Asset GitHub Release Breakdown */}
            <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Installer Assets Breakdown
                </h2>
                <span className="text-[11px] text-slate-500">
                  {stats.releaseCount} release(s)
                </span>
              </div>
              {stats.assets?.length ? (
                <div className="divide-y divide-slate-100">
                  {stats.assets.map((asset) => (
                    <div
                      key={`${asset.tag}-${asset.name}`}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{asset.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {asset.tag} • {formatBytes(asset.size)}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-slate-100 font-semibold text-slate-900 shrink-0">
                        {asset.downloads} downloads
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  No published GitHub Release assets detected yet. Counts appear automatically once builds finish.
                </div>
              )}
            </div>

            {/* Recent Vercel Click Events */}
            <div className="rounded-3xl bg-white border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Recent Vercel Download Clicks (Current Instance)
                </h2>
                <span className="text-[11px] text-slate-500">
                  Full durable history in Vercel Logs (`FINAI_DOWNLOAD`)
                </span>
              </div>
              {stats.recentVercelClicks?.length ? (
                <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                  {stats.recentVercelClicks.map((ev, idx) => (
                    <div
                      key={`${ev.timestamp}-${idx}`}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <span className="font-medium text-slate-800">{ev.file}</span>
                      <span className="text-slate-500">
                        {ev.country} • {new Date(ev.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  No clicks captured in the current warm serverless instance yet.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
