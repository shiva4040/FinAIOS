import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/common/Button';
import {
  Sparkles,
  Download,
  ArrowRight,
  Bot,
  Receipt,
  FileText,
  Users,
  BarChart3,
  ShieldCheck,
  Copy,
  Check,
  ExternalLink,
  Code2,
  Database,
  Layers,
  Monitor,
  Terminal,
  Menu,
  X,
} from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/shiva4040/finAI';
const DOWNLOAD_ZIP_URL = 'https://github.com/shiva4040/finAI/archive/refs/heads/main.zip';

function detectUserOS() {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'windows';
}

const OS_GUIDE = {
  windows: {
    label: 'Windows',
    shell: 'PowerShell',
    backend:
      'cd backend\npython -m venv .venv\n.\\.venv\\Scripts\\Activate.ps1\npip install -r requirements.txt\nalembic upgrade head\npython -m uvicorn app.main:app --host 0.0.0.0 --port 8000',
    frontend: 'npm install\nnpm run dev',
  },
  linux: {
    label: 'Linux',
    shell: 'Bash',
    backend:
      'cd backend\npython3 -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt\nalembic upgrade head\npython3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000',
    frontend: 'npm install\nnpm run dev',
  },
  macos: {
    label: 'macOS',
    shell: 'Zsh / Terminal',
    backend:
      'cd backend\npython3 -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt\nalembic upgrade head\npython3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000',
    frontend: 'npm install\nnpm run dev',
  },
};

export const LandingPage = () => {
  const { isAuthenticated } = useAuth();
  const [copiedCmd, setCopiedCmd] = useState(null);
  const [selectedOs, setSelectedOs] = useState(() => detectUserOS());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const detectedOsLabel = useMemo(() => OS_GUIDE[detectUserOS()].label, []);
  const activeGuide = OS_GUIDE[selectedOs] || OS_GUIDE.windows;

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(id);
      setTimeout(() => setCopiedCmd(null), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const features = [
    {
      icon: Receipt,
      title: 'Full Ledger & CSV Ingestion',
      desc: 'Track income and expenses with Decimal precision, dynamic custom categories, multi-delimiter CSV preview/import, and sanitized CSV export.',
      accent: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    },
    {
      icon: FileText,
      title: 'Itemized Invoicing & PDF Vouchers',
      desc: 'Generate invoices with per-line tax rates, discounts, payment tracking, overdue detection, and downloadable ReportLab PDF vouchers.',
      accent: 'text-sky-400 bg-sky-500/10 border-sky-500/20',
    },
    {
      icon: Bot,
      title: 'Domain-Locked Gemini AI Copilot',
      desc: 'Powered by Google Gemini tool calling and SQL-backed deterministic fallback to answer real balance, expense, and invoice questions accurately.',
      accent: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
    },
    {
      icon: Users,
      title: 'Client CRM & Vendor Registry',
      desc: 'Dedicated counterparty profiles with live invoiced totals, payment history, outstanding receivables, and vendor spend matching.',
      accent: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    },
    {
      icon: BarChart3,
      title: 'Live Financial Intelligence & Reports',
      desc: 'Interactive Recharts cash-flow visualizations, category breakdowns, date-filtered summaries, and CSV/PDF audit exports.',
      accent: 'text-purple-400 bg-purple-500/10 border-purple-500/20',
    },
    {
      icon: ShieldCheck,
      title: 'Multi-User Security & Isolation',
      desc: 'Argon2 password hashing, JWT access/refresh token rotation, strict per-user data isolation, and real-time DB notifications.',
      accent: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
    },
  ];

  const cloneCommand = `git clone ${GITHUB_REPO_URL}.git\ncd finAI`;

  return (
    <div className="min-h-screen relative bg-fin-bg-light dark:bg-fin-bg-dark text-slate-800 dark:text-slate-100 overflow-x-hidden">
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      {/* Responsive Top Navigation */}
      <header className="sticky top-0 z-30 glass-panel border-b border-white/10 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-indigo-800 text-white flex items-center justify-center shadow-lg shadow-indigo-600/30 border border-indigo-400/30">
              <Sparkles className="w-4 h-4 text-indigo-100" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight text-slate-100 font-sans">
                Fin<span className="text-indigo-400">AI</span>
              </span>
              <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                Cross-Platform
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#stack" className="hover:text-white transition-colors">
              Tech Stack
            </a>
            <a href="#download" className="hover:text-white transition-colors">
              Download &amp; Setup
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={DOWNLOAD_ZIP_URL}
              download="finAI-main.zip"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold glass-subtle hover:bg-white/10 text-slate-200 border border-white/10 transition-all"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Download</span>
            </a>

            <Link to={isAuthenticated ? '/dashboard' : '/login'}>
              <Button variant="primary" size="sm" icon={ArrowRight}>
                {isAuthenticated ? 'Dashboard' : 'Launch App'}
              </Button>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Nav */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 px-4 py-3 flex flex-col gap-2 text-xs text-slate-300 bg-slate-950/70">
            <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Features
            </a>
            <a href="#stack" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Tech Stack
            </a>
            <a href="#download" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Download &amp; Setup ({detectedOsLabel})
            </a>
            <a href={DOWNLOAD_ZIP_URL} download="finAI-main.zip" className="py-1.5 text-emerald-400 font-semibold">
              Download Source (.zip)
            </a>
          </div>
        )}
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 space-y-14 sm:space-y-16">
        {/* Hero Section */}
        <section className="text-center max-w-3xl mx-auto space-y-5 sm:space-y-6 animate-fade-in">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-subtle border border-indigo-500/30 text-xs font-medium text-indigo-300">
            <Monitor className="w-3.5 h-3.5" />
            <span>Runs on Windows, Linux, macOS &amp; Docker</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-100 leading-tight font-sans">
            Full-Stack Financial Intelligence for Modern Operations
          </h1>

          <p className="text-sm sm:text-base text-slate-400 leading-relaxed px-2">
            FinAI combines a responsive React 19 glassmorphic dashboard with a FastAPI backend,
            PostgreSQL/SQLite persistence, PDF/CSV reporting, and a Gemini-powered financial copilot.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3 pt-2">
            <a href={DOWNLOAD_ZIP_URL} download="finAI-main.zip" className="w-full sm:w-auto">
              <Button variant="success" size="lg" icon={Download} className="w-full sm:w-auto">
                Download for {detectedOsLabel} (.zip)
              </Button>
            </a>

            <Link to={isAuthenticated ? '/dashboard' : '/signup'} className="w-full sm:w-auto">
              <Button variant="primary" size="lg" icon={ArrowRight} className="w-full sm:w-auto">
                {isAuthenticated ? 'Go to Workspace' : 'Create Workspace'}
              </Button>
            </Link>

            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" icon={ExternalLink} className="w-full sm:w-auto">
                GitHub Repository
              </Button>
            </a>
          </div>

          {/* Ownership & Developer Credit */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-400">
            <span className="px-3 py-1 rounded-lg glass-subtle">
              Project Owner: <strong className="text-slate-200">Satyam Chaurasia</strong>
            </span>
            <span className="px-3 py-1 rounded-lg glass-subtle">
              Built &amp; Coded by <strong className="text-slate-200">Shiva</strong>
            </span>
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-100">Core Capabilities</h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
              Every module is synchronized directly with the database—responsive on desktop, tablet, and mobile.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {features.map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="glass-card rounded-2xl p-5 space-y-3">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center ${feat.accent}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-100">{feat.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Tech Stack */}
        <section id="stack" className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Code2 className="w-5 h-5 text-indigo-400" />
              <h3 className="text-lg font-semibold text-slate-100">Frontend Architecture</h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>• React 19 + Vite 8 with lazy route splitting &amp; React Router v7</li>
              <li>• Tailwind CSS 3.4 Bimodal Glassmorphism (Obsidian Dark &amp; Opal Light)</li>
              <li>• Recharts interactive area, bar, and donut analytics</li>
              <li>• Responsive mobile drawers, portal-centered modals, and Omnisearch (Cmd/Ctrl+K)</li>
            </ul>
          </div>

          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-emerald-400" />
              <h3 className="text-lg font-semibold text-slate-100">Backend &amp; AI Engine</h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>• Cross-platform Python 3.11+ / FastAPI / Async SQLAlchemy 2.0 / Alembic</li>
              <li>• PostgreSQL 16 (production), SQLite aiosqlite (local), and Docker Compose</li>
              <li>• Decimal-precision money calculations &amp; Argon2 + JWT rotation security</li>
              <li>• Google Gemini (gemini-3.5-flash-lite) &amp; OpenAI tool-calling support</li>
            </ul>
          </div>
        </section>

        {/* Download & OS-Adaptive Setup */}
        <section id="download" className="glass-panel rounded-2xl p-5 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-100 flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-400 shrink-0" />
                <span>Download &amp; Run FinAI on Your OS</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Detected OS: <strong className="text-slate-200">{detectedOsLabel}</strong> — switch tabs for Windows, Linux, or macOS instructions.
              </p>
            </div>
            <a href={DOWNLOAD_ZIP_URL} download="finAI-main.zip" className="shrink-0">
              <Button variant="success" size="md" icon={Download} className="w-full sm:w-auto">
                Download finAI-main.zip
              </Button>
            </a>
          </div>

          {/* Interactive OS Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {Object.entries(OS_GUIDE).map(([key, info]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedOs(key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                  selectedOs === key
                    ? 'bg-indigo-600/25 text-white border border-indigo-500/50 shadow-sm'
                    : 'glass-subtle text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>{info.label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl glass-subtle space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>1. Clone or Unzip</span>
                <button
                  type="button"
                  onClick={() => copyText('clone', cloneCommand)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'clone' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'clone' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap break-all">
                {cloneCommand}
              </pre>
            </div>

            <div className="p-4 rounded-xl glass-subtle space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>2. Backend ({activeGuide.shell})</span>
                <button
                  type="button"
                  onClick={() => copyText('backend', activeGuide.backend)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'backend' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'backend' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {activeGuide.backend}
              </pre>
            </div>

            <div className="p-4 rounded-xl glass-subtle space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>3. Frontend ({activeGuide.label})</span>
                <button
                  type="button"
                  onClick={() => copyText('frontend', activeGuide.frontend)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'frontend' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'frontend' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {activeGuide.frontend}
              </pre>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/10 py-6 px-4 text-center text-xs text-slate-500">
        <p>
          FinAI • Owned by <span className="text-slate-300 font-medium">Satyam Chaurasia</span> •
          Developed &amp; Built by <span className="text-slate-300 font-medium">Shiva</span>
        </p>
      </footer>
    </div>
  );
};
