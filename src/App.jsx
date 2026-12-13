import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { FinanceProvider } from './context/FinanceContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { StartupUpdateModal } from './components/common/StartupUpdateModal';
import { routeImporters } from './utils/routePrefetch';

// Layout
import { AppLayout } from './components/layout/AppLayout';
import { LoginPage } from './pages/LoginPage';

// Route-level lazy code splitting for fast initial load across desktop & mobile
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const SignupPage = lazy(() =>
  import('./pages/SignupPage').then((m) => ({ default: m.SignupPage }))
);
const DashboardPage = lazy(routeImporters['/dashboard']);
const TransactionsPage = lazy(routeImporters['/transactions']);
const IncomePage = lazy(routeImporters['/income']);
const ExpensesPage = lazy(routeImporters['/expenses']);
const InvoicesPage = lazy(routeImporters['/invoices']);
const CreateInvoicePage = lazy(routeImporters['/invoices/create']);
const InvoiceDetailPage = lazy(routeImporters['/invoices/:id']);
const CustomersPage = lazy(routeImporters['/customers']);
const CustomerDetailPage = lazy(routeImporters['/customers/:id']);
const VendorsPage = lazy(routeImporters['/vendors']);
const VendorDetailPage = lazy(routeImporters['/vendors/:id']);
const UdhaarPage = lazy(routeImporters['/udhaar']);
const PaymentMethodsPage = lazy(routeImporters['/payment-methods']);
const ReportsPage = lazy(routeImporters['/reports']);
const AccountStatementPage = lazy(routeImporters['/history']);
const AIAssistantPage = lazy(routeImporters['/ai-assistant']);
const SettingsPage = lazy(routeImporters['/settings']);
const OwnerDownloadsPage = lazy(() =>
  import('./pages/OwnerDownloadsPage').then((m) => ({ default: m.OwnerDownloadsPage }))
);
const DevAdminPage = lazy(routeImporters['/dev-admin']);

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

function isDirectLoginEnvironment() {
  if (typeof window === 'undefined') return false;
  if (isDesktopAppEnvironment()) return true;
  if (import.meta.env.DEV) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function App() {
  const startAtLogin = isDirectLoginEnvironment();

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <FinanceProvider>
            <BrowserRouter>
              <StartupUpdateModal />
              <ErrorBoundary>
                <Suspense fallback={<RouteLoader />}>
                  <Routes>
                  {/* Open straight to Login inside Desktop App & local npm run dev; public web keeps LandingPage */}
                  <Route
                    path="/"
                    element={startAtLogin ? <Navigate to="/login" replace /> : <LandingPage />}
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
                    <Route path="udhaar" element={<UdhaarPage />} />
                    <Route path="payment-methods" element={<PaymentMethodsPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="history" element={<AccountStatementPage />} />
                    <Route path="ai-assistant" element={<AIAssistantPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="settings/:tab" element={<SettingsPage />} />
                  </Route>

                  {/* Catch-all fallback */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
              </ErrorBoundary>
            </BrowserRouter>
          </FinanceProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
