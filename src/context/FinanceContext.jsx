import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
} from 'react';
import { notificationsApi } from '../api/notifications';
import { financeApi } from '../api/finance';
import { settingsApi } from '../api/settings';
import { systemApi } from '../api/system';
import { useAuth } from './AuthContext';
import { enqueueOfflineAction, flushOfflineQueue } from '../utils/offlineQueue';

const FinanceContext = createContext();

function getSnapshotKey(userId) {
  return userId ? `finaios_data_cache_${userId}` : null;
}

function readFinanceSnapshot(userId) {
  try {
    const key = getSnapshotKey(userId);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeFinanceSnapshot(userId, snapshot) {
  try {
    const key = getSnapshotKey(userId);
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

const PAYMENT_METHOD_LABELS = {
  bank_transfer: 'Bank Transfer',
  card: 'Card',
  corporate_card: 'Corporate Card',
  upi: 'UPI',
  cash: 'Cash',
  stripe: 'Stripe',
  wire_transfer: 'Wire Transfer',
  cheque: 'Cheque',
  other: 'Other',
};

const PAYMENT_METHOD_TO_API = {
  'Bank Transfer': 'bank_transfer',
  Card: 'card',
  'Corporate Card': 'corporate_card',
  UPI: 'upi',
  Cash: 'cash',
  'Cash / Petty Cash': 'cash',
  Stripe: 'stripe',
  'Stripe Corporate': 'stripe',
  'Wire Transfer': 'wire_transfer',
  Cheque: 'cheque',
  Other: 'other',
};

function formatPaymentMethod(raw) {
  if (!raw) return 'Bank Transfer';
  const key = raw.toLowerCase();
  return PAYMENT_METHOD_LABELS[key] || raw;
}

function toApiPaymentMethod(label) {
  if (!label) return 'bank_transfer';
  return PAYMENT_METHOD_TO_API[label] || label.toLowerCase().replace(/\s+/g, '_');
}

function extractEntityFromNotes(notes) {
  if (!notes) return '';
  const match = notes.match(/^Counterparty:\s*(.+)$/im);
  return match ? match[1].trim() : '';
}

function buildNotesWithEntity(notes, entityName) {
  const cleanedNotes = (notes || '').replace(/^Counterparty:.*\n?/gim, '').trim();
  const entity = (entityName || '').trim();
  if (!entity) return cleanedNotes || undefined;
  return cleanedNotes ? `Counterparty: ${entity}\n${cleanedNotes}` : `Counterparty: ${entity}`;
}

function normalizeTransaction(tx) {
  return {
    id: tx.id,
    type: tx.type === 'income' ? 'Income' : 'Expense',
    rawType: tx.type,
    amount: Number(tx.amount || 0),
    currency: tx.currency || 'INR',
    description: tx.description || '',
    date: tx.transaction_date,
    categoryId: tx.category_id || tx.category?.id || '',
    category: tx.category?.name || 'Uncategorized',
    categoryColor: tx.category?.color || '#6366f1',
    paymentMethod: formatPaymentMethod(tx.payment_method),
    rawPaymentMethod: tx.payment_method || 'bank_transfer',
    reference: tx.reference || '',
    notes: tx.notes || '',
    entityName: extractEntityFromNotes(tx.notes),
    source: tx.source || 'manual',
    status: 'Completed',
    createdAt: tx.created_at,
  };
}

function normalizeInvoice(inv) {
  return {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    customerId: inv.customer_id,
    customerName: inv.customer?.name || 'Customer',
    customerEmail: inv.customer?.email || '',
    customerCompany: inv.customer?.company || '',
    customerAddress: inv.customer?.address || '',
    issueDate: inv.issue_date,
    dueDate: inv.due_date,
    currency: inv.currency || 'INR',
    subtotal: Number(inv.subtotal || 0),
    taxTotal: Number(inv.tax_total || 0),
    discount: Number(inv.discount_total || 0),
    total: Number(inv.total || 0),
    amountPaid: Number(inv.amount_paid || 0),
    balanceDue: Number(inv.balance_due || 0),
    status: inv.status || 'Draft',
    notes: inv.notes || '',
    items: (inv.items || []).map((item) => ({
      id: item.id,
      description: item.description,
      quantity: Number(item.quantity || 0),
      unitPrice: Number(item.unit_price || 0),
      taxRate: Number(item.tax_rate || 0),
      taxAmount: Number(item.tax_amount || 0),
      discountAmount: Number(item.discount_amount || 0),
      total: Number(item.total || 0),
    })),
    payments: (inv.payments || []).map((p) => ({
      id: p.id,
      date: p.payment_date,
      amount: Number(p.amount || 0),
      method: formatPaymentMethod(p.payment_method),
      reference: p.reference || '',
      notes: p.notes || '',
      isReversed: Boolean(p.is_reversed),
    })),
  };
}

function parseMetaNotes(notes) {
  if (!notes) return { meta: {}, cleanNotes: '' };
  const lines = notes.split('\n');
  const meta = {};
  const remaining = [];
  for (const line of lines) {
    const m = line.match(/^\[(Contact|Tags|Category|Terms):\s*(.+)\]$/i);
    if (m) {
      meta[m[1].toLowerCase()] = m[2].trim();
    } else {
      remaining.push(line);
    }
  }
  return { meta, cleanNotes: remaining.join('\n').trim() };
}

function encodeMetaNotes(metaObj, baseNotes) {
  const lines = [];
  if (metaObj.contact) lines.push(`[Contact: ${metaObj.contact}]`);
  if (metaObj.tags) lines.push(`[Tags: ${metaObj.tags}]`);
  if (metaObj.category) lines.push(`[Category: ${metaObj.category}]`);
  if (metaObj.terms) lines.push(`[Terms: ${metaObj.terms}]`);
  if (baseNotes && baseNotes.trim()) lines.push(baseNotes.trim());
  return lines.length ? lines.join('\n') : undefined;
}

export const FinanceProvider = ({ children }) => {
  const { isAuthenticated, user } = useAuth();

  const [rawTransactions, setRawTransactions] = useState([]);
  const [rawInvoices, setRawInvoices] = useState([]);
  const [rawCustomers, setRawCustomers] = useState([]);
  const [rawVendors, setRawVendors] = useState([]);
  const [categories, setCategories] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [incomeSummary, setIncomeSummary] = useState(null);
  const [expenseSummary, setExpenseSummary] = useState(null);
  const [currency, setCurrencyState] = useState('INR');
  const [userSettings, setUserSettings] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const transactions = useMemo(
    () => rawTransactions.map(normalizeTransaction),
    [rawTransactions]
  );

  const invoices = useMemo(
    () => rawInvoices.map(normalizeInvoice),
    [rawInvoices]
  );

  const customers = useMemo(() => {
    return rawCustomers.map((c) => {
      const { meta, cleanNotes } = parseMetaNotes(c.notes);
      const custInvoices = invoices.filter(
        (inv) => inv.customerId === c.id && inv.status !== 'Cancelled'
      );
      const totalInvoiced = custInvoices.reduce((s, inv) => s + inv.total, 0);
      const totalPaid = custInvoices.reduce((s, inv) => s + inv.amountPaid, 0);
      const outstanding = custInvoices.reduce((s, inv) => s + inv.balanceDue, 0);

      return {
        id: c.id,
        name: c.name,
        email: c.email || '',
        phone: c.phone || '',
        company: c.company || '',
        address: c.address || '',
        taxNumber: c.tax_number || '',
        notes: cleanNotes,
        contactPerson: meta.contact || '',
        tags: meta.tags
          ? meta.tags.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
        status: c.is_archived ? 'Archived' : 'Active',
        joinedDate: c.created_at ? c.created_at.split('T')[0] : '',
        totalInvoiced,
        totalPaid,
        outstanding,
      };
    });
  }, [rawCustomers, invoices]);

  const vendors = useMemo(() => {
    return rawVendors.map((v) => {
      const { meta, cleanNotes } = parseMetaNotes(v.notes);
      const vName = (v.name || '').toLowerCase();
      const vCompany = (v.company || '').toLowerCase();
      const matchingExpenses = transactions.filter((tx) => {
        if (tx.type !== 'Expense') return false;
        const haystack = `${tx.description} ${tx.notes} ${tx.entityName}`.toLowerCase();
        return (
          (vName && haystack.includes(vName)) ||
          (vCompany && haystack.includes(vCompany))
        );
      });
      const totalSpending = matchingExpenses.reduce((s, tx) => s + tx.amount, 0);
      const sortedDates = matchingExpenses
        .map((tx) => tx.date)
        .filter(Boolean)
        .sort()
        .reverse();

      return {
        id: v.id,
        name: v.name,
        email: v.email || '',
        phone: v.phone || '',
        company: v.company || '',
        address: v.address || '',
        taxNumber: v.tax_number || '',
        notes: cleanNotes,
        contactPerson: meta.contact || '',
        category: meta.category || 'General',
        paymentTerms: meta.terms || 'Net 30',
        status: v.is_archived ? 'Archived' : 'Active',
        totalSpending,
        lastTransactionDate: sortedDates[0] || '',
      };
    });
  }, [rawVendors, transactions]);

  const fetchTransactions = useCallback(async (params = {}) => {
    if (!isAuthenticated) return [];
    const res = await financeApi.getTransactions({ page: 1, page_size: 100, ...params });
    const items = res?.items || [];
    setRawTransactions(items);
    return items;
  }, [isAuthenticated]);

  const fetchCategories = useCallback(async () => {
    if (!isAuthenticated) return [];
    const cats = await financeApi.getCategories();
    const list = Array.isArray(cats) ? cats : [];
    setCategories(list);
    return list;
  }, [isAuthenticated]);

  const fetchCustomers = useCallback(async () => {
    if (!isAuthenticated) return [];
    const list = await financeApi.getCustomers({ page: 1, page_size: 100 });
    const arr = Array.isArray(list) ? list : list?.items || [];
    setRawCustomers(arr);
    return arr;
  }, [isAuthenticated]);

  const fetchVendors = useCallback(async () => {
    if (!isAuthenticated) return [];
    const list = await financeApi.getVendors({ page: 1, page_size: 100 });
    const arr = Array.isArray(list) ? list : list?.items || [];
    setRawVendors(arr);
    return arr;
  }, [isAuthenticated]);

  const fetchInvoices = useCallback(async () => {
    if (!isAuthenticated) return [];
    const res = await financeApi.getInvoices({ page: 1, page_size: 100 });
    const items = res?.items || [];
    setRawInvoices(items);
    return items;
  }, [isAuthenticated]);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await notificationsApi.getNotifications(1, 50);
      if (res && res.items) {
        setNotifications(res.items);
        setUnreadCount(res.unread_count || 0);
      }
    } catch (e) {
      console.warn('Unable to load notifications:', e);
    }
  }, [isAuthenticated]);

  const fetchFinancialSummary = useCallback(
    async (activeCurrency = currency) => {
      if (!isAuthenticated) return null;
      const [dash, incSum, expSum] = await Promise.all([
        financeApi.getDashboardSummary('this_month', activeCurrency),
        financeApi.getIncomeSummary(activeCurrency),
        financeApi.getExpenseSummary(activeCurrency),
      ]);
      setDashboardSummary(dash);
      setIncomeSummary(incSum);
      setExpenseSummary(expSum);
      return dash;
    },
    [isAuthenticated, currency]
  );

  const fetchAllData = useCallback(async () => {
    if (!isAuthenticated) {
      setRawTransactions([]);
      setRawInvoices([]);
      setRawCustomers([]);
      setRawVendors([]);
      setCategories([]);
      setNotifications([]);
      setUnreadCount(0);
      setDashboardSummary(null);
      setIncomeSummary(null);
      setExpenseSummary(null);
      setUserSettings(null);
      return;
    }

    const cached = readFinanceSnapshot(user?.id);
    if (cached) {
      if (Array.isArray(cached.rawTransactions)) setRawTransactions(cached.rawTransactions);
      if (Array.isArray(cached.rawInvoices)) setRawInvoices(cached.rawInvoices);
      if (Array.isArray(cached.rawCustomers)) setRawCustomers(cached.rawCustomers);
      if (Array.isArray(cached.rawVendors)) setRawVendors(cached.rawVendors);
      if (Array.isArray(cached.categories)) setCategories(cached.categories);
      if (Array.isArray(cached.notifications)) setNotifications(cached.notifications);
      if (typeof cached.unreadCount === 'number') setUnreadCount(cached.unreadCount);
      if (cached.dashboardSummary) setDashboardSummary(cached.dashboardSummary);
      if (cached.incomeSummary) setIncomeSummary(cached.incomeSummary);
      if (cached.expenseSummary) setExpenseSummary(cached.expenseSummary);
      if (cached.userSettings) setUserSettings(cached.userSettings);
      if (cached.currency) setCurrencyState(cached.currency);
    }

    if (!cached) {
      setIsLoading(true);
    }
    try {
      let activeCurr = cached?.currency || 'INR';
      let freshSettings = cached?.userSettings || null;
      try {
        const settingsRes = await settingsApi.getSettings();
        if (settingsRes) {
          freshSettings = settingsRes;
          setUserSettings(settingsRes);
          if (settingsRes.currency) {
            activeCurr = settingsRes.currency;
            setCurrencyState(settingsRes.currency);
          }
          if (settingsRes.language && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('finai:lang', { detail: settingsRes.language }));
          }
        }
      } catch (e) {
        console.warn('Unable to load settings:', e);
      }

      const [catRes, txRes, custRes, vendRes, invRes, notifRes, sumRes] =
        await Promise.allSettled([
          fetchCategories(),
          fetchTransactions(),
          fetchCustomers(),
          fetchVendors(),
          fetchInvoices(),
          fetchNotifications(),
          fetchFinancialSummary(activeCurr),
        ]);

      if (user?.id) {
        writeFinanceSnapshot(user.id, {
          currency: activeCurr,
          userSettings: freshSettings,
          categories: catRes.status === 'fulfilled' ? catRes.value : cached?.categories || [],
          rawTransactions: txRes.status === 'fulfilled' ? txRes.value : cached?.rawTransactions || [],
          rawCustomers: custRes.status === 'fulfilled' ? custRes.value : cached?.rawCustomers || [],
          rawVendors: vendRes.status === 'fulfilled' ? vendRes.value : cached?.rawVendors || [],
          rawInvoices: invRes.status === 'fulfilled' ? invRes.value : cached?.rawInvoices || [],
          notifications:
            notifRes.status === 'fulfilled' && Array.isArray(notifRes.value?.items)
              ? notifRes.value.items
              : cached?.notifications || [],
          unreadCount:
            notifRes.status === 'fulfilled' && typeof notifRes.value?.unread_count === 'number'
              ? notifRes.value.unread_count
              : cached?.unreadCount || 0,
          dashboardSummary: sumRes.status === 'fulfilled' && sumRes.value ? sumRes.value : cached?.dashboardSummary || null,
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    isAuthenticated,
    user?.id,
    fetchCategories,
    fetchTransactions,
    fetchCustomers,
    fetchVendors,
    fetchInvoices,
    fetchNotifications,
    fetchFinancialSummary,
  ]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Auto-sync any offline-queued Transactions & Udhaar entries when internet reconnects
  const syncOfflineQueueNow = useCallback(async () => {
    if (!isAuthenticated) return;
    const { udhaarApi } = await import('../api/udhaar');
    const res = await flushOfflineQueue({
      transaction: (p) => financeApi.createTransaction(p),
      udhaar: (p) => udhaarApi.createUdhaar(p),
      udhaar_payment: ({ id, payload }) => udhaarApi.recordPayment(id, payload),
    });
    if (res.synced > 0) {
      fetchAllData();
    }
  }, [isAuthenticated, fetchAllData]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    syncOfflineQueueNow();
    window.addEventListener('online', syncOfflineQueueNow);
    return () => window.removeEventListener('online', syncOfflineQueueNow);
  }, [isAuthenticated, syncOfflineQueueNow]);

  // Automated 29-day Gmail statement & vault backup check
  useEffect(() => {
    if (!isAuthenticated || !user?.id || !user?.email) return;
    const key = `finaios_last_gmail_backup_${user.id}`;
    try {
      const last = localStorage.getItem(key);
      const now = Date.now();
      const twentyNineDaysMs = 29 * 24 * 60 * 60 * 1000;
      if (!last) {
        localStorage.setItem(key, new Date(now).toISOString());
        return;
      }
      const elapsed = now - new Date(last).getTime();
      if (Number.isFinite(elapsed) && elapsed >= twentyNineDaysMs) {
        systemApi
          .emailStatementBackup(user.email)
          .then(() => {
            localStorage.setItem(key, new Date().toISOString());
          })
          .catch(() => {});
      }
    } catch {
      // ignore storage errors
    }
  }, [isAuthenticated, user?.id, user?.email]);

  const setCurrency = useCallback(
    async (nextCurrency) => {
      setCurrencyState(nextCurrency);
      if (isAuthenticated) {
        try {
          const updated = await settingsApi.updateSettings({ currency: nextCurrency });
          setUserSettings(updated);
        } catch (e) {
          console.error('Failed to persist currency preference:', e);
        }
        await fetchFinancialSummary(nextCurrency);
      }
    },
    [isAuthenticated, fetchFinancialSummary]
  );

  // Derived financial metrics from real backend summaries + live ledger
  const financialSummary = useMemo(() => {
    const completedIncome = transactions
      .filter((t) => t.type === 'Income')
      .reduce((sum, t) => sum + t.amount, 0);
    const completedExpenses = transactions
      .filter((t) => t.type === 'Expense')
      .reduce((sum, t) => sum + t.amount, 0);

    const totalIncome =
      incomeSummary?.total !== undefined ? Number(incomeSummary.total) : completedIncome;
    const totalExpenses =
      expenseSummary?.total !== undefined ? Number(expenseSummary.total) : completedExpenses;
    const netCashFlow = totalIncome - totalExpenses;
    const totalBalance =
      dashboardSummary?.total_balance !== undefined
        ? Number(dashboardSummary.total_balance)
        : netCashFlow;

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const fallbackMonthIncome = transactions
      .filter((t) => t.type === 'Income' && t.date?.startsWith(currentMonthPrefix))
      .reduce((sum, t) => sum + t.amount, 0);
    const fallbackMonthExpenses = transactions
      .filter((t) => t.type === 'Expense' && t.date?.startsWith(currentMonthPrefix))
      .reduce((sum, t) => sum + t.amount, 0);

    const thisMonthIncome =
      incomeSummary?.this_month !== undefined
        ? Number(incomeSummary.this_month)
        : fallbackMonthIncome;
    const thisMonthExpenses =
      expenseSummary?.this_month !== undefined
        ? Number(expenseSummary.this_month)
        : fallbackMonthExpenses;

    const avgMonthlyIncome =
      incomeSummary?.average_monthly !== undefined
        ? Number(incomeSummary.average_monthly)
        : 0;
    const avgMonthlyExpense =
      expenseSummary?.average_monthly !== undefined
        ? Number(expenseSummary.average_monthly)
        : 0;

    const expensesList = transactions.filter((t) => t.type === 'Expense');
    const largestExpenseTx = expensesList.reduce(
      (max, t) => (t.amount > (max?.amount || 0) ? t : max),
      null
    );

    return {
      totalBalance,
      totalIncome,
      totalExpenses,
      netCashFlow,
      thisMonthIncome,
      thisMonthExpenses,
      avgMonthlyIncome,
      avgMonthlyExpense,
      largestExpense: largestExpenseTx?.amount || 0,
      largestExpenseDescription: largestExpenseTx?.description || '',
      incomeMomPct:
        incomeSummary?.month_over_month_change_pct !== undefined
          ? Number(incomeSummary.month_over_month_change_pct)
          : 0,
      expenseMomPct:
        expenseSummary?.month_over_month_change_pct !== undefined
          ? Number(expenseSummary.month_over_month_change_pct)
          : 0,
    };
  }, [transactions, dashboardSummary, incomeSummary, expenseSummary]);

  const invoiceSummary = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const active = invoices.filter((i) => (i.status || '').toLowerCase() !== 'cancelled');
    const totalInvoiced = active.reduce((sum, i) => sum + (Number(i.total) || 0), 0);
    const paid = active.reduce((sum, i) => sum + (Number(i.amountPaid) || 0), 0);

    let overdue = 0;
    let overdueCount = 0;
    let pending = 0;
    let pendingCount = 0;
    let paidCount = 0;

    for (const inv of active) {
      const st = (inv.status || '').toLowerCase();
      const totalAmt = Number(inv.total) || 0;
      const paidAmt = Number(inv.amountPaid) || 0;
      const due = Math.max(0, Number.isFinite(Number(inv.balanceDue)) ? Number(inv.balanceDue) : totalAmt - paidAmt);

      if (st === 'paid' || (totalAmt > 0 && due <= 0.01)) {
        paidCount += 1;
      } else if (st === 'overdue' || (inv.dueDate && inv.dueDate < todayStr && due > 0.01)) {
        overdue += due;
        overdueCount += 1;
      } else {
        pending += due;
        pendingCount += 1;
      }
    }

    return {
      totalInvoiced,
      paid,
      pending,
      overdue,
      paidCount,
      pendingCount,
      overdueCount,
      totalCount: active.length,
    };
  }, [invoices]);

  const monthlyCashFlowData = useMemo(() => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const apiMonths = dashboardSummary?.monthly_cash_flow;
    if (Array.isArray(apiMonths) && apiMonths.length > 0) {
      const normalized = apiMonths.map((m, idx) => {
        const inc = Number(m.income || 0);
        const exp = Number(m.expense ?? m.expenses ?? 0);
        const label = m.month_name || (typeof m.month === 'string' ? m.month : months[idx] || String(m.month || idx + 1));
        return {
          month: label,
          income: inc,
          expenses: exp,
          netFlow: Number(m.net_cashflow ?? m.netFlow ?? inc - exp),
        };
      });
      const hasAnyValue = normalized.some((r) => r.income > 0 || r.expenses > 0);
      if (hasAnyValue || transactions.length === 0) {
        return normalized;
      }
    }
    const buckets = months.map((month) => ({ month, income: 0, expenses: 0, netFlow: 0 }));
    for (const t of transactions) {
      if (!t.date) continue;
      const mIdx = Number(String(t.date).slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        if (t.rawType === 'income') buckets[mIdx].income += t.amount;
        else buckets[mIdx].expenses += t.amount;
        buckets[mIdx].netFlow = buckets[mIdx].income - buckets[mIdx].expenses;
      }
    }
    return buckets;
  }, [dashboardSummary, transactions]);

  const computeClientBreakdown = (items, fallbackColor) => {
    if (!items.length) return [];
    const grouped = new Map();
    let grandTotal = 0;
    for (const t of items) {
      const name = t.category || 'Uncategorized';
      const prev = grouped.get(name) || { name, value: 0, color: t.categoryColor || fallbackColor, count: 0 };
      prev.value += Number(t.amount || 0);
      prev.count += 1;
      grouped.set(name, prev);
      grandTotal += Number(t.amount || 0);
    }
    return Array.from(grouped.values())
      .sort((a, b) => b.value - a.value)
      .map((entry) => ({
        ...entry,
        percentage: grandTotal > 0 ? Math.round((entry.value / grandTotal) * 1000) / 10 : 0,
      }));
  };

  const expenseCategoryBreakdown = useMemo(() => {
    if (dashboardSummary?.expense_breakdown?.length) {
      return dashboardSummary.expense_breakdown.map((b) => ({
        name: b.category_name,
        value: Number(b.amount || 0),
        color: b.category_color || '#6366F1',
        percentage: Number(b.percentage || 0),
        count: b.transaction_count,
      }));
    }
    return computeClientBreakdown(
      transactions.filter((t) => t.rawType === 'expense'),
      '#6366F1'
    );
  }, [dashboardSummary, transactions]);

  const incomeCategoryBreakdown = useMemo(() => {
    if (dashboardSummary?.income_breakdown?.length) {
      return dashboardSummary.income_breakdown.map((b) => ({
        name: b.category_name,
        value: Number(b.amount || 0),
        color: b.category_color || '#10B981',
        percentage: Number(b.percentage || 0),
        count: b.transaction_count,
      }));
    }
    return computeClientBreakdown(
      transactions.filter((t) => t.rawType === 'income'),
      '#10B981'
    );
  }, [dashboardSummary, transactions]);

  // Helper to resolve category_id from either id or name
  const resolveCategoryId = useCallback(
    (categoryIdOrName, txType) => {
      if (!categoryIdOrName) return null;
      const byId = categories.find((c) => c.id === categoryIdOrName);
      if (byId) return byId.id;
      const byName = categories.find(
        (c) =>
          c.name.toLowerCase() === String(categoryIdOrName).toLowerCase() &&
          c.type === txType
      );
      return byName ? byName.id : null;
    },
    [categories]
  );

  // Transaction CRUD
  const addTransaction = async (txData) => {
    const txType = (txData.type || 'expense').toLowerCase();
    const categoryId = resolveCategoryId(txData.categoryId || txData.category, txType);
    const payload = {
      type: txType,
      amount: Number(txData.amount),
      currency: txData.currency || currency,
      description: txData.description,
      transaction_date: txData.date || txData.transaction_date,
      payment_method: toApiPaymentMethod(txData.paymentMethod || txData.payment_method),
      category_id: categoryId,
      reference: txData.reference || undefined,
      notes: buildNotesWithEntity(txData.notes, txData.entityName),
    };

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const saveOfflineTx = () => {
      enqueueOfflineAction('transaction', payload);
      const rawLocalTx = {
        id: `offline-${Date.now()}`,
        ...payload,
        category_name: txData.category || 'General',
        status: 'pending_sync',
      };
      setRawTransactions((prev) => {
        const next = [rawLocalTx, ...prev];
        if (user?.id) {
          const existing = readFinanceSnapshot(user.id) || {};
          writeFinanceSnapshot(user.id, { ...existing, rawTransactions: next });
        }
        return next;
      });
      return normalizeTransaction(rawLocalTx);
    };

    if (isOffline) {
      return saveOfflineTx();
    }

    try {
      const created = await financeApi.createTransaction(payload);
      setRawTransactions((prev) => {
        const next = [created, ...prev];
        if (user?.id) {
          const existing = readFinanceSnapshot(user.id) || {};
          writeFinanceSnapshot(user.id, { ...existing, rawTransactions: next });
        }
        return next;
      });
      // Refresh summaries and notifications in the background so Confirm Expense closes immediately
      Promise.allSettled([
        fetchTransactions(),
        fetchFinancialSummary(),
        fetchNotifications(),
      ]);
      return normalizeTransaction(created);
    } catch (err) {
      if (!err?.status || err.status >= 500) {
        return saveOfflineTx();
      }
      throw err;
    }
  };

  const updateTransaction = async (id, updatedData) => {
    const txType = (updatedData.type || 'expense').toLowerCase();
    const categoryId = resolveCategoryId(
      updatedData.categoryId || updatedData.category,
      txType
    );
    const payload = {
      amount: updatedData.amount !== undefined ? Number(updatedData.amount) : undefined,
      description: updatedData.description,
      transaction_date: updatedData.date || updatedData.transaction_date,
      payment_method: updatedData.paymentMethod
        ? toApiPaymentMethod(updatedData.paymentMethod)
        : undefined,
      category_id: categoryId,
      reference: updatedData.reference,
      notes: buildNotesWithEntity(updatedData.notes, updatedData.entityName),
    };

    const updated = await financeApi.updateTransaction(id, payload);
    setRawTransactions((prev) => {
      const next = prev.map((t) => (t.id === id ? updated : t));
      if (user?.id) {
        const existing = readFinanceSnapshot(user.id) || {};
        writeFinanceSnapshot(user.id, { ...existing, rawTransactions: next });
      }
      return next;
    });
    Promise.allSettled([fetchTransactions(), fetchFinancialSummary()]);
    return normalizeTransaction(updated);
  };

  const deleteTransaction = async (id) => {
    const removeLocal = () => {
      setRawTransactions((prev) => {
        const next = prev.filter((t) => t.id !== id);
        if (user?.id) {
          const existing = readFinanceSnapshot(user.id) || {};
          writeFinanceSnapshot(user.id, { ...existing, rawTransactions: next });
        }
        return next;
      });
    };
    if (String(id).startsWith('offline-')) {
      removeLocal();
      return;
    }
    try {
      await financeApi.deleteTransaction(id);
    } catch (err) {
      if (err?.status === 404) {
        removeLocal();
        return;
      }
      throw err;
    }
    removeLocal();
    // Refresh summary & ledger in the background so Delete succeeds immediately without false "Delete Failed" errors
    Promise.allSettled([fetchTransactions(), fetchFinancialSummary()]);
  };

  // Category CRUD
  const addCategory = async (catData) => {
    const created = await financeApi.createCategory(catData);
    await fetchCategories();
    return created;
  };

  // Customer CRUD
  const addCustomer = async (customerData) => {
    const payload = {
      name: customerData.name,
      email: customerData.email?.trim() || undefined,
      phone: customerData.phone?.trim() || undefined,
      company: customerData.company?.trim() || undefined,
      address: customerData.address?.trim() || undefined,
      tax_number: customerData.taxNumber?.trim() || undefined,
      notes: encodeMetaNotes(
        {
          contact: customerData.contactPerson,
          tags: Array.isArray(customerData.tags)
            ? customerData.tags.join(', ')
            : customerData.tags,
        },
        customerData.notes
      ),
    };
    const created = await financeApi.createCustomer(payload);
    await fetchCustomers();
    return created;
  };

  const updateCustomer = async (id, updatedData) => {
    const payload = {
      name: updatedData.name,
      email: updatedData.email?.trim() || undefined,
      phone: updatedData.phone?.trim() || undefined,
      company: updatedData.company?.trim() || undefined,
      address: updatedData.address?.trim() || undefined,
      tax_number: updatedData.taxNumber?.trim() || undefined,
      notes: encodeMetaNotes(
        {
          contact: updatedData.contactPerson,
          tags: Array.isArray(updatedData.tags)
            ? updatedData.tags.join(', ')
            : updatedData.tags,
        },
        updatedData.notes
      ),
    };
    const updated = await financeApi.updateCustomer(id, payload);
    await fetchCustomers();
    return updated;
  };

  const deleteCustomer = async (id) => {
    await financeApi.deleteCustomer(id);
    await fetchCustomers();
  };

  // Vendor CRUD
  const addVendor = async (vendorData) => {
    const payload = {
      name: vendorData.name,
      email: vendorData.email?.trim() || undefined,
      phone: vendorData.phone?.trim() || undefined,
      company: vendorData.company?.trim() || undefined,
      address: vendorData.address?.trim() || undefined,
      tax_number: vendorData.taxNumber?.trim() || undefined,
      notes: encodeMetaNotes(
        {
          contact: vendorData.contactPerson,
          category: vendorData.category,
          terms: vendorData.paymentTerms,
        },
        vendorData.notes
      ),
    };
    const created = await financeApi.createVendor(payload);
    await fetchVendors();
    return created;
  };

  const updateVendor = async (id, updatedData) => {
    const payload = {
      name: updatedData.name,
      email: updatedData.email?.trim() || undefined,
      phone: updatedData.phone?.trim() || undefined,
      company: updatedData.company?.trim() || undefined,
      address: updatedData.address?.trim() || undefined,
      tax_number: updatedData.taxNumber?.trim() || undefined,
      notes: encodeMetaNotes(
        {
          contact: updatedData.contactPerson,
          category: updatedData.category,
          terms: updatedData.paymentTerms,
        },
        updatedData.notes
      ),
    };
    const updated = await financeApi.updateVendor(id, payload);
    await fetchVendors();
    return updated;
  };

  const deleteVendor = async (id) => {
    await financeApi.deleteVendor(id);
    await fetchVendors();
  };

  // Invoice CRUD
  const createInvoice = async (invoiceData) => {
    const payload = {
      customer_id: invoiceData.customerId || invoiceData.customer_id,
      invoice_number: invoiceData.invoiceNumber || invoiceData.invoice_number || undefined,
      issue_date: invoiceData.issueDate || invoiceData.issue_date,
      due_date: invoiceData.dueDate || invoiceData.due_date,
      currency: invoiceData.currency || currency,
      discount_total: Number(
        invoiceData.discountAmount ?? invoiceData.discount ?? invoiceData.discount_total ?? 0
      ),
      notes: invoiceData.notes || undefined,
      items: (invoiceData.items || []).map((item) => ({
        description: item.description,
        quantity: Number(item.quantity || 1),
        unit_price: Number(item.unitPrice ?? item.unit_price ?? 0),
        tax_rate: Number(item.taxRate ?? item.tax_rate ?? 0),
        discount_amount: Number(item.discountAmount ?? item.discount_amount ?? 0),
      })),
    };

    let created = await financeApi.createInvoice(payload);
    if (invoiceData.status && invoiceData.status !== 'Draft') {
      created = await financeApi.sendInvoice(created.id);
    }

    setRawInvoices((prev) => [created, ...prev]);
    Promise.allSettled([
      fetchInvoices(),
      fetchFinancialSummary(),
      fetchNotifications(),
    ]);
    return normalizeInvoice(created);
  };

  const sendInvoice = async (id) => {
    const updated = await financeApi.sendInvoice(id);
    setRawInvoices((prev) => prev.map((inv) => (inv.id === id ? updated : inv)));
    Promise.allSettled([fetchInvoices(), fetchFinancialSummary()]);
    return normalizeInvoice(updated);
  };

  const cancelInvoice = async (id) => {
    const updated = await financeApi.cancelInvoice(id);
    setRawInvoices((prev) => prev.map((inv) => (inv.id === id ? updated : inv)));
    Promise.allSettled([fetchInvoices(), fetchFinancialSummary()]);
    return normalizeInvoice(updated);
  };

  const deleteInvoice = async (id) => {
    await financeApi.deleteInvoice(id);
    setRawInvoices((prev) => prev.filter((inv) => inv.id !== id));
    Promise.allSettled([fetchInvoices(), fetchFinancialSummary()]);
  };

  const recordPayment = async (invoiceId, paymentData) => {
    const payload = {
      invoice_id: invoiceId,
      amount: Number(paymentData.amount),
      payment_date:
        paymentData.date ||
        paymentData.payment_date ||
        new Date().toISOString().split('T')[0],
      payment_method: toApiPaymentMethod(
        paymentData.method || paymentData.payment_method
      ),
      reference: paymentData.reference || undefined,
      notes: paymentData.notes || undefined,
    };

    const payment = await financeApi.recordPayment(payload);
    Promise.allSettled([
      fetchInvoices(),
      fetchTransactions(),
      fetchFinancialSummary(),
      fetchNotifications(),
    ]);
    return payment;
  };

  const markInvoiceStatus = async (invoiceId, status) => {
    const target = invoices.find((inv) => inv.id === invoiceId);
    if (!target) return;

    if (status === 'Paid' && target.balanceDue > 0) {
      await recordPayment(invoiceId, {
        amount: target.balanceDue,
        date: new Date().toISOString().split('T')[0],
        method: 'Bank Transfer',
        notes: `Full settlement for ${target.invoiceNumber}`,
      });
    } else if (status === 'Sent') {
      await sendInvoice(invoiceId);
    } else if (status === 'Cancelled') {
      await cancelInvoice(invoiceId);
    }
  };

  // Notifications Actions
  const markNotificationRead = async (id) => {
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, is_read: true, read: true } : n));
      setUnreadCount(next.filter((n) => !n.is_read && !n.read).length);
      return next;
    });
    try {
      await notificationsApi.markRead(id);
    } catch (e) {
      console.error('Failed to mark notification read on backend', e);
    }
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read: true })));
    setUnreadCount(0);
    try {
      await notificationsApi.markAllRead();
    } catch (e) {
      console.error('Failed to mark all notifications read on backend', e);
    }
  };

  const deleteNotification = async (id) => {
    setNotifications((prev) => {
      const next = prev.filter((n) => n.id !== id);
      setUnreadCount(next.filter((n) => !n.is_read && !n.read).length);
      return next;
    });
    try {
      await notificationsApi.deleteNotification(id);
    } catch (e) {
      console.error('Failed to delete notification on backend', e);
    }
  };

  const clearAllNotifications = async () => {
    setNotifications([]);
    setUnreadCount(0);
    try {
      await notificationsApi.clearAll();
    } catch (e) {
      console.error('Failed to clear all notifications on backend', e);
    }
  };

  return (
    <FinanceContext.Provider
      value={{
        transactions,
        invoices,
        customers,
        vendors,
        categories,
        notifications,
        unreadCount,
        currency,
        userSettings,
        setUserSettings,
        setCurrency,
        isLoading,
        financialSummary,
        invoiceSummary,
        monthlyCashFlowData,
        expenseCategoryBreakdown,
        incomeCategoryBreakdown,
        fetchTransactions,
        fetchCategories,
        fetchCustomers,
        fetchVendors,
        fetchInvoices,
        fetchFinancialSummary,
        fetchNotifications,
        refreshAll: fetchAllData,
        addTransaction,
        updateTransaction,
        deleteTransaction,
        addCategory,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        addVendor,
        updateVendor,
        deleteVendor,
        createInvoice,
        sendInvoice,
        cancelInvoice,
        deleteInvoice,
        recordPayment,
        markInvoiceStatus,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        clearAllNotifications,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
};

export const useFinance = () => {
  const context = useContext(FinanceContext);
  if (!context) {
    return {};
  }
  return context;
};
