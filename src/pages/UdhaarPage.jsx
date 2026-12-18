import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { udhaarApi } from '../api/udhaar';
import { useFinance } from '../context/FinanceContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { enqueueOfflineAction } from '../utils/offlineQueue';
import { formatBilingualLabel } from '../i18n/bilingualLabel';
import { formatCurrency } from '../utils/formatters';
import { Button } from '../components/common/Button';
import {
  BookOpenCheck,
  Plus,
  QrCode,
  Download,
  IndianRupee,
  MessageSquare,
  Trash2,
  X,
  Phone,
  Calendar,
  ArrowLeft,
  Mail,
  User,
  ChevronRight,
} from 'lucide-react';

const UDHAAR_CACHE_KEY = 'finaios_udhaar_cache';

export const UdhaarPage = () => {
  const { currency } = useFinance();
  const { language } = useTheme();
  const { showToast } = useToast();
  const bl = (label) => formatBilingualLabel(label, language);

  const cached = (() => {
    try {
      const raw = localStorage.getItem(UDHAAR_CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const [entries, setEntries] = useState(cached?.entries || []);
  const [summary, setSummary] = useState(
    cached?.summary || { total_udhaar: 0, total_paid: 0, total_remaining: 0, overdue_count: 0 }
  );
  const [paymentProfile, setPaymentProfile] = useState({ upi_id: '', payee_name: '' });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('due_desc'); // 'due_desc' | 'due_asc' | 'name_asc' | 'newest'
  const [selectedPersonKey, setSelectedPersonKey] = useState(null);

  // Create Udhaar Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    customer_name: '',
    customer_phone: '',
    customer_email: '',
    due_date: '',
    paid_amount: '',
    notes: '',
    items: [{ name: '', qty: 1, rate: '', tax_percent: 0 }],
  });

  // Payment Modal & Receipt QR Modal
  const [payTarget, setPayTarget] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [receiptTarget, setReceiptTarget] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [udhaarRes, profRes] = await Promise.all([
        udhaarApi.listUdhaar({ timeoutMs: 8000, retries: 1 }),
        udhaarApi.getPaymentProfile({ timeoutMs: 8000, retries: 1 }).catch(() => null),
      ]);
      const nextEntries = udhaarRes?.entries || [];
      const nextSummary = udhaarRes?.summary || { total_udhaar: 0, total_paid: 0, total_remaining: 0, overdue_count: 0 };
      setEntries(nextEntries);
      setSummary(nextSummary);
      try {
        localStorage.setItem(UDHAAR_CACHE_KEY, JSON.stringify({ entries: nextEntries, summary: nextSummary }));
      } catch {}
      if (profRes) setPaymentProfile(profRes);
    } catch {
      // ignore transient load errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const draftTotals = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const it of form.items) {
      const q = Number(it.qty) || 0;
      const r = Number(it.rate) || 0;
      const t = Number(it.tax_percent) || 0;
      const base = q * r;
      subtotal += base;
      tax += base * (t / 100);
    }
    return { subtotal, tax, total: subtotal + tax };
  }, [form.items]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const validItems = form.items
      .filter((it) => it.name.trim() && Number(it.rate) >= 0)
      .map((it) => ({
        name: it.name.trim(),
        qty: Number(it.qty) || 1,
        rate: Number(it.rate) || 0,
        tax_percent: Number(it.tax_percent) || 0,
      }));
    if (!form.customer_name.trim() || !form.customer_phone.trim() || validItems.length === 0) {
      showToast({ title: 'Missing Fields', message: 'Enter customer name, mobile number, and at least one item.', type: 'warning' });
      return;
    }
    setSubmitting(true);
    const payload = {
      customer_name: form.customer_name.trim(),
      customer_phone: form.customer_phone.trim(),
      customer_email: form.customer_email.trim() || null,
      due_date: form.due_date || null,
      paid_amount: Number(form.paid_amount) || 0,
      notes: form.notes.trim() || null,
      items: validItems,
    };
    const saveUdhaarOffline = () => {
      enqueueOfflineAction('udhaar', payload);
      const total = validItems.reduce((acc, it) => acc + it.qty * it.rate * (1 + it.tax_percent / 100), 0);
      const paid = Math.min(total, Number(payload.paid_amount) || 0);
      const localEntry = {
        id: `offline-${Date.now()}`,
        ...payload,
        items: validItems.map((it) => ({ ...it, line_total: it.qty * it.rate * (1 + it.tax_percent / 100) })),
        total_amount: total,
        paid_amount: paid,
        remaining_amount: Math.max(0, total - paid),
        status: total - paid <= 0 ? 'paid' : 'pending',
      };
      const nextEntries = [localEntry, ...entries];
      setEntries(nextEntries);
      try {
        localStorage.setItem(UDHAAR_CACHE_KEY, JSON.stringify({ entries: nextEntries, summary }));
      } catch {}
      showToast({ title: 'Saved Offline', message: 'Udhaar saved locally and will auto-upload when online.', type: 'info' });
      setCreateOpen(false);
    };

    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        saveUdhaarOffline();
        return;
      }
      await udhaarApi.createUdhaar(payload);
      showToast({ title: 'Udhaar Added', message: 'Customer credit entry saved with itemized rates & tax.', type: 'success' });
      setCreateOpen(false);
      setForm({
        customer_name: '',
        customer_phone: '',
        customer_email: '',
        due_date: '',
        paid_amount: '0',
        notes: '',
        items: [{ name: '', qty: 1, rate: '', tax_percent: 0 }],
      });
      await loadData();
    } catch (err) {
      if (!err?.status || err.status >= 500) {
        saveUdhaarOffline();
      } else {
        showToast({ title: 'Failed', message: err?.message || 'Could not save Udhaar entry.', type: 'error' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!payTarget || !(Number(payAmount) > 0)) return;
    setSubmitting(true);
    try {
      await udhaarApi.recordPayment(payTarget.id, { amount: Number(payAmount), method: 'UPI / Cash' });
      showToast({ title: 'Payment Recorded', message: 'Deposit updated on Udhaar Khata.', type: 'success' });
      setPayTarget(null);
      setPayAmount('');
      await loadData();
    } catch (err) {
      showToast({ title: 'Payment Error', message: err?.message || 'Unable to record payment.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const buildReminderText = (entry) => {
    const itemsList = (entry.items || [])
      .map((i) => `• ${i.name} (${i.qty} x ${i.rate}, Tax ${i.tax_percent}% = ₹${Number(i.line_total).toFixed(2)})`)
      .join('\n');
    const upiNote = paymentProfile?.upi_id
      ? `\nPay via UPI: ${paymentProfile.upi_id} (${paymentProfile.payee_name || 'Merchant'})`
      : '';
    return `Namaste ${entry.customer_name},\nYour Udhaar Statement:\n${itemsList}\nTotal: ₹${entry.total_amount.toFixed(2)}\nPaid: ₹${entry.paid_amount.toFixed(2)}\nBalance Due: ₹${entry.remaining_amount.toFixed(2)}${entry.due_date ? `\nDue Date: ${entry.due_date}` : ''}${upiNote}`;
  };

  const filtered = entries.filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      e.customer_name.toLowerCase().includes(q) ||
      (e.customer_phone || '').toLowerCase().includes(q) ||
      (e.customer_email || '').toLowerCase().includes(q)
    );
  });

  const groupedPersons = useMemo(() => {
    const map = new Map();
    for (const entry of filtered) {
      const nameClean = (entry.customer_name || 'Customer').trim();
      const key = nameClean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: nameClean,
          phone: entry.customer_phone && entry.customer_phone !== 'N/A' ? entry.customer_phone : '',
          email: entry.customer_email || '',
          entries: [],
          totalAmount: 0,
          totalPaid: 0,
          totalRemaining: 0,
          overdueCount: 0,
          latestDate: entry.created_at || entry.due_date || '',
        });
      }
      const p = map.get(key);
      if (!p.phone && entry.customer_phone && entry.customer_phone !== 'N/A') p.phone = entry.customer_phone;
      if (!p.email && entry.customer_email) p.email = entry.customer_email;
      p.entries.push(entry);
      p.totalAmount += Number(entry.total_amount) || 0;
      p.totalPaid += Number(entry.paid_amount) || 0;
      p.totalRemaining += Number(entry.remaining_amount) || 0;
      if (entry.status === 'overdue') p.overdueCount += 1;
      if (entry.created_at && (!p.latestDate || entry.created_at > p.latestDate)) {
        p.latestDate = entry.created_at;
      }
    }
    const list = Array.from(map.values());
    if (sortBy === 'due_asc') return list.sort((a, b) => a.totalRemaining - b.totalRemaining);
    if (sortBy === 'name_asc') return list.sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === 'newest') return list.sort((a, b) => (b.latestDate || '').localeCompare(a.latestDate || ''));
    return list.sort((a, b) => b.totalRemaining - a.totalRemaining);
  }, [filtered, sortBy]);

  const activePerson = useMemo(
    () => (selectedPersonKey ? groupedPersons.find((p) => p.key === selectedPersonKey) || null : null),
    [groupedPersons, selectedPersonKey]
  );

  const openAddForPerson = (person) => {
    setForm({
      customer_name: person?.name || '',
      customer_phone: person?.phone || '',
      customer_email: person?.email || '',
      due_date: '',
      paid_amount: '',
      notes: '',
      items: [{ name: '', qty: 1, rate: '', tax_percent: 0 }],
    });
    setCreateOpen(true);
  };

  const receiptQrSrc = useMemo(() => {
    if (!receiptTarget || !paymentProfile?.upi_id || receiptTarget.remaining_amount <= 0) return '';
    const uri = `upi://pay?pa=${encodeURIComponent(paymentProfile.upi_id)}&pn=${encodeURIComponent(
      paymentProfile.payee_name || 'FinAIOS Merchant'
    )}&am=${receiptTarget.remaining_amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      `Udhaar ${receiptTarget.customer_name}`
    )}`;
    return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(uri)}`;
  }, [receiptTarget, paymentProfile]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <BookOpenCheck className="w-6 h-6 text-indigo-500" />
            Udhaar Khata &amp; Credit Receipts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Track customer credit with itemized rates, taxes, deposits, due-date reminders, and live UPI QR receipts.
          </p>
        </div>
        <Button variant="primary" icon={Plus} onClick={() => setCreateOpen(true)}>
          Add Udhaar Entry
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500">Total Udhaar Given</span>
          <p className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
            {formatCurrency(summary.total_udhaar, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500">Collected (Paid)</span>
          <p className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
            {formatCurrency(summary.total_paid, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500">Balance Remaining</span>
          <p className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-1">
            {formatCurrency(summary.total_remaining, currency)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4">
          <span className="text-[11px] font-medium text-slate-500">Overdue Accounts</span>
          <p className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
            {summary.overdue_count}
          </p>
        </div>
      </div>

      {/* Search & Sort */}
      {!activePerson && (
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search person by name, mobile number, or email..."
            className="w-full sm:max-w-sm px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 text-xs"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort Udhaar accounts"
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
          >
            <option value="due_desc">Sort: Highest Due</option>
            <option value="due_asc">Sort: Lowest Due</option>
            <option value="name_asc">Sort: Name A–Z</option>
            <option value="newest">Sort: Latest Activity</option>
          </select>
        </div>
      )}

      {/* Person-wise Khata Directory OR Selected Person Ledger */}
      <div className="space-y-3">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading Udhaar Khata...</div>
        ) : activePerson ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedPersonKey(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-indigo-500/40"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to All Persons
              </button>
              <Button size="sm" variant="primary" icon={Plus} onClick={() => openAddForPerson(activePerson)}>
                Add Udhaar for {activePerson.name}
              </Button>
            </div>

            {/* Person Profile Card */}
            <div className="rounded-2xl border border-indigo-500/25 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{activePerson.name}</h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {activePerson.phone || 'No phone added'}
                    </span>
                    {activePerson.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" /> {activePerson.email}
                      </span>
                    )}
                    <span>{activePerson.entries.length} {activePerson.entries.length === 1 ? 'entry' : 'entries'}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-5 text-xs font-mono">
                <div>
                  <span className="block text-[10px] text-slate-500">Total Udhaar</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{formatCurrency(activePerson.totalAmount, currency)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500">Paid</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(activePerson.totalPaid, currency)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500">Balance Due</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400">{formatCurrency(activePerson.totalRemaining, currency)}</span>
                </div>
              </div>
            </div>

            {/* Person's Entries */}
            <div className="space-y-3">
              {activePerson.entries.map((entry) => {
                const digits = (entry.customer_phone || '').replace(/\D/g, '');
                const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(buildReminderText(entry))}`;
                const createdLabel = entry.created_at
                  ? new Date(entry.created_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';
                return (
                  <div
                    key={entry.id}
                    className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {createdLabel && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <Calendar className="w-3 h-3 text-indigo-500" /> Added: {createdLabel}
                          </span>
                        )}
                        {entry.due_date && (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                            Due: {entry.due_date}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${
                            entry.status === 'paid'
                              ? 'bg-emerald-500/15 text-emerald-600'
                              : entry.status === 'overdue'
                              ? 'bg-rose-500/15 text-rose-600'
                              : 'bg-amber-500/15 text-amber-600'
                          }`}
                        >
                          {entry.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Items: {(entry.items || []).map((i) => `${i.name} (₹${i.rate}${i.tax_percent ? ` + ${i.tax_percent}% tax` : ''})`).join(', ')}
                      </p>
                      {entry.notes && (
                        <p className="text-[11px] text-slate-400">{entry.notes}</p>
                      )}
                      <p className="text-xs font-mono text-slate-700 dark:text-slate-300">
                        Total: {formatCurrency(entry.total_amount, currency)} · Paid: {formatCurrency(entry.paid_amount, currency)} ·{' '}
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          Balance: {formatCurrency(entry.remaining_amount, currency)}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {entry.remaining_amount > 0 && (
                        <Button
                          size="sm"
                          variant="primary"
                          icon={IndianRupee}
                          onClick={() => {
                            setPayTarget(entry);
                            setPayAmount(String(entry.remaining_amount));
                          }}
                        >
                          Record Payment
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" icon={QrCode} onClick={() => setReceiptTarget(entry)}>
                        Receipt &amp; QR
                      </Button>
                      {digits && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/10"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Remind
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await udhaarApi.deleteUdhaar(entry.id);
                          await loadData();
                        }}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        title="Delete Udhaar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : groupedPersons.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-white/15 text-sm text-slate-400">
            No Udhaar accounts yet. Click &quot;Add Udhaar Entry&quot; or tell FinAIOS Copilot to add one.
          </div>
        ) : (
          groupedPersons.map((person) => (
            <button
              key={person.key}
              type="button"
              onClick={() => setSelectedPersonKey(person.key)}
              className="w-full text-left rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 hover:border-indigo-500/40 transition-colors p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{person.name}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                      {person.entries.length} {person.entries.length === 1 ? 'entry' : 'entries'}
                    </span>
                    {person.overdueCount > 0 && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600">
                        {person.overdueCount} overdue
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {person.phone || 'N/A'}
                    </span>
                    {person.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" /> {person.email}
                      </span>
                    )}
                    {person.latestDate && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Last: {new Date(person.latestDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <div className="text-right font-mono">
                  <div className="text-xs text-slate-500">
                    Total {formatCurrency(person.totalAmount, currency)} · Paid {formatCurrency(person.totalPaid, currency)}
                  </div>
                  <div className={`text-sm font-bold ${person.totalRemaining > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {person.totalRemaining > 0 ? `Due: ${formatCurrency(person.totalRemaining, currency)}` : 'Settled'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>
          ))
        )}
      </div>

      {/* Create Udhaar Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Add Itemized Udhaar Entry</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-slate-400 hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              {(() => {
                const matched = groupedPersons.find(
                  (p) => p.key === form.customer_name.trim().toLowerCase()
                );
                if (!matched) return null;
                return (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="text-emerald-700 dark:text-emerald-300 font-medium">
                      Existing Khata: <span className="font-bold">{matched.name}</span>
                      {matched.phone ? ` · ${matched.phone}` : ''}
                    </div>
                    <div className="font-mono text-emerald-700 dark:text-emerald-300">
                      Current Due: {formatCurrency(matched.totalRemaining, currency)}
                    </div>
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {bl('Customer Name *')}
                  </label>
                  <input
                    required
                    type="text"
                    list="udhaar-existing-persons"
                    placeholder={language === 'hi' ? 'जैसे: राहुल शर्मा' : 'e.g. Rahul Sharma'}
                    value={form.customer_name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      const matched = groupedPersons.find(
                        (p) => p.key === nextName.trim().toLowerCase()
                      );
                      setForm((prev) => ({
                        ...prev,
                        customer_name: nextName,
                        customer_phone: matched?.phone ? matched.phone : prev.customer_phone,
                        customer_email: matched?.email ? matched.email : prev.customer_email,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                  <datalist id="udhaar-existing-persons">
                    {groupedPersons.map((p) => (
                      <option key={p.key} value={p.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {bl('Mobile Number *')}
                  </label>
                  <input
                    required
                    type="tel"
                    placeholder="e.g. +91 98XXXXXXXX"
                    value={form.customer_phone}
                    onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {bl('Due Date (Payment Promise Date)')}
                  </label>
                  <input
                    type="date"
                    value={form.due_date}
                    onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {bl('Initial Deposit Paid (₹)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={form.paid_amount}
                    onChange={(e) => setForm({ ...form, paid_amount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {language === 'hi' ? 'सामान (रेट और टैक्स %)' : language === 'hinglish' ? 'Items (सामान, रेट व टैक्स %)' : 'Items (Rate & Tax %)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, items: [...form.items, { name: '', qty: 1, rate: '', tax_percent: 0 }] })}
                    className="text-xs text-indigo-500 font-semibold hover:underline"
                  >
                    {language === 'hi' ? '+ सामान जोड़ें' : language === 'hinglish' ? '+ Add Item / सामान जोड़ें' : '+ Add Item'}
                  </button>
                </div>
                <div className="grid grid-cols-12 gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400 px-0.5">
                  <span className="col-span-5">{bl('Item Name')}</span>
                  <span className="col-span-2">{bl('Qty')}</span>
                  <span className="col-span-2">{bl('Rate (₹)')}</span>
                  <span className="col-span-2">{bl('Tax %')}</span>
                </div>
                {form.items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      required
                      placeholder="Item Name"
                      value={item.name}
                      onChange={(e) => {
                        const next = [...form.items];
                        next[idx].name = e.target.value;
                        setForm({ ...form, items: next });
                      }}
                      className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
                    />
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="Qty"
                      value={item.qty}
                      onChange={(e) => {
                        const next = [...form.items];
                        next[idx].qty = e.target.value;
                        setForm({ ...form, items: next });
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
                    />
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Rate"
                      value={item.rate}
                      onChange={(e) => {
                        const next = [...form.items];
                        next[idx].rate = e.target.value;
                        setForm({ ...form, items: next });
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      placeholder="Tax %"
                      value={item.tax_percent}
                      onChange={(e) => {
                        const next = [...form.items];
                        next[idx].tax_percent = e.target.value;
                        setForm({ ...form, items: next });
                      }}
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
                    />
                    {form.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}
                        className="col-span-1 text-rose-500 text-xs"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 text-xs font-mono flex justify-between">
                <span>Subtotal: {formatCurrency(draftTotals.subtotal, currency)} · Tax: {formatCurrency(draftTotals.tax, currency)}</span>
                <span className="font-bold">Grand Total: {formatCurrency(draftTotals.total, currency)}</span>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button type="submit" variant="primary" isLoading={submitting}>Save Udhaar</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Record Deposit — {payTarget.customer_name}
            </h3>
            <input
              required
              type="number"
              min="1"
              step="0.01"
              max={payTarget.remaining_amount}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-sm font-mono"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary" isLoading={submitting}>Save Payment</Button>
            </div>
          </form>
        </div>
      )}

      {/* Receipt & Merchant UPI QR Modal */}
      {receiptTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Udhaar Receipt — {receiptTarget.customer_name}
              </h3>
              <button type="button" onClick={() => setReceiptTarget(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>
                    <th className="text-left p-2">Item</th>
                    <th className="text-right p-2">Qty</th>
                    <th className="text-right p-2">Rate</th>
                    <th className="text-right p-2">Tax</th>
                    <th className="text-right p-2">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {(receiptTarget.items || []).map((it, idx) => (
                    <tr key={idx} className="border-t border-slate-100 dark:border-white/5">
                      <td className="p-2">{it.name}</td>
                      <td className="p-2 text-right">{it.qty}</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(it.rate, currency)}</td>
                      <td className="p-2 text-right font-mono">{it.tax_percent}%</td>
                      <td className="p-2 text-right font-mono">{formatCurrency(it.line_total, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="text-xs font-mono space-y-1 text-right">
              <p>Total Udhaar: {formatCurrency(receiptTarget.total_amount, currency)}</p>
              <p className="text-emerald-600">Paid: {formatCurrency(receiptTarget.paid_amount, currency)}</p>
              <p className="text-sm font-bold text-rose-600">
                Balance Due: {formatCurrency(receiptTarget.remaining_amount, currency)}
              </p>
            </div>

            {receiptQrSrc ? (
              <div className="flex flex-col items-center p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-white/10">
                <img src={receiptQrSrc} alt="Merchant UPI QR" className="w-36 h-36 bg-white p-1.5 rounded-lg" />
                <p className="text-xs font-mono text-indigo-600 dark:text-indigo-400 mt-2">
                  Scan &amp; Pay to {paymentProfile.upi_id}
                </p>
              </div>
            ) : receiptTarget.remaining_amount > 0 ? (
              <p className="text-xs text-amber-500 text-center">
                Add your UPI ID in Payment Profile to show your live QR code on receipts.
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                icon={Download}
                onClick={() => udhaarApi.downloadReceiptPdf(receiptTarget.id, receiptTarget.customer_name)}
              >
                Download PDF Receipt
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
