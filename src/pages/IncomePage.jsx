import React, { useState, useMemo } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { GlassCard } from '../components/common/GlassCard';
import { StatCard } from '../components/common/StatCard';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { AddIncomeModal } from '../components/modals/AddIncomeModal';
import { ImportCSVModal } from '../components/modals/ImportCSVModal';
import { AIInsightCard } from '../components/common/AIInsightCard';
import { formatCurrency, formatDate, formatPercentage, formatCompactAxis } from '../utils/formatters';
import {
  TrendingUp,
  Plus,
  Upload,
  Edit2,
  Trash2,
  Layers,
  ArrowUpRight,
  Search,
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
} from 'recharts';

export const IncomePage = () => {
  const { transactions, financialSummary, deleteTransaction, monthlyCashFlowData, incomeCategoryBreakdown, currency } = useFinance();
  const { isDark, t } = useTheme();
  const { showToast } = useToast();
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.28)';
  const axisStroke = isDark ? '#94a3b8' : '#64748b';
  const currencySym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';
  const hasIncomeSlices = (incomeCategoryBreakdown || []).some((c) => c.value > 0);
  const incomePieData = hasIncomeSlices
    ? incomeCategoryBreakdown
    : [{ name: 'No Income Yet', value: 1, color: isDark ? 'rgba(148,163,184,0.22)' : '#e2e8f0', isEmpty: true }];
  const totalIncomeBreakdown = (incomeCategoryBreakdown || []).reduce(
    (sum, item) => sum + Number(item.value || 0),
    0
  );

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Income items only
  const incomeList = useMemo(() => {
    return transactions.filter(
      (t) =>
        t.type === 'Income' &&
        (searchTerm === '' ||
          t.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
          t.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
          t.paymentMethod.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  }, [transactions, searchTerm]);

  const handleDeleteConfirm = async () => {
    if (deletingId) {
      try {
        await deleteTransaction(deletingId);
        showToast({
          title: 'Income Entry Removed',
          message: 'The income entry was deleted successfully.',
          type: 'info',
        });
      } catch (err) {
        showToast({
          title: 'Delete Failed',
          message: err?.message || 'Unable to delete income entry.',
          type: 'error',
        });
      } finally {
        setDeletingId(null);
      }
    }
  };

  const chartData = monthlyCashFlowData.map((d) => ({
    month: d.month,
    income: d.income,
  }));

  const currentMonthLabel = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const topIncomeCat = incomeCategoryBreakdown?.[0];
  const incomeInsight =
    incomeList.length === 0
      ? 'No income entries recorded yet. Add your first inflow or import a CSV to see live revenue analytics.'
      : topIncomeCat
      ? `${topIncomeCat.name} accounts for ${topIncomeCat.percentage}% of your income (${formatCurrency(topIncomeCat.value, currency)} across ${topIncomeCat.count} entries).`
      : `Total recognized income is ${formatCurrency(financialSummary.totalIncome, currency)} across ${incomeList.length} entries.`;

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans">
            {t('revenueTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t('revenueSubtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
          <Button
            variant="outline"
            size="md"
            icon={Upload}
            onClick={() => setIsImportModalOpen(true)}
          >
            Import CSV
          </Button>
          <Button
            variant="success"
            size="md"
            icon={Plus}
            onClick={() => setIsAddModalOpen(true)}
          >
            Add Income Entry
          </Button>
        </div>
      </div>

      {/* AI Insight */}
      <AIInsightCard
        insight={incomeInsight}
        query="Provide a breakdown of my revenue sources and monthly trends."
        actionText="Ask FinAIOS"
      />

      {/* Top Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <StatCard
          title="Total Lifetime Income"
          value={formatCurrency(financialSummary.totalIncome, currency)}
          subtitle={`${incomeList.length} recorded inflow${incomeList.length === 1 ? '' : 's'}`}
          icon={TrendingUp}
          accentColor="emerald"
        />
        <StatCard
          title="Income This Month"
          value={formatCurrency(financialSummary.thisMonthIncome, currency)}
          change={
            financialSummary.incomeMomPct
              ? formatPercentage(financialSummary.incomeMomPct)
              : undefined
          }
          changeType={financialSummary.incomeMomPct >= 0 ? 'positive' : 'negative'}
          subtitle={`${currentMonthLabel} recognized`}
          icon={ArrowUpRight}
          accentColor="emerald"
        />
        <StatCard
          title="Average Monthly Revenue"
          value={formatCurrency(financialSummary.avgMonthlyIncome, currency)}
          subtitle="monthly average run rate"
          icon={Layers}
          accentColor="indigo"
        />
      </div>

      {/* Income Charts Row: Velocity Area + Revenue Breakdown Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <GlassCard className="lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Income Velocity &amp; Trend</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Monthly recognized inflow</p>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
              {financialSummary.incomeMomPct
                ? `${formatPercentage(financialSummary.incomeMomPct)} MoM`
                : 'Live Ledger'}
            </span>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="incomeOnlyGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="month" stroke={axisStroke} fontSize={11} tickLine={false} />
                <YAxis
                  stroke={axisStroke}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val) => formatCompactAxis(val, currencySym)}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      return (
                        <div className="bg-white/95 dark:bg-slate-900/95 p-3 rounded-xl border border-slate-200 dark:border-white/15 shadow-xl text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">{label}</p>
                          <p className="text-emerald-600 dark:text-emerald-400 font-mono font-bold">
                            {formatCurrency(payload[0].value, currency)}
                          </p>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="income"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#10B981', strokeWidth: 0 }}
                  activeDot={{ r: 6 }}
                  fillOpacity={1}
                  fill="url(#incomeOnlyGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        {/* Revenue Category Breakdown Donut */}
        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Revenue Mix</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Income by source category</p>
            </div>
          </div>

          <div className="h-44 w-full relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={incomePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={68}
                  paddingAngle={hasIncomeSlices ? 3 : 0}
                  dataKey="value"
                >
                  {incomePieData.map((entry, index) => (
                    <Cell key={`inc-cell-${index}`} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                {hasIncomeSlices && (
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-white/95 dark:bg-slate-900/95 p-2.5 rounded-xl border border-slate-200 dark:border-white/15 shadow-xl text-xs">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{payload[0].name}</p>
                            <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {formatCurrency(payload[0].value, currency)}
                            </p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                )}
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">Total</span>
              <span className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100">
                {formatCurrency(totalIncomeBreakdown || financialSummary.totalIncome, currency)}
              </span>
            </div>
          </div>

          <div className="space-y-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/10 max-h-32 overflow-y-auto">
            {!incomeCategoryBreakdown || incomeCategoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                Add an income entry to see category share.
              </p>
            ) : (
              incomeCategoryBreakdown.slice(0, 4).map((cat) => (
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

      {/* Income Table */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200/70 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Income Ledger</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Individual revenue transactions</p>
          </div>
          <div className="w-full sm:w-64">
            <Input
              icon={Search}
              placeholder="Filter income records..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {incomeList.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title="No income records found"
            description="Record incoming payments or client contracts to populate this table."
            actionText="Add Income Entry"
            onAction={() => setIsAddModalOpen(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-slate-900/40 text-slate-400 uppercase tracking-wider font-semibold text-[10px]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Payment Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {incomeList.map((item) => (
                  <tr key={item.id} className="hover:bg-white/[0.03] transition-colors group">
                    <td className="py-3 px-4 text-slate-400 font-mono whitespace-nowrap">
                      {formatDate(item.date)}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-200 group-hover:text-white max-w-xs min-w-0 truncate">
                      {item.description}
                    </td>
                    <td className="py-3 px-4 text-slate-300">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px]">
                        {item.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-400">{item.paymentMethod}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                      +{formatCurrency(item.amount, currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5 opacity-80 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => setEditingItem(item)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-400 hover:bg-indigo-500/10 transition-colors"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingId(item.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Add / Edit Income Modal */}
      <AddIncomeModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
      />

      {editingItem && (
        <AddIncomeModal
          isOpen={!!editingItem}
          onClose={() => setEditingItem(null)}
          editItem={editingItem}
        />
      )}

      {/* Import CSV Modal */}
      <ImportCSVModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />

      {/* Delete Confirmation */}
      <ConfirmModal
        isOpen={!!deletingId}
        onClose={() => setDeletingId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Income Entry"
        message="Are you sure you want to remove this income entry? Your recorded cash flow and earnings metrics will update accordingly."
        confirmText="Delete Entry"
      />
    </div>
  );
};
