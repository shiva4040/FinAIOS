/**
 * Route-level module loaders shared between React.lazy() and background/hover prefetching.
 * Calling preloadRoute(path) or preloadAllAppRoutes() warms the browser module cache
 * so clicking any sidebar option renders instantaneously.
 */
export const routeImporters = {
  '/dashboard': () => import('../pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
  '/transactions': () => import('../pages/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
  '/income': () => import('../pages/IncomePage').then((m) => ({ default: m.IncomePage })),
  '/expenses': () => import('../pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
  '/invoices': () => import('../pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage })),
  '/invoices/create': () => import('../pages/CreateInvoicePage').then((m) => ({ default: m.CreateInvoicePage })),
  '/invoices/:id': () => import('../pages/InvoiceDetailPage').then((m) => ({ default: m.InvoiceDetailPage })),
  '/customers': () => import('../pages/CustomersPage').then((m) => ({ default: m.CustomersPage })),
  '/customers/:id': () => import('../pages/CustomerDetailPage').then((m) => ({ default: m.CustomerDetailPage })),
  '/vendors': () => import('../pages/VendorsPage').then((m) => ({ default: m.VendorsPage })),
  '/vendors/:id': () => import('../pages/VendorDetailPage').then((m) => ({ default: m.VendorDetailPage })),
  '/udhaar': () => import('../pages/UdhaarPage').then((m) => ({ default: m.UdhaarPage })),
  '/payment-methods': () => import('../pages/PaymentMethodsPage').then((m) => ({ default: m.PaymentMethodsPage })),
  '/reports': () => import('../pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
  '/history': () => import('../pages/AccountStatementPage').then((m) => ({ default: m.AccountStatementPage })),
  '/ai-assistant': () => import('../pages/AIAssistantPage').then((m) => ({ default: m.AIAssistantPage })),
  '/settings': () => import('../pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
  '/dev-admin': () => import('../pages/DevAdminPage').then((m) => ({ default: m.DevAdminPage })),
};

const prefetchedPaths = new Set();

export function preloadRoute(path) {
  if (!path || prefetchedPaths.has(path)) return;
  const loader = routeImporters[path];
  if (!loader) return;
  prefetchedPaths.add(path);
  loader().catch(() => {
    prefetchedPaths.delete(path);
  });
}

let allPrefetched = false;

export function preloadAllAppRoutes() {
  if (allPrefetched) return;
  allPrefetched = true;
  const paths = Object.keys(routeImporters);
  const run = () => {
    paths.forEach((path) => preloadRoute(path));
  };
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(run, { timeout: 600 });
  } else {
    setTimeout(run, 80);
  }
}
