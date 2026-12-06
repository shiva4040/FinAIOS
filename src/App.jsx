import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { FinanceProvider } from './context/FinanceContext';
import { ToastProvider } from './context/ToastContext';

// Layout
import { AppLayout } from './components/layout/AppLayout';

// Route-level lazy code splitting for fast initial load across desktop & mobile
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import('./pages/SignupPage').then((m) => ({ default: m.SignupPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const TransactionsPage = lazy(() =>
  import('./pages/TransactionsPage').then((m) => ({ default: m.TransactionsPage }))
);
const IncomePage = lazy(() =>
  import('./pages/IncomePage').then((m) => ({ default: m.IncomePage }))
);
const ExpensesPage = lazy(() =>
  import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage }))
);
const InvoicesPage = lazy(() =>
  import('./pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage }))
);
const CreateInvoicePage = lazy(() =>
  import('./pages/CreateInvoicePage').then((m) => ({ default: m.CreateInvoicePage }))
);
const InvoiceDetailPage = lazy(() =>
  import('./pages/InvoiceDetailPage').then((m) => ({ default: m.InvoiceDetailPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const CustomerDetailPage = lazy(() =>
  import('./pages/CustomerDetailPage').then((m) => ({ default: m.CustomerDetailPage }))
);
const VendorsPage = lazy(() =>
  import('./pages/VendorsPage').then((m) => ({ default: m.VendorsPage }))
);
const VendorDetailPage = lazy(() =>
  import('./pages/VendorDetailPage').then((m) => ({ default: m.VendorDetailPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const AIAssistantPage = lazy(() =>
  import('./pages/AIAssistantPage').then((m) => ({ default: m.AIAssistantPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const OwnerDownloadsPage = lazy(() =>
  import('./pages/OwnerDownloadsPage').then((m) => ({ default: m.OwnerDownloadsPage }))
);
const DevAdminPage = lazy(() =>
  import('./pages/DevAdminPage').then((m) => ({ default: m.DevAdminPage }))
);

function RouteLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-fin-bg-light dark:bg-fin-bg-dark text-slate-300">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
        <span className="text-xs font-medium tracking-wide text-slate-400">
          Loading FinAIOS...
        </span>
      </div>
    </div>
  );
}

function isDesktopAppEnvironment() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('desktop') === '1') {
      sessionStorage.setItem('finaios_desktop', '1');
      return true;
    }
    return Boolean(window.pywebview) || sessionStorage.getItem('finaios_desktop') === '1';
  } catch {
    return false;
  }
}

export function App() {
  const isDesktopApp = isDesktopAppEnvironment();

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <FinanceProvider>
            <BrowserRouter>
              <Suspense fallback={<RouteLoader />}>
                <Routes>
                  {/* Public Project Info & Download Page (inside Desktop Software, jump straight into app) */}
                  <Route
                    path="/"
                    element={isDesktopApp ? <Navigate to="/login" replace /> : <LandingPage />}
                  />
                  <Route path="/download" element={<LandingPage />} />

                  {/* Unlisted Private Developer & Owner Consoles (never linked in user UI) */}
                  <Route path="/owner" element={<OwnerDownloadsPage />} />
                  <Route path="/dev-admin" element={<DevAdminPage />} />

                  {/* Public Authentication Routes */}
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/signup" element={<SignupPage />} />

                  {/* Authenticated Application Shell */}
                  <Route element={<AppLayout />}>
                    <Route path="dashboard" element={<DashboardPage />} />
                    <Route path="transactions" element={<TransactionsPage />} />
                    <Route path="income" element={<IncomePage />} />
                    <Route path="expenses" element={<ExpensesPage />} />
                    <Route path="invoices" element={<InvoicesPage />} />
                    <Route path="invoices/create" element={<CreateInvoicePage />} />
                    <Route path="invoices/:id" element={<InvoiceDetailPage />} />
                    <Route path="customers" element={<CustomersPage />} />
                    <Route path="customers/:id" element={<CustomerDetailPage />} />
                    <Route path="vendors" element={<VendorsPage />} />
                    <Route path="vendors/:id" element={<VendorDetailPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="ai-assistant" element={<AIAssistantPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="settings/:tab" element={<SettingsPage />} />
                  </Route>

                  {/* Catch-all fallback */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </FinanceProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
