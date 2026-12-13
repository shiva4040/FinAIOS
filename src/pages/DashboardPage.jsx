import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useFinance } from '../context/FinanceContext';
import { udhaarApi } from '../api/udhaar';
import { StatCard } from '../components/common/StatCard';
import { GlassCard } from '../components/common/GlassCard';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { AIInsightCard } from '../components/common/AIInsightCard';
import { AddTransactionModal } from '../components/modals/AddTransactionModal';
import { formatCurrency, formatDate, formatPercentage, formatCompactAxis } from '../utils/formatters';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  Plus,
  FileText,
  Clock,
  CheckCircle,
  AlertCircle,
  Sparkles,
  Layers,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from 'recharts';

export const DashboardPage = () => {
  const { user } = useAuth();
  const { isDark, t } = useTheme();
  const {
    transactions,
    financialSummary,
    invoiceSummary,
    monthlyCashFlowData,
    expenseCategoryBreakdown,
    currency,
  } = useFinance();

  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.28)';
  const axisStroke = isDark ? '#94a3b8' : '#64748b';
  const currencySym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';
  const hasExpenseSlices = expenseCategoryBreakdown.some((c) => c.value > 0);
  const pieChartData = hasExpenseSlices
    ? expenseCategoryBreakdown
    : [{ name: 'No Expenses Yet', value: 1, color: isDark ? 'rgba(148,163,184,0.22)' : '#e2e8f0', isEmpty: true }];

  const navigate = useNavigate();
  const [isAddTxModalOpen, setIsAddTxModalOpen] = useState(false);
  const [udhaarSummary, setUdhaarSummary] = useState({ total_remaining: 0, count: 0 });

  useEffect(() => {
    let active = true;
    udhaarApi
      .listUdhaar({ timeoutMs: 8000, retries: 1 })
      .then((res) => {
        if (active && res?.summary) setUdhaarSummary(res.summary);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Dynamic greeting based on time of day
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('goodMorning');
    if (hour < 18) return t('goodAfternoon');
    return t('goodEvening');
  };

  const recentTransactions = transactions.slice(0, 5);
  const topExpenseCategory = expenseCategoryBreakdown[0];
  const currentMonthName = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const thisMonthNet =
    (financialSummary.thisMonthIncome || 0) - (financialSummary.thisMonthExpenses || 0);
  const totalExpenseBreakdown = expenseCategoryBreakdown.reduce(
    (sum, item) => sum + Number(item.value || 0),
    0
  );

  const dashboardInsight =
    transactions.length === 0
      ? 'No ledger entries recorded yet. Add your first income, expense, or invoice to unlock live AI cash-flow analysis.'
      : topExpenseCategory
      ? `Net cash flow stands at ${formatCurrency(financialSummary.netCashFlow, currency)}. ${topExpenseCategory.name} is currently your largest expense category (${topExpenseCategory.percentage}% of spend).`
      : `Recorded ${formatCurrency(financialSummary.totalIncome, currency)} in income and ${formatCurrency(financialSummary.totalExpenses, currency)} in expenses.`;

  // Custom Recharts Tooltip for glass UI
  const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white/95 dark:bg-slate-900/95 p-3 rounded-xl border border-slate-200 dark:border-white/15 shadow-xl text-xs">
          <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">{label}</p>
          {payload.map((entry, index) => (
            <div key={`item-${index}`} className="flex items-center gap-2 py-0.5">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-slate-600 dark:text-slate-400 capitalize">{entry.name}:</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {formatCurrency(entry.value, currency)}
              </span>
            </div>
          ))}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in">
      {/* Header Greeting & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans">
            {getGreeting()}, {user?.name || 'there'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t('dashboardSubtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
          <Button
            variant="secondary"
            size="md"
            icon={FileText}
            onClick={() => navigate('/invoices/create')}
          >
            {t('createInvoice')}
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => navigate('/udhaar')}
          >
            {t('navUdhaar')}{udhaarSummary.total_remaining > 0 ? ` (${formatCurrency(udhaarSummary.total_remaining, currency)})` : ''}
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={Plus}
            onClick={() => setIsAddTxModalOpen(true)}
          >
            {t('addTransaction')}
          </Button>
        </div>
      </div>

      {/* AI Insight Header Component */}
      <AIInsightCard
        insight={dashboardInsight}
        query="Analyze my cash flow, top expenses, and current financial health."
        actionText="Ask FinAIOS Copilot"
      />

      {/* Primary Financial Metric Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <StatCard
          title={t('totalTreasuryBalance')}
          value={formatCurrency(financialSummary.totalBalance, currency)}
          subtitle="cumulative net balance"
          icon={Wallet}
          accentColor="indigo"
        />
        <StatCard
          title={t('totalIncome')}
          value={formatCurrency(financialSummary.totalIncome, currency)}
          change={
            financialSummary.incomeMomPct
              ? formatPercentage(financialSummary.incomeMomPct)
              : undefined
          }
          changeType={financialSummary.incomeMomPct >= 0 ? 'positive' : 'negative'}
          subtitle={`${currentMonthName} MoM`}
          icon={TrendingUp}
          accentColor="emerald"
        />
        <StatCard
          title={t('totalExpenses')}
          value={formatCurrency(financialSummary.totalExpenses, currency)}
          change={
            financialSummary.expenseMomPct
              ? formatPercentage(financialSummary.expenseMomPct)
              : undefined
          }
          changeType={financialSummary.expenseMomPct <= 0 ? 'positive' : 'negative'}
          subtitle="operational expenditures"
          icon={TrendingDown}
          accentColor="rose"
        />
        <StatCard
          title={t('netCashFlow')}
          value={formatCurrency(financialSummary.netCashFlow, currency)}
          changeType={financialSummary.netCashFlow >= 0 ? 'positive' : 'negative'}
          subtitle="net surplus / deficit"
          icon={Sparkles}
          accentColor="sky"
        />
      </div>

      {/* Middle Row: Income vs Expenses Area Chart & Expense Breakdown Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Income vs Expenses Chart (2 columns on lg) */}
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t('incomeVsExpenses')}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Comparison across trailing 7 months of operational flow
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span className="text-slate-300">Income</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                <span className="text-slate-300">Expenses</span>
              </div>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyCashFlowData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#F43F5E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis
                  dataKey="month"
                  stroke={axisStroke}
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: gridStroke }}
                />
                <YAxis
                  stroke={axisStroke}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => formatCompactAxis(val, currencySym)}
                />
                <Tooltip content={<CustomTooltip />} />
                <Area
                  type="monotone"
                  dataKey="income"
                  name="Income"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#10B981', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  fillOpacity={1}
                  fill="url(#incomeGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="expenses"
                  name="Expenses"
                  stroke="#F43F5E"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#F43F5E', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  fillOpacity={1}
                  fill="url(#expenseGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        {/* Expense Breakdown Donut */}
        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t('expenseBreakdown')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('topBudgetAllocations')}</p>
            </div>
            <span className="text-xs text-indigo-400 font-medium">This Month</span>
          </div>

          <div className="h-56 w-full relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieChartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={66}
                  paddingAngle={hasExpenseSlices ? 3 : 0}
                  dataKey="value"
                  labelLine={hasExpenseSlices}
                  label={
                    hasExpenseSlices
                      ? ({ name, percentage }) => `${name} (${percentage}%)`
                      : false
                  }
                >
                  {pieChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                {hasExpenseSlices && <Tooltip content={<CustomTooltip />} />}
              </PieChart>
            </ResponsiveContainer>
            {/* Center total */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Total</span>
              <span className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatCurrency(totalExpenseBreakdown, currency)}
              </span>
            </div>
          </div>

          <div className="space-y-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/10 max-h-36 overflow-y-auto">
            {expenseCategoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                Add an expense to view category allocations.
              </p>
            ) : (
              expenseCategoryBreakdown.slice(0, 4).map((cat) => (
                <div key={cat.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 truncate">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                    <span className="text-slate-700 dark:text-slate-300 truncate">{cat.name}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-slate-500 dark:text-slate-400">{cat.percentage}%</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-200">
                      {formatCurrency(cat.value, currency)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </GlassCard>
      </div>

      {/* Invoice Status Snapshot & Monthly Cash Flow Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Invoice Status Card */}
        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Invoice Status</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Accounts Receivable pipeline</p>
            </div>
            <NavLink
              to="/invoices"
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 flex items-center gap-1 font-medium transition-colors"
            >
              All Invoices
              <ArrowRight className="w-3 h-3" />
            </NavLink>
          </div>

          <div className="grid grid-cols-3 gap-3 mb-4">
            <button
              type="button"
              onClick={() => navigate('/invoices')}
              className="text-left p-3 rounded-xl glass-subtle border border-emerald-500/20 bg-emerald-500/[0.04] hover:border-emerald-500/40 transition-colors"
            >
              <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 mb-1">
                <CheckCircle className="w-3.5 h-3.5" />
                <span className="text-[10px] font-bold uppercase">Paid</span>
              </div>
              <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatCurrency(invoiceSummary.paid, currency)}
              </p>
              <span className="text-[10px] text-slate-500">{invoiceSummary.paidCount || 0} inv</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/invoices')}
              className="text-left p-3 rounded-xl glass-subtle border border-amber-500/20 bg-amber-500/[0.04] hover:border-amber-500/40 transition-colors"
            >
              <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 mb-1">
                <Clock className="w-3.5 h-3.5" />
                <span className="text-[10px] font-bold uppercase">Pending</span>
              </div>
              <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatCurrency(invoiceSummary.pending, currency)}
              </p>
              <span className="text-[10px] text-slate-500">{invoiceSummary.pendingCount || 0} inv</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/invoices')}
              className="text-left p-3 rounded-xl glass-subtle border border-rose-500/20 bg-rose-500/[0.04] hover:border-rose-500/40 transition-colors"
            >
              <div className="flex items-center gap-1 text-rose-600 dark:text-rose-400 mb-1">
                <AlertCircle className="w-3.5 h-3.5" />
                <span className="text-[10px] font-bold uppercase">Overdue</span>
              </div>
              <p className="text-sm font-bold font-mono text-rose-600 dark:text-rose-300">
                {formatCurrency(invoiceSummary.overdue, currency)}
              </p>
              <span className="text-[10px] text-slate-500">{invoiceSummary.overdueCount || 0} inv</span>
            </button>
          </div>

          {(() => {
            const arTotal = (invoiceSummary.paid || 0) + (invoiceSummary.pending || 0) + (invoiceSummary.overdue || 0);
            const paidPct = arTotal > 0 ? Math.round((invoiceSummary.paid / arTotal) * 100) : 0;
            const pendPct = arTotal > 0 ? Math.round((invoiceSummary.pending / arTotal) * 100) : 0;
            const overPct = arTotal > 0 ? Math.max(0, 100 - paidPct - pendPct) : 0;
            return (
              <div className="mb-4 space-y-1.5">
                <div className="flex justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Collection Rate: {paidPct}%</span>
                  <span>Total: {formatCurrency(arTotal, currency)}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden flex">
                  {paidPct > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${paidPct}%` }} />}
                  {pendPct > 0 && <div className="bg-amber-500 h-full" style={{ width: `${pendPct}%` }} />}
                  {overPct > 0 && <div className="bg-rose-500 h-full" style={{ width: `${overPct}%` }} />}
                </div>
              </div>
            );
          })()}

          {/* Quick Invoice AI insight */}
          <div className="p-3.5 rounded-xl glass-panel border border-amber-500/30 bg-amber-500/[0.05] text-xs">
            <div className="flex items-center justify-between text-amber-600 dark:text-amber-400 font-semibold mb-1">
              <span>Collection Health</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20">
                {invoiceSummary.overdueCount > 0 ? 'Attention' : 'Healthy'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-xs">
              {invoiceSummary.overdueCount > 0
                ? `${invoiceSummary.overdueCount} overdue invoice${invoiceSummary.overdueCount > 1 ? 's' : ''} totaling ${formatCurrency(invoiceSummary.overdue, currency)} require follow-up.`
                : 'No overdue invoices on record.'}
            </p>
          </div>
        </GlassCard>

        {/* Monthly Cash Flow Movement Chart (2 columns on lg) */}
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">Monthly Net Cash Flow</h3>
              <p className="text-xs text-slate-400 mt-0.5">Net capital added to company treasury</p>
            </div>
            <span
              className={`text-xs font-mono font-semibold ${
                thisMonthNet >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {thisMonthNet >= 0 ? '+' : ''}
              {formatCurrency(thisMonthNet, currency)} this month
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyCashFlowData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="month" stroke={axisStroke} fontSize={11} tickLine={false} />
                <YAxis
                  stroke={axisStroke}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => formatCompactAxis(val, currencySym)}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar
                  dataKey="netFlow"
                  name="Net Cash Flow"
                  fill="#6366F1"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* Recent Transactions Table */}
      <GlassCard>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Recent Transactions</h3>
            <p className="text-xs text-slate-400 mt-0.5">Real-time ledger updates across all bank accounts</p>
          </div>
          <NavLink
            to="/transactions"
            className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium transition-colors"
          >
            View All Ledger Entries
            <ArrowRight className="w-3.5 h-3.5" />
          </NavLink>
        </div>

        <div className="overflow-x-auto -mx-4 sm:-mx-6 px-4 sm:px-6">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 uppercase tracking-wider font-semibold text-[10px]">
                <th className="py-3 px-3">Transaction</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Payment Method</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recentTransactions.map((tx) => {
                const isIncome = tx.type === 'Income';
                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-white/[0.03] transition-colors group cursor-pointer"
                    onClick={() => navigate('/transactions')}
                  >
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                            isIncome
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          }`}
                        >
                          {isIncome ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                        </div>
                        <div>
                          <p className="font-medium text-slate-200 group-hover:text-white transition-colors truncate max-w-xs">
                            {tx.description}
                          </p>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {tx.reference || tx.id}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-slate-300">{tx.category}</td>
                    <td className="py-3.5 px-3 text-slate-400 whitespace-nowrap">
                      <div>{formatDate(tx.date)}</div>
                      {tx.createdAt && (
                        <div className="text-[10px] text-slate-500 font-mono">
                          {new Date(tx.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-slate-300">{tx.paymentMethod}</td>
                    <td className="py-3.5 px-3 text-right font-mono font-semibold whitespace-nowrap">
                      <span className={isIncome ? 'text-emerald-400' : 'text-slate-100'}>
                        {isIncome ? '+' : '−'}
                        {formatCurrency(tx.amount, currency)}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      <Badge
                        variant={tx.status === 'Completed' ? 'income' : 'warning'}
                        size="sm"
                      >
                        {tx.status}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Add Transaction Modal */}
      <AddTransactionModal
        isOpen={isAddTxModalOpen}
        onClose={() => setIsAddTxModalOpen(false)}
      />
    </div>
  );
};
