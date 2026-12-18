import React, { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency, formatDate } from '../utils/formatters';
import { saveFileDownload } from '../utils/download';
import { Button } from '../components/common/Button';
import {
  Download,
  Printer,
  Search,
  Calendar,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';

export const AccountStatementPage = () => {
  const { user } = useAuth();
  const { transactions, invoices, customers, vendors, currency } = useFinance();
  const { showToast } = useToast();

  const todayISO = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'Income' | 'Expense' | 'Udhaar'
  const [sortBy, setSortBy] = useState('date_desc'); // 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(todayISO);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  // Strictly date-sorted ledger entries up to selected To-Date (defaults to today)
  const sortedStatement = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = transactions
      .filter((tx) => {
        const d = (tx.date || '').slice(0, 10);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        if (typeFilter === 'Udhaar') {
          const uHay = `${tx.description || ''} ${tx.category || ''} ${tx.paymentMethod || ''} ${tx.notes || ''}`.toLowerCase();
          if (!uHay.includes('udhaar')) return false;
        } else if (typeFilter !== 'all' && tx.type !== typeFilter) {
          return false;
        }
        if (q) {
          const hay = `${tx.description} ${tx.entityName} ${tx.category} ${tx.paymentMethod} ${tx.reference}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    let running = 0;
    const withBalance = filtered.map((tx) => {
      const amt = Number(tx.amount || 0);
      running += tx.type === 'Income' ? amt : -amt;
      return { ...tx, runningBalance: running };
    });

    if (sortBy === 'date_desc') {
      return [...withBalance].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }
    if (sortBy === 'amount_desc') {
      return [...withBalance].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
    }
    if (sortBy === 'amount_asc') {
      return [...withBalance].sort((a, b) => Number(a.amount || 0) - Number(b.amount || 0));
    }
    return withBalance;
  }, [transactions, fromDate, toDate, typeFilter, searchQuery, sortBy]);

  const totals = useMemo(() => {
    let credits = 0;
    let debits = 0;
    for (const tx of sortedStatement) {
      if (tx.type === 'Income') credits += Number(tx.amount || 0);
      else debits += Number(tx.amount || 0);
    }
    return { credits, debits, net: credits - debits, count: sortedStatement.length };
  }, [sortedStatement]);

  const handleDownloadStatementCSV = async () => {
    const headers = ['Date', 'Type', 'Particulars', 'Counterparty', 'Category', 'Method', 'Reference', 'Amount', 'RunningBalance'];
    const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = sortedStatement.map((tx) => [
      (tx.date || '').slice(0, 10),
      tx.type === 'Income' ? 'Credit' : 'Debit',
      tx.description || tx.entityName || '-',
      tx.entityName || '-',
      tx.category || '-',
      tx.paymentMethod || '-',
      tx.reference || '-',
      Number(tx.amount || 0).toFixed(2),
      Number(tx.runningBalance || 0).toFixed(2),
    ]);
    const csvContent = '\ufeff' + [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
    await saveFileDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      `FinAIOS-Statement-Until-${toDate || todayISO}.csv`,
      'text/csv'
    );
    showToast({
      title: 'Statement Downloaded',
      message: `Saved date-sorted statement (${rows.length} entries).`,
      type: 'success',
    });
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {/* Clean Header Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Account History &amp; Statement
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Chronological statement for{' '}
              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {user?.email}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" icon={Printer} onClick={() => setPrintModalOpen(true)}>
              Print / PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Download}
              onClick={handleDownloadStatementCSV}
            >
              Download Statement
            </Button>
          </div>
        </div>
      </div>

      {/* Google Pay-Style Summary Boxes */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Money Received (Credits)
          </span>
          <p className="text-lg sm:text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
            +{formatCurrency(totals.credits, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Money Paid (Debits)
          </span>
          <p className="text-lg sm:text-xl font-bold font-mono text-rose-600 dark:text-rose-400 mt-1">
            -{formatCurrency(totals.debits, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Closing Net Balance
          </span>
          <p className="text-lg sm:text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
            {formatCurrency(totals.net, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Records ({invoices.length} Inv · {customers.length + vendors.length} Contacts)
          </span>
          <p className="text-lg sm:text-xl font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-1">
            {totals.count} Entries
          </p>
        </div>
      </div>

      {/* Filters + Boxed Statement Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-100 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search description, counterparty, category, or reference..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
                className="bg-transparent text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
              />
              <span className="text-slate-400">→</span>
              <input
                type="date"
                value={toDate}
                max={todayISO}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
                className="bg-transparent text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort statement"
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
            >
              <option value="date_desc">Sort: Newest</option>
              <option value="date_asc">Sort: Oldest</option>
              <option value="amount_desc">Sort: Highest ₹</option>
              <option value="amount_asc">Sort: Lowest ₹</option>
            </select>

            {['all', 'Income', 'Expense', 'Udhaar'].map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setTypeFilter(opt)}
                className={`px-3 py-1.5 rounded-xl font-medium border transition-colors ${
                  typeFilter === opt
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10'
                }`}
              >
                {opt === 'all' ? 'All' : opt === 'Income' ? 'Credits' : opt === 'Expense' ? 'Debits' : 'Udhaar'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Transaction Details</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Method / Ref</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {sortedStatement.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No transactions found for this date range.
                  </td>
                </tr>
              ) : (
                sortedStatement.map((tx) => {
                  const isCredit = tx.type === 'Income';
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>{formatDate(tx.date)}</div>
                        {tx.createdAt && (
                          <div className="text-[10px] text-slate-500">
                            {new Date(tx.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                              isCredit
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isCredit ? (
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[260px]">
                              {tx.description || tx.entityName || 'Ledger Entry'}
                            </div>
                            {tx.entityName && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {tx.entityName}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {tx.category || 'Uncategorized'}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                        <div>{tx.paymentMethod}</div>
                        {tx.reference && (
                          <div className="text-[10px] font-mono text-slate-400">{tx.reference}</div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold whitespace-nowrap ${
                          isCredit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isCredit ? '+' : '-'}
                        {formatCurrency(tx.amount, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {formatCurrency(tx.runningBalance, currency)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* Custom Date Range Print / PDF Modal */}
      {printModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Print / PDF Custom Date Range
              </h3>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1"
              >
                Close
              </button>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {[
                { label: 'Last 7 Days', days: 7 },
                { label: 'Last 30 Days', days: 30 },
                { label: 'This Month', days: 'month' },
                { label: 'All Time', days: 'all' },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setToDate(now.toISOString().slice(0, 10));
                    if (p.days === 'all') {
                      setFromDate('');
                    } else if (p.days === 'month') {
                      setFromDate(`${now.toISOString().slice(0, 7)}-01`);
                    } else {
                      const d = new Date(now.getTime() - p.days * 86400000);
                      setFromDate(d.toISOString().slice(0, 10));
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:border-indigo-500/40"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">To Date</label>
                <input
                  type="date"
                  value={toDate}
                  max={todayISO}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              Showing <span className="font-semibold text-slate-700 dark:text-slate-200">{sortedStatement.length}</span> entries in selected range.
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPrintModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Printer}
                onClick={() => {
                  setPrintModalOpen(false);
                  setTimeout(() => window.print(), 150);
                }}
              >
                Print / Save PDF
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
