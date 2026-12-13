import React, { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Database,
  Users,
  Activity,
  RefreshCw,
  Lock,
  Search,
  CheckCircle2,
  Clock,
  Globe,
  ArrowLeft,
  Crown,
  Cpu,
  Coins,
  RotateCcw,
} from 'lucide-react';
import { systemApi } from '../api/system';
import { formatRelativeTime } from '../utils/formatters';

export const DevAdminPage = () => {
  const [adminKey, setAdminKey] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState(null);
  const [error, setError] = useState('');
  const [filterText, setFilterText] = useState('');

  const unlockAndLoad = useCallback(async (passwordInput) => {
    const trimmed = (passwordInput || '').trim();
    if (!trimmed) {
      setError('Please enter your Admin Password.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await systemApi.verifyAdminPassword(trimmed);
      const data = await systemApi.getAdminOverview(trimmed);
      setOverview(data);
      setUnlocked(true);
    } catch (err) {
      setOverview(null);
      setUnlocked(false);
      setError(err?.message || 'Invalid admin password.');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    if (!unlocked) return;
    setLoading(true);
    setError('');
    try {
      const data = await systemApi.getAdminOverview(adminKey);
      setOverview(data);
    } catch (err) {
      setError(err?.message || 'Failed to refresh telemetry.');
    } finally {
      setLoading(false);
    }
  }, [adminKey, unlocked]);

  const handleUpdateSubscription = async (userId, payload) => {
    setUpdatingUserId(userId);
    try {
      await systemApi.updateAdminUserSubscription(userId, payload, adminKey);
      await refreshOverview();
    } catch (err) {
      setError(err?.message || 'Failed to update subscription/credits.');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const filteredUsers = (overview?.users || []).filter((u) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.auth_provider || '').toLowerCase().includes(q) ||
      (u.plan_tier || '').toLowerCase().includes(q) ||
      (u.ai_provider || '').toLowerCase().includes(q) ||
      (u.ai_model || '').toLowerCase().includes(q)
    );
  });

  if (!unlocked || !overview) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0d0d10] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-white/10 p-7 space-y-5 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Lock className="w-5 h-5" />
            </div>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>FinAIOS</span>
            </Link>
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight">Developer Operations Telemetry</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Enter your FinAIOS password or Render{' '}
              <code className="font-mono text-indigo-600 dark:text-indigo-300">ADMIN_SECRET_KEY</code> to unlock the Admin Console.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockAndLoad(adminKey);
            }}
            className="space-y-3"
          >
            <input
              type="password"
              autoFocus
              value={adminKey}
              onChange={(e) => setAdminKey(e.target.value)}
              placeholder="Enter Admin Password"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0d0d10] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            />
            {error && <p className="text-xs text-rose-500">{error}</p>}
            <button
              type="submit"
              disabled={loading || !adminKey.trim()}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all disabled:opacity-50"
            >
              {loading ? 'Verifying Admin Password...' : 'Unlock Developer Admin Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0d0d10] text-slate-900 dark:text-slate-100 p-4 sm:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight flex flex-wrap items-center gap-2">
                FinAIOS Developer Telemetry
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  {overview.database_engine}
                </span>
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Authorized as <span className="text-indigo-600 dark:text-indigo-300 font-medium">{overview.authorized_as}</span> •{' '}
                {overview.database_connected ? 'Database Connected' : 'Database Offline'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              to="/dashboard"
              className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300"
            >
              Back to Workspace
            </Link>
            <button
              type="button"
              onClick={() => {
                setUnlocked(false);
                setOverview(null);
                setAdminKey('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-600 dark:text-rose-300"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
            <button
              type="button"
              onClick={refreshOverview}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Live Users</span>
            </button>
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {[
            { label: 'Total Accounts', value: overview.summary.total_users, icon: Users },
            { label: 'Logged In Now', value: overview.summary.currently_logged_in_users, icon: CheckCircle2 },
            { label: 'Active Sessions', value: overview.summary.active_sessions, icon: Activity },
            { label: 'Logins (24h)', value: overview.summary.logins_last_24h, icon: Clock },
            { label: 'Google Linked', value: overview.summary.google_users, icon: Globe },
            { label: 'Paid Plans', value: overview.summary.paid_subscribers ?? 0, icon: Crown },
            {
              label: 'API Credits Used',
              value: (overview.summary.total_ai_credits_used ?? 0).toLocaleString(),
              icon: Coins,
            },
            { label: 'Total Ledger Tx', value: overview.summary.total_transactions, icon: Database },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-white/10 p-4 space-y-1.5 shadow-xs"
              >
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                  <span className="text-[11px] font-medium">{card.label}</span>
                  <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                </div>
                <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white">{card.value}</p>
              </div>
            );
          })}
        </div>

        {/* Users Table */}
        <div className="rounded-2xl bg-white dark:bg-[#141417] border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Registered Accounts &amp; Live Sessions</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspect who signed in, authentication provider, plan tier, and IP activity.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by email, name, tier..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d0d10] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0d0d10] text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Auth</th>
                  <th className="py-3 px-4">Subscription &amp; Controls</th>
                  <th className="py-3 px-4">AI Model &amp; Provider</th>
                  <th className="py-3 px-4">API Credits</th>
                  <th className="py-3 px-4">Session Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Tx / Inv</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                {filteredUsers.map((u) => {
                  const used = u.ai_credits_used ?? 0;
                  const limit = u.ai_credits_limit || 10000;
                  const pct = Math.min(100, Math.round((used / limit) * 100));
                  const busy = updatingUserId === u.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {u.avatar_url ? (
                            <img src={u.avatar_url} alt="" className="w-7 h-7 rounded-lg object-cover" />
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center font-bold uppercase text-[11px]">
                              {(u.name || u.email || 'U').slice(0, 2)}
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{u.name}</div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            u.auth_provider === 'google'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10'
                          }`}
                        >
                          {u.auth_provider === 'google' ? 'Google' : 'Email'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1">
                          {[
                            { id: 'basic', label: 'Free' },
                            { id: 'pro', label: 'Silver' },
                            { id: 'gold', label: 'Gold' },
                          ].map((tierOpt) => {
                            const active = (u.plan_tier || 'basic') === tierOpt.id;
                            return (
                              <button
                                key={tierOpt.id}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleUpdateSubscription(u.id, { plan_tier: tierOpt.id })
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors ${
                                  active
                                    ? tierOpt.id === 'gold'
                                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/50'
                                      : tierOpt.id === 'pro'
                                        ? 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-200 border-indigo-500/50'
                                        : 'bg-slate-800 text-white border-slate-700'
                                    : 'bg-slate-100 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10 hover:text-slate-900 dark:hover:text-white'
                                } disabled:opacity-50`}
                              >
                                {tierOpt.id === 'gold' && <Crown className="w-2.5 h-2.5" />}
                                {tierOpt.label}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-200">
                            <Cpu className="w-3 h-3 text-indigo-400" />
                            {u.ai_model || 'gemini-2.5-flash-lite'}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {u.ai_provider || 'auto'}
                            {u.has_custom_api_key ? ' · Custom Key' : ''}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 min-w-[165px]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="text-slate-300">
                              {used.toLocaleString()} / {limit.toLocaleString()}
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleUpdateSubscription(u.id, { reset_credits: true })}
                              title="Reset API credits to 0"
                              className="inline-flex items-center gap-0.5 text-indigo-400 hover:text-indigo-300 disabled:opacity-50"
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              Reset
                            </button>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                pct > 85 ? 'bg-rose-500' : 'bg-indigo-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {u.is_currently_logged_in ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Logged In ({u.active_sessions})
                          </span>
                        ) : (
                          <span className="text-slate-500 text-[11px]">Offline</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-300 font-mono text-[11px]">
                        <div>{u.last_login_at ? formatRelativeTime(u.last_login_at) : '—'}</div>
                        <div className="text-[10px] text-slate-500">{u.last_login_ip || ''}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-200">
                        {u.transactions_count} tx · {u.invoices_count} inv
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
