import React, { useRef, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFinance } from '../../context/FinanceContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { formatRelativeTime } from '../../utils/formatters';
import {
  Bell,
  AlertTriangle,
  CheckCircle2,
  Info,
  CheckCheck,
  Trash2,
  TrendingUp,
  TrendingDown,
  FileText,
  DollarSign,
  Upload,
} from 'lucide-react';

function resolveNotificationRoute(notif) {
  if (notif?.link) return notif.link;
  switch (notif?.type) {
    case 'income_created':
      return '/income';
    case 'expense_created':
      return '/expenses';
    case 'invoice_created':
    case 'invoice_overdue':
    case 'payment_received':
      return '/invoices';
    case 'csv_import':
      return '/transactions';
    default:
      return '/dashboard';
  }
}

export const NotificationsDropdown = ({ isOpen, onClose }) => {
  const {
    notifications,
    fetchNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearAllNotifications,
  } = useFinance();
  const { t } = useTheme();
  const { showToast } = useToast();

  const dropdownRef = useRef(null);
  const wasOpenRef = useRef(false);
  const navigate = useNavigate();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setConfirmingClear(false);
        onClose();
      }
    };
    if (isOpen) {
      if (!wasOpenRef.current) {
        wasOpenRef.current = true;
        setConfirmingClear(false);
        fetchNotifications?.();
      }
      document.addEventListener('mousedown', handleClickOutside);
    } else {
      wasOpenRef.current = false;
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, onClose, fetchNotifications]);

  if (!isOpen) return null;

  const handleNotificationClick = async (notif) => {
    if (!notif.is_read && !notif.read) {
      await markNotificationRead?.(notif.id);
    }
    const targetRoute = resolveNotificationRoute(notif);
    setConfirmingClear(false);
    onClose();
    if (targetRoute) {
      navigate(targetRoute);
    }
  };

  const handleDeleteItem = async (e, notifId) => {
    e.stopPropagation();
    await deleteNotification?.(notifId);
  };

  const handleConfirmClearAll = async (e) => {
    e.stopPropagation();
    await clearAllNotifications?.();
    setConfirmingClear(false);
    showToast({
      title: 'Notifications Cleared',
      message: 'All alerts have been cleared cleanly.',
      type: 'info',
      duration: 2200,
    });
  };

  const getIconMeta = (type) => {
    switch (type) {
      case 'income_created':
        return {
          icon: <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
          bg: 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/25',
        };
      case 'expense_created':
        return {
          icon: <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
          bg: 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/25',
        };
      case 'invoice_created':
        return {
          icon: <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
          bg: 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-200 dark:border-indigo-500/25',
        };
      case 'payment_received':
        return {
          icon: <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
          bg: 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/25',
        };
      case 'csv_import':
        return {
          icon: <Upload className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
          bg: 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/25',
        };
      case 'invoice_overdue':
      case 'warning':
        return {
          icon: <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
          bg: 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/25',
        };
      case 'success':
        return {
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
          bg: 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/25',
        };
      case 'info':
      default:
        return {
          icon: <Info className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
          bg: 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/25',
        };
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read && !n.read).length;
  const visibleNotifications =
    filter === 'unread'
      ? notifications.filter((n) => !n.is_read && !n.read)
      : notifications;

  return (
    <>
      <div
        ref={dropdownRef}
        className="absolute right-0 mt-2.5 w-80 sm:w-[26rem] max-w-[calc(100vw-2rem)] bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-slate-200/90 dark:border-slate-700/80 shadow-2xl shadow-slate-900/10 dark:shadow-black/50 overflow-hidden z-50 animate-fade-in"
      >
        {/* Header */}
        <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/25 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  {t('notifications')}
                </h4>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {unreadCount > 0
                    ? `${unreadCount} ${unreadCount > 1 ? t('unreadAlertsPlural') : t('unreadAlerts')}`
                    : t('allCaughtUp')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-0.5 shrink-0">
              {unreadCount > 0 && (
                <button
                  onClick={markAllNotificationsRead}
                  className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 transition-colors flex items-center gap-1"
                  title={t('markRead')}
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{t('markRead')}</span>
                </button>
              )}
              {notifications.length > 0 && !confirmingClear && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmingClear(true);
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors"
                  title={t('clear')}
                >
                  {t('clear')}
                </button>
              )}
            </div>
          </div>

          {confirmingClear && notifications.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px]">
              <span className="font-medium text-rose-700 dark:text-rose-300">
                Clear all {notifications.length} alerts?
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmingClear(false);
                  }}
                  className="px-2 py-0.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/10 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmClearAll}
                  className="px-2.5 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-sm"
                >
                  Clear All
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {[
              { id: 'all', label: `${t('allTab')} (${notifications.length})` },
              { id: 'unread', label: `${t('unreadTab')} (${unreadCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  filter === tab.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {visibleNotifications.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 mx-auto flex items-center justify-center text-slate-400">
                <Bell className="w-4 h-4" />
              </div>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {filter === 'unread' ? t('noUnreadNotifications') : t('noNotifications')}
              </p>
            </div>
          ) : (
            visibleNotifications.map((notif) => {
              const isUnread = !notif.is_read && !notif.read;
              const iconMeta = getIconMeta(notif.type);
              return (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={`group px-4 py-3 flex items-start gap-3 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                    isUnread ? 'bg-indigo-50/60 dark:bg-indigo-500/[0.06]' : ''
                  }`}
                >
                  <div className={`mt-0.5 p-2 rounded-xl border shrink-0 ${iconMeta.bg}`}>
                    {iconMeta.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h5
                        className={`text-xs font-semibold truncate ${
                          isUnread
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {notif.title}
                      </h5>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isUnread && <span className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />}
                        <button
                          type="button"
                          onClick={(e) => handleDeleteItem(e, notif.id)}
                          className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded-md hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
                          title="Delete notification"
                          aria-label="Delete notification"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                      {notif.message}
                    </p>
                    <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 mt-1 block">
                      {formatRelativeTime(notif.created_at || notif.timestamp)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between text-[11px]">
          <button
            type="button"
            onClick={() => {
              navigate('/settings/notifications');
              onClose();
            }}
            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            {t('notificationRules')}
          </button>
          <span className="text-slate-400 dark:text-slate-500">{t('realtimeLedgerFeed')}</span>
        </div>
      </div>
    </>
  );
};
