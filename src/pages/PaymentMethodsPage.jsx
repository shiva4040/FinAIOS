import React, { useEffect, useState } from 'react';
import { udhaarApi } from '../api/udhaar';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { formatBilingualLabel } from '../i18n/bilingualLabel';
import { Button } from '../components/common/Button';
import {
  Wallet,
  QrCode,
  Building2,
  CreditCard,
  Mail,
  Plus,
  Trash2,
  Save,
} from 'lucide-react';

const CACHE_KEY = 'finaios_payment_profile_cache';

export const PaymentMethodsPage = () => {
  const { language } = useTheme();
  const { showToast } = useToast();
  const bl = (label) => formatBilingualLabel(label, language);
  const [saving, setSaving] = useState(false);

  const cached = (() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const [upiId, setUpiId] = useState(cached?.upi_id || '');
  const [payeeName, setPayeeName] = useState(cached?.payee_name || '');
  const [paymentGmail, setPaymentGmail] = useState(cached?.payment_gmail || '');
  const [bankAccounts, setBankAccounts] = useState(Array.isArray(cached?.bank_accounts) ? cached.bank_accounts : []);
  const [cards, setCards] = useState(Array.isArray(cached?.cards) ? cached.cards : []);

  const [newBank, setNewBank] = useState({
    bank_name: '',
    account_holder: '',
    account_number: '',
    ifsc_code: '',
  });
  const [newCard, setNewCard] = useState({
    label: '',
    network: 'Visa',
    last4: '',
    expiry: '',
    card_type: 'Debit',
  });

  useEffect(() => {
    let active = true;
    udhaarApi
      .getPaymentProfile({ timeoutMs: 8000, retries: 1 })
      .then((res) => {
        if (!active || !res) return;
        setUpiId(res.upi_id || '');
        setPayeeName(res.payee_name || '');
        setPaymentGmail(res.payment_gmail || '');
        setBankAccounts(Array.isArray(res.bank_accounts) ? res.bank_accounts : []);
        setCards(Array.isArray(res.cards) ? res.cards : []);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(res));
        } catch {}
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const persistProfile = async (nextBanks = bankAccounts, nextCards = cards) => {
    setSaving(true);
    try {
      const saved = await udhaarApi.savePaymentProfile({
        upi_id: upiId.trim(),
        payee_name: payeeName.trim(),
        payment_gmail: paymentGmail.trim(),
        bank_accounts: nextBanks,
        cards: nextCards,
      });
      setUpiId(saved.upi_id || '');
      setPayeeName(saved.payee_name || '');
      setPaymentGmail(saved.payment_gmail || '');
      setBankAccounts(saved.bank_accounts || []);
      setCards(saved.cards || []);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(saved));
      } catch {}
      showToast({
        title: 'Payment Profile Saved',
        message: 'Your UPI QR, Gmail, Bank & Card details are updated for Udhaar receipts.',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Save Failed',
        message: err?.message || 'Unable to save payment profile.',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddBank = async (e) => {
    e.preventDefault();
    if (!newBank.bank_name.trim() || !newBank.account_holder.trim() || newBank.account_number.trim().length < 4) {
      showToast({ title: 'Missing Bank Details', message: 'Enter bank name, holder name, and account number.', type: 'warning' });
      return;
    }
    const next = [...bankAccounts, { ...newBank, id: crypto.randomUUID?.() || String(Date.now()) }];
    setNewBank({ bank_name: '', account_holder: '', account_number: '', ifsc_code: '' });
    await persistProfile(next, cards);
  };

  const handleAddCard = async (e) => {
    e.preventDefault();
    const cleanLast4 = newCard.last4.replace(/\D/g, '').slice(-4);
    if (!newCard.label.trim() || cleanLast4.length !== 4) {
      showToast({ title: 'Invalid Card', message: 'Enter card label and last 4 digits.', type: 'warning' });
      return;
    }
    const next = [...cards, { ...newCard, last4: cleanLast4, id: crypto.randomUUID?.() || String(Date.now()) }];
    setNewCard({ label: '', network: 'Visa', last4: '', expiry: '', card_type: 'Debit' });
    await persistProfile(bankAccounts, next);
  };

  const cleanUpi = upiId.trim();
  const upiUri = cleanUpi
    ? `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(payeeName.trim() || 'FinAIOS Merchant')}&cu=INR`
    : '';
  const qrSrc = upiUri
    ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`
    : '';

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Wallet className="w-6 h-6 text-indigo-500" />
            Payment Profile &amp; QR Setup
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Add your own UPI ID (Google Pay / PhonePe / Paytm), Gmail, Bank Accounts, and Cards. Your UPI QR automatically appears on every Udhaar receipt.
          </p>
        </div>
        <Button variant="primary" icon={Save} isLoading={saving} onClick={() => persistProfile()}>
          Save Payment Profile
        </Button>
      </div>

      {/* UPI + Gmail + Live QR Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <QrCode className="w-4 h-4 text-indigo-500" />
            Receiving UPI &amp; Gmail Identity
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {bl('Your UPI ID (Google Pay / PhonePe / Paytm)')}
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. yourname@okicici"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {bl('Payee / Business Name')}
              </label>
              <input
                type="text"
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                placeholder="e.g. Shiva Traders"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                {bl('Connected Payment Gmail')}
              </label>
              <input
                type="email"
                value={paymentGmail}
                onChange={(e) => setPaymentGmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-5 flex flex-col items-center justify-center text-center">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
            Your Live Receiving UPI QR
          </span>
          {qrSrc ? (
            <>
              <div className="p-2.5 bg-white rounded-xl border border-slate-200 shadow-sm">
                <img src={qrSrc} alt="Your UPI QR Code" className="w-36 h-36 object-contain" />
              </div>
              <p className="text-xs font-mono text-indigo-600 dark:text-indigo-400 mt-2.5">{cleanUpi}</p>
            </>
          ) : (
            <div className="py-8 px-4 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-xs text-slate-400">
              Enter your UPI ID and click Save to preview your live receiving QR code.
            </div>
          )}
        </div>
      </div>

      {/* Bank Accounts & Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Bank Accounts */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-500" />
            Bank Accounts ({bankAccounts.length})
          </h2>
          {bankAccounts.map((b, idx) => (
            <div
              key={b.id || idx}
              className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/50"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{b.bank_name}</p>
                <p className="text-xs text-slate-500">
                  {b.account_holder} · A/C {b.account_number} {b.ifsc_code ? `· IFSC ${b.ifsc_code}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => persistProfile(bankAccounts.filter((_, i) => i !== idx), cards)}
                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                title="Remove bank account"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <form onSubmit={handleAddBank} className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-white/10">
            <input
              type="text"
              placeholder="Bank Name (e.g. SBI, HDFC)"
              value={newBank.bank_name}
              onChange={(e) => setNewBank({ ...newBank, bank_name: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <input
              type="text"
              placeholder="Account Holder Name"
              value={newBank.account_holder}
              onChange={(e) => setNewBank({ ...newBank, account_holder: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <input
              type="text"
              placeholder="Account Number"
              value={newBank.account_number}
              onChange={(e) => setNewBank({ ...newBank, account_number: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <input
              type="text"
              placeholder="IFSC Code"
              value={newBank.ifsc_code}
              onChange={(e) => setNewBank({ ...newBank, ifsc_code: e.target.value.toUpperCase() })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <div className="col-span-2">
              <Button type="submit" variant="secondary" size="sm" icon={Plus}>
                Add Bank Account
              </Button>
            </div>
          </form>
        </div>

        {/* Banking Cards */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/70 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-amber-500" />
            Banking Cards ({cards.length})
          </h2>
          {cards.map((c, idx) => (
            <div
              key={c.id || idx}
              className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/50"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {c.label} ({c.network} {c.card_type})
                </p>
                <p className="text-xs font-mono text-slate-500">
                  •••• •••• •••• {c.last4} {c.expiry ? `· Exp ${c.expiry}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => persistProfile(bankAccounts, cards.filter((_, i) => i !== idx))}
                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                title="Remove card"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <form onSubmit={handleAddCard} className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-white/10">
            <input
              type="text"
              placeholder="Card Label (e.g. HDFC Business)"
              value={newCard.label}
              onChange={(e) => setNewCard({ ...newCard, label: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <select
              value={newCard.network}
              onChange={(e) => setNewCard({ ...newCard, network: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            >
              <option value="Visa">Visa</option>
              <option value="Mastercard">Mastercard</option>
              <option value="RuPay">RuPay</option>
              <option value="Amex">Amex</option>
            </select>
            <input
              type="text"
              maxLength={4}
              placeholder="Last 4 Digits"
              value={newCard.last4}
              onChange={(e) => setNewCard({ ...newCard, last4: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <input
              type="text"
              placeholder="Expiry (MM/YY)"
              value={newCard.expiry}
              onChange={(e) => setNewCard({ ...newCard, expiry: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 text-xs"
            />
            <div className="col-span-2">
              <Button type="submit" variant="secondary" size="sm" icon={Plus}>
                Add Card
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
