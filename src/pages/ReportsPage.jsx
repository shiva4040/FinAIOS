import React, { useState, useEffect, useMemo } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { reportsApi } from '../api/reports';
import { GlassCard } from '../components/common/GlassCard';
import { StatCard } from '../components/common/StatCard';
import { Button } from '../components/common/Button';
import { Select } from '../components/common/Input';
import { AIInsightCard } from '../components/common/AIInsightCard';
import { formatCurrency, formatCompactAxis } from '../utils/formatters';
import {
  BarChart3,
  Download,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

function getDateRangeBounds(rangeKey, yearStr) {
  const year = parseInt(yearStr, 10) || new Date().getFullYear();
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  switch (rangeKey) {
    case 'this-month':
      return {
        start_date: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-01`,
        end_date: fmt(today),
      };
    case 'q1':
      return { start_date: `${year}-01-01`, end_date: `${year}-03-31` };
    case 'q2':
      return { start_date: `${year}-04-01`, end_date: `${year}-06-30` };
    case 'q3':
      return { start_date: `${year}-07-01`, end_date: `${year}-09-30` };
    case 'q4':
      return { start_date: `${year}-10-01`, end_date: `${year}-12-31` };
    case 'fiscal-year':
      return { start_date: `${year}-01-01`, end_date: `${year}-12-31` };
    case 'all-time':
    default:
      return {};
  }
}

export const ReportsPage = () => {
  const {
    transactions = [],
    financialSummary,
    invoiceSummary,
    monthlyCashFlowData,
    expenseCategoryBreakdown,
    categories = [],
    currency,
  } = useFinance();
  const { isDark, t } = useTheme();
  const { showToast } = useToast();
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(148,163,184,0.28)';
  const axisStroke = isDark ? '#94a3b8' : '#64748b';
  const currencySym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';

  const currentYear = String(new Date().getFullYear());
  const [dateRange, setDateRange] = useState('all-time');
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [reportData, setReportData] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  const queryParams = useMemo(() => {
    const bounds = getDateRangeBounds(dateRange, selectedYear);
    const params = { currency, ...bounds };
    if (selectedCategory !== 'ALL') {
      params.category_id = selectedCategory;
    }
    return params;
  }, [dateRange, selectedYear, selectedCategory, currency]);

  useEffect(() => {
    let active = true;
    const loadReport = async () => {
      try {
        const res = await reportsApi.getReport('transactions', queryParams);
        if (active) setReportData(res);
      } catch (e) {
        console.warn('Unable to load report summary:', e);
      }
    };
    loadReport();
    return () => {
      active = false;
    };
  }, [queryParams]);

  const periodIncome =
    reportData?.summary?.metrics?.total_income !== undefined
      ? Number(reportData.summary.metrics.total_income)
      : financialSummary.totalIncome;
  const periodExpenses =
    reportData?.summary?.metrics?.total_expenses !== undefined
      ? Number(reportData.summary.metrics.total_expenses)
      : financialSummary.totalExpenses;
  const periodNet = periodIncome - periodExpenses;

  const invoiceAnalyticsData = [
    { name: 'Paid Invoices', value: invoiceSummary.paid, color: '#10B981' },
    { name: 'Pending Balance', value: invoiceSummary.pending, color: '#F59E0B' },
    { name: 'Overdue Balance', value: invoiceSummary.overdue, color: '#F43F5E' },
  ];
  const hasInvoiceSlices = invoiceAnalyticsData.some((item) => item.value > 0);
  const invoicePieData = hasInvoiceSlices
    ? invoiceAnalyticsData
    : [{ name: 'No Invoices Yet', value: 1, color: isDark ? 'rgba(148,163,184,0.22)' : '#e2e8f0' }];

  const reportExpenseBreakdown = useMemo(() => {
    const bounds = getDateRangeBounds(dateRange, selectedYear);
    const matching = transactions.filter((t) => {
      if (t.rawType !== 'expense') return false;
      if (selectedCategory !== 'ALL' && t.categoryId !== selectedCategory) return false;
      if (bounds.start_date && t.date && t.date < bounds.start_date) return false;
      if (bounds.end_date && t.date && t.date > bounds.end_date) return false;
      return true;
    });
    if (!matching.length) {
      return dateRange === 'all-time' && selectedCategory === 'ALL' ? expenseCategoryBreakdown : [];
    }
    const grouped = new Map();
    let total = 0;
    for (const t of matching) {
      const key = t.category || 'Uncategorized';
      const cur = grouped.get(key) || { name: key, value: 0, color: t.categoryColor || '#6366F1' };
      cur.value += Number(t.amount || 0);
      total += Number(t.amount || 0);
      grouped.set(key, cur);
    }
    return Array.from(grouped.values())
      .sort((a, b) => b.value - a.value)
      .map((item) => ({
        ...item,
        percentage: total > 0 ? Math.round((item.value / total) * 1000) / 10 : 0,
      }));
  }, [transactions, dateRange, selectedYear, selectedCategory, expenseCategoryBreakdown]);

  const hasReportExpenseSlices = reportExpenseBreakdown.some((item) => item.value > 0);
  const reportExpensePieData = hasReportExpenseSlices
    ? reportExpenseBreakdown
    : [{ name: 'No Expenses Yet', value: 1, color: isDark ? 'rgba(148,163,184,0.22)' : '#e2e8f0' }];

  const handleExportCSV = async () => {
    setIsExporting(true);
    try {
      const saved = await reportsApi.downloadCsv('transactions', queryParams);
      showToast({
        title: 'CSV Saved to Downloads',
        message: `Report saved as ${saved?.filename || 'CSV'} in ${saved?.path || 'Downloads'}.`,
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Export Failed',
        message: err?.message || 'Unable to export CSV report.',
        type: 'error',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPDF = async () => {
    setIsExporting(true);
    try {
      const saved = await reportsApi.downloadPdf('transactions', queryParams);
      showToast({
        title: 'PDF Saved to Downloads',
        message: `Audit PDF saved as ${saved?.filename || 'PDF'} in ${saved?.path || 'Downloads'}.`,
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'PDF Export Failed',
        message: err?.message || 'Unable to generate PDF report.',
        type: 'error',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const yearNum = parseInt(currentYear, 10);
  const yearOptions = [
    { value: String(yearNum), label: `FY ${yearNum}` },
    { value: String(yearNum - 1), label: `FY ${yearNum - 1}` },
  ];

  const reportInsight =
    periodIncome === 0 && periodExpenses === 0
      ? 'No financial transactions match the selected reporting timeframe yet.'
      : `For the selected scope, recognized income is ${formatCurrency(periodIncome, currency)} against ${formatCurrency(periodExpenses, currency)} in expenses, yielding a net flow of ${formatCurrency(periodNet, currency)}.`;

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-sans">
            {t('reportsTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t('reportsSubtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="secondary"
            size="md"
            icon={Download}
            onClick={handleExportCSV}
            disabled={isExporting}
          >
            Export CSV
          </Button>
          <Button
            variant="primary"
            size="md"
            icon={FileSpreadsheet}
            onClick={handleExportPDF}
            disabled={isExporting}
          >
            Export Audit PDF
          </Button>
        </div>
      </div>

      <AIInsightCard
        insight={reportInsight}
        query="Generate a full financial summary and expense breakdown for my current records."
        actionText="Ask FinAIOS"
      />

      <GlassCard className="p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <Select
              label="Reporting Timeframe"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              options={[
                { value: 'all-time', label: 'All Time' },
                { value: 'this-month', label: 'This Month' },
                { value: 'fiscal-year', label: 'Full Selected Year' },
                { value: 'q1', label: 'Q1 (Jan - Mar)' },
                { value: 'q2', label: 'Q2 (Apr - Jun)' },
                { value: 'q3', label: 'Q3 (Jul - Sep)' },
                { value: 'q4', label: 'Q4 (Oct - Dec)' },
              ]}
            />
          </div>

          <div>
            <Select
              label="Fiscal Year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              options={yearOptions}
            />
          </div>

          <div>
            <Select
              label="Category Scope"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              options={[
                { value: 'ALL', label: 'All Categories' },
                ...categories.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` })),
              ]}
            />
          </div>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <StatCard
          title="Period Gross Income"
          value={formatCurrency(periodIncome, currency)}
          subtitle="recognized inflows"
          icon={TrendingUp}
          accentColor="emerald"
        />
        <StatCard
          title="Period Gross Expenses"
          value={formatCurrency(periodExpenses, currency)}
          subtitle="operating disbursements"
          icon={TrendingDown}
          accentColor="rose"
        />
        <StatCard
          title="Net Cash Generated"
          value={formatCurrency(periodNet, currency)}
          changeType={periodNet >= 0 ? 'positive' : 'negative'}
          subtitle="net treasury accretion"
          icon={BarChart3}
          accentColor="indigo"
        />
      </div>

      <GlassCard>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Monthly Inflow vs Outflow Comparison
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Historical monthly velocity and net liquidity accumulation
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
            <BarChart data={monthlyCashFlowData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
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
                        {payload.map((entry, index) => (
                          <div key={index} className="flex justify-between gap-4 py-0.5">
                            <span className="text-slate-600 dark:text-slate-400 capitalize">{entry.name}:</span>
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                              {formatCurrency(entry.value, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Bar dataKey="income" name="Income" fill="#10B981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill="#F43F5E" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t('expenditureDistribution')}</h3>
              <p className="text-xs text-slate-400 mt-0.5">Where company capital is deployed</p>
            </div>
            <span className="text-xs font-mono text-slate-300 font-semibold">Live Ledger</span>
          </div>

          <div className="h-56 w-full relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={reportExpensePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={66}
                  paddingAngle={hasReportExpenseSlices ? 3 : 0}
                  dataKey="value"
                  labelLine={hasReportExpenseSlices}
                  label={
                    hasReportExpenseSlices
                      ? ({ name, percent }) => `${name} (${Math.round((percent || 0) * 100)}%)`
                      : false
                  }
                >
                  {reportExpensePieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                {hasReportExpenseSlices && (
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="glass-panel p-2.5 rounded-xl border border-slate-200 dark:border-white/10 shadow-xl text-xs">
                            <p className="font-medium text-slate-900 dark:text-slate-200">{payload[0].name}</p>
                            <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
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
                {formatCurrency(reportExpenseBreakdown.reduce((s, c) => s + (Number(c.value) || 0), 0), currency)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-xs max-h-36 overflow-y-auto">
            {reportExpenseBreakdown.length === 0 ? (
              <p className="col-span-2 text-center text-slate-500 py-2">No expense categories recorded yet.</p>
            ) : (
              reportExpenseBreakdown.map((c) => (
                <div key={c.name} className="flex items-center justify-between p-1.5 rounded-lg glass-subtle">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                    <span className="truncate text-slate-700 dark:text-slate-300">{c.name}</span>
                  </div>
                  <span className="font-mono text-slate-500 dark:text-slate-400 ml-1">{c.percentage}%</span>
                </div>
              ))
            )}
          </div>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t('arHealth')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Paid vs Pending vs Overdue ratios</p>
            </div>
            <span className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold font-mono">
              Total: {formatCurrency(invoiceSummary.totalInvoiced, currency)}
            </span>
          </div>

          <div className="h-56 w-full relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={invoicePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={66}
                  paddingAngle={hasInvoiceSlices ? 3 : 0}
                  dataKey="value"
                  labelLine={hasInvoiceSlices}
                  label={
                    hasInvoiceSlices
                      ? ({ name, percent }) => `${name} (${Math.round((percent || 0) * 100)}%)`
                      : false
                  }
                >
                  {invoicePieData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                {hasInvoiceSlices && (
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="glass-panel p-2.5 rounded-xl border border-slate-200 dark:border-white/10 shadow-xl text-xs">
                            <p className="font-medium text-slate-900 dark:text-slate-200">{payload[0].name}</p>
                            <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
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
                {formatCurrency((invoiceSummary.paid || 0) + (invoiceSummary.pending || 0) + (invoiceSummary.overdue || 0), currency)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-xs">
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-center">
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-bold block">Paid</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100 text-xs">
                {formatCurrency(invoiceSummary.paid, currency)}
              </span>
            </div>
            <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-center">
              <span className="text-[10px] text-amber-600 dark:text-amber-400 uppercase font-bold block">Pending</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100 text-xs">
                {formatCurrency(invoiceSummary.pending, currency)}
              </span>
            </div>
            <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-center">
              <span className="text-[10px] text-rose-600 dark:text-rose-400 uppercase font-bold block">Overdue</span>
              <span className="font-mono font-bold text-rose-600 dark:text-rose-300 text-xs">
                {formatCurrency(invoiceSummary.overdue, currency)}
              </span>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
};
