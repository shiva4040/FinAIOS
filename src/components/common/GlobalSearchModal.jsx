import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useFinance } from '../../context/FinanceContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  Search,
  ArrowRight,
  Receipt,
  FileText,
  Users,
  Building2,
  X,
  CornerDownLeft,
} from 'lucide-react';

export const GlobalSearchModal = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  const { transactions, invoices, customers, vendors, currency } = useFinance();

  useEffect(() => {
    if (isOpen) {
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Search logic across entities
  const q = query.toLowerCase().trim();

  const matchedTransactions = q
    ? transactions
        .filter(
          (t) =>
            t.description.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q) ||
            t.paymentMethod.toLowerCase().includes(q) ||
            t.reference?.toLowerCase().includes(q)
        )
        .slice(0, 4)
    : [];

  const matchedInvoices = q
    ? invoices
        .filter(
          (i) =>
            (i.invoiceNumber || i.id).toLowerCase().includes(q) ||
            (i.customerName || '').toLowerCase().includes(q) ||
            (i.status || '').toLowerCase().includes(q)
        )
        .slice(0, 4)
    : [];

  const matchedCustomers = q
    ? customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            c.contactPerson.toLowerCase().includes(q)
        )
        .slice(0, 3)
    : [];

  const matchedVendors = q
    ? vendors
        .filter(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            v.category.toLowerCase().includes(q) ||
            v.contactPerson.toLowerCase().includes(q)
        )
        .slice(0, 3)
    : [];

  const NAV_SHORTCUTS = [
    { id: 'nav-dashboard', title: 'Dashboard & Overview', subtitle: 'Treasury telemetry & KPIs', path: '/dashboard' },
    { id: 'nav-plans', title: 'Plans: Silver & Gold', subtitle: 'Compare tiers, pricing & UPI upgrade', path: '/settings/plans' },
    { id: 'nav-profile', title: 'Profile & UPI Settings', subtitle: 'Photo, address, phone & UPI ID', path: '/settings/profile' },
    { id: 'nav-prefs', title: 'Language & Preferences', subtitle: 'English / Hindi (हिंदी) & currency', path: '/settings/preferences' },
    { id: 'nav-updates', title: 'Software Updates', subtitle: 'Check & apply app updates', path: '/settings/updates' },
    { id: 'nav-ai', title: 'AI Financial Copilot', subtitle: 'Voice & text AI ledger assistant', path: '/ai-assistant' },
    { id: 'nav-reports', title: 'Reports & Analytics', subtitle: 'Charts, CSV & PDF exports', path: '/reports' },
  ];

  const matchedPages = q
    ? NAV_SHORTCUTS.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.path.toLowerCase().includes(q)
      ).slice(0, 4)
    : [];

  // Flattened list for keyboard selection
  const allResults = [
    ...matchedPages.map((item) => ({ type: 'page', item, path: item.path })),
    ...matchedTransactions.map((item) => ({ type: 'transaction', item, path: '/transactions' })),
    ...matchedInvoices.map((item) => ({ type: 'invoice', item, path: `/invoices/${item.id}` })),
    ...matchedCustomers.map((item) => ({ type: 'customer', item, path: `/customers/${item.id}` })),
    ...matchedVendors.map((item) => ({ type: 'vendor', item, path: `/vendors/${item.id}` })),
  ];

  const handleSelect = (result) => {
    if (!result) return;
    navigate(result.path);
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1 < allResults.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : allResults.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (allResults[selectedIndex]) {
        handleSelect(allResults[selectedIndex]);
      }
    }
  };

  if (!isOpen) return null;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[9999] flex items-start justify-center pt-8 sm:pt-16 p-3 sm:p-4 overflow-hidden"
    >
      {/* Backdrop — intentionally stays open on outside click so accidental space clicks don't dismiss */}
      <div
        className="fixed inset-0 bg-slate-950/65 backdrop-blur-md transition-opacity"
      />

      {/* Search Palette Container */}
      <div
        className="relative w-full max-w-2xl bg-white/95 dark:bg-slate-900/95 glass-panel rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xl overflow-hidden animate-fade-in z-10 flex flex-col max-h-[calc(100dvh-4rem)] m-auto"
        onKeyDown={handleKeyDown}
      >
        {/* Search Bar Input */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-slate-900/60 shrink-0">
          <Search className="w-5 h-5 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transactions, invoices, Silver/Gold plans, settings..."
            className="w-full bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 rounded-lg hover:bg-slate-200/60 dark:hover:bg-white/10"
            >
              Clear
            </button>
          )}
          <kbd className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-slate-200/70 dark:bg-white/5 border border-slate-300 dark:border-white/10 rounded">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
            title="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
          {!query && (
            <div className="py-6 space-y-4">
              <div className="text-center">
                <Search className="w-7 h-7 text-indigo-500/70 mx-auto mb-2" />
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Search across transactions, invoices, customers, vendors, or jump straight to a section:
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 px-2">
                {NAV_SHORTCUTS.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect({ path: item.path })}
                    className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] hover:border-indigo-400 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {item.title}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-2" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedPages.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <ArrowRight className="w-3.5 h-3.5 text-indigo-500" />
                <span>Quick Navigation</span>
              </div>
              <div className="space-y-1 mt-1">
                {matchedPages.map((pg) => (
                  <div
                    key={pg.id}
                    onClick={() => handleSelect({ path: pg.path })}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-indigo-50 dark:hover:bg-white/5 cursor-pointer transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-200">
                        {pg.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{pg.subtitle}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {query && allResults.length === 0 && (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-slate-300">No results found for "{query}"</p>
              <p className="text-xs text-slate-500 mt-1">Try searching by client name, invoice number, or category.</p>
            </div>
          )}

          {/* Transactions section */}
          {matchedTransactions.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                <Receipt className="w-3.5 h-3.5 text-indigo-400" />
                <span>Transactions</span>
              </div>
              <div className="space-y-1 mt-1">
                {matchedTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    onClick={() => handleSelect({ path: '/transactions' })}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 cursor-pointer transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-200 group-hover:text-white">
                        {tx.description}
                      </p>
                      <p className="text-xs text-slate-400">
                        {tx.category} • {formatDate(tx.date)}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-semibold font-mono ${
                        tx.type === 'Income' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {tx.type === 'Income' ? '+' : '−'}
                      {formatCurrency(tx.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Invoices section */}
          {matchedInvoices.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                <FileText className="w-3.5 h-3.5 text-sky-400" />
                <span>Invoices</span>
              </div>
              <div className="space-y-1 mt-1">
                {matchedInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    onClick={() => handleSelect({ path: `/invoices/${inv.id}` })}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 cursor-pointer transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-200 group-hover:text-white">
                        {inv.invoiceNumber || inv.id} — {inv.customerName}
                      </p>
                      <p className="text-xs text-slate-400">
                        Due {formatDate(inv.dueDate)} • {inv.status}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-semibold font-mono text-slate-200">
                        {formatCurrency(inv.total, currency)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Customers section */}
          {matchedCustomers.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                <Users className="w-3.5 h-3.5 text-emerald-400" />
                <span>Customers</span>
              </div>
              <div className="space-y-1 mt-1">
                {matchedCustomers.map((cust) => (
                  <div
                    key={cust.id}
                    onClick={() => handleSelect({ path: `/customers/${cust.id}` })}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 cursor-pointer transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-200 group-hover:text-white">
                        {cust.name}
                      </p>
                      <p className="text-xs text-slate-400">{cust.email} • {cust.contactPerson}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-slate-300" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Vendors section */}
          {matchedVendors.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                <Building2 className="w-3.5 h-3.5 text-amber-400" />
                <span>Vendors</span>
              </div>
              <div className="space-y-1 mt-1">
                {matchedVendors.map((vend) => (
                  <div
                    key={vend.id}
                    onClick={() => handleSelect({ path: `/vendors/${vend.id}` })}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl hover:bg-white/5 cursor-pointer transition-colors group"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-200 group-hover:text-white">
                        {vend.name}
                      </p>
                      <p className="text-xs text-slate-400">{vend.category}</p>
                    </div>
                    <span className="text-xs font-mono text-slate-300">
                      Spent: {formatCurrency(vend.totalSpending, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="px-5 py-3 border-t border-white/10 bg-slate-900/60 flex items-center justify-between text-[11px] text-slate-400">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">↑</kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10">↓</kbd> Navigate
            </span>
            <span className="flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Select
            </span>
          </div>
          <span>FinAIOS Omnisearch</span>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
