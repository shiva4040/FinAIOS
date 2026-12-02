import React, { useState } from 'react';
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
} from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/shiva4040/finAI';
const DOWNLOAD_ZIP_URL = 'https://github.com/shiva4040/finAI/archive/refs/heads/main.zip';

export const LandingPage = () => {
  const { isAuthenticated } = useAuth();
  const [copiedCmd, setCopiedCmd] = useState(null);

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

  const cloneCommand = `git clone ${GITHUB_REPO_URL}.git`;
  const backendRunCommand = `cd backend\npip install -r requirements.txt\nalembic upgrade head\npython -m uvicorn app.main:app --host 0.0.0.0 --port 8000`;
  const frontendRunCommand = `npm install\nnpm run dev`;

  return (
    <div className="min-h-screen relative bg-fin-bg-light dark:bg-fin-bg-dark text-slate-800 dark:text-slate-100 overflow-x-hidden">
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 glass-panel border-b border-white/10 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-indigo-800 text-white flex items-center justify-center shadow-lg shadow-indigo-600/30 border border-indigo-400/30">
              <Sparkles className="w-4 h-4 text-indigo-100" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight text-slate-100 font-sans">
                Fin<span className="text-indigo-400">AI</span>
              </span>
              <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                v1.0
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
              Download & Setup
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href={DOWNLOAD_ZIP_URL}
              download="finAI-main.zip"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold glass-subtle hover:bg-white/10 text-slate-200 border border-white/10 transition-all"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Download ZIP</span>
            </a>

            <Link to={isAuthenticated ? '/dashboard' : '/login'}>
              <Button variant="primary" size="sm" icon={ArrowRight}>
                {isAuthenticated ? 'Open Dashboard' : 'Launch App'}
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-16">
        {/* Hero Section */}
        <section className="text-center max-w-3xl mx-auto space-y-6 animate-fade-in">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-subtle border border-indigo-500/30 text-xs font-medium text-indigo-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI-Powered Financial Management & Treasury Suite</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-100 leading-tight font-sans">
            Full-Stack Financial Intelligence for Modern Operations
          </h1>

          <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
            FinAI combines a real-time React 19 glassmorphic dashboard with a production FastAPI
            backend, PostgreSQL/SQLite persistence, automated PDF/CSV reporting, and a Gemini-powered
            financial copilot.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a href={DOWNLOAD_ZIP_URL} download="finAI-main.zip">
              <Button variant="success" size="lg" icon={Download}>
                Download Software (.zip)
              </Button>
            </a>

            <Link to={isAuthenticated ? '/dashboard' : '/signup'}>
              <Button variant="primary" size="lg" icon={ArrowRight}>
                {isAuthenticated ? 'Go to Workspace' : 'Create Workspace'}
              </Button>
            </Link>

            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
              <Button variant="outline" size="lg" icon={ExternalLink}>
                GitHub Repository
              </Button>
            </a>
          </div>

          {/* Subtle Ownership & Developer Credit */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-400">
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
              Every module is synchronized directly with the database—no mock placeholders.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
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
        <section id="stack" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Code2 className="w-5 h-5 text-indigo-400" />
              <h3 className="text-lg font-semibold text-slate-100">Frontend Architecture</h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>• React 19 + Vite 8 + React Router v7 (16+ routes)</li>
              <li>• Tailwind CSS 3.4 Bimodal Glassmorphism (Obsidian Dark &amp; Opal Light)</li>
              <li>• Recharts interactive area, bar, and donut analytics</li>
              <li>• Portal-centered dialogs, Omnisearch (Cmd/Ctrl+K), and PDF/CSV downloads</li>
            </ul>
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-emerald-400" />
              <h3 className="text-lg font-semibold text-slate-100">Backend &amp; AI Engine</h3>
            </div>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>• Python 3.11+ / FastAPI / Async SQLAlchemy 2.0 / Alembic migrations</li>
              <li>• PostgreSQL 16 (production) &amp; SQLite aiosqlite (local dev)</li>
              <li>• Decimal-precision money calculations &amp; Argon2 + JWT rotation security</li>
              <li>• Google Gemini (`gemini-3.5-flash-lite`) &amp; OpenAI tool-calling support</li>
            </ul>
          </div>
        </section>

        {/* Download & Quick Setup */}
        <section id="download" className="glass-panel rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-100 flex items-center gap-2">
                <Layers className="w-5 h-5 text-indigo-400" />
                <span>Download &amp; Run FinAI Locally</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Download the complete source bundle or clone directly from GitHub.
              </p>
            </div>
            <a href={DOWNLOAD_ZIP_URL} download="finAI-main.zip">
              <Button variant="success" size="md" icon={Download}>
                Download finAI-main.zip
              </Button>
            </a>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl glass-subtle space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>1. Clone Repository</span>
                <button
                  type="button"
                  onClick={() => copyText('clone', cloneCommand)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'clone' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'clone' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto">
                {cloneCommand}
              </pre>
            </div>

            <div className="p-4 rounded-xl glass-subtle space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>2. Start FastAPI Backend</span>
                <button
                  type="button"
                  onClick={() => copyText('backend', backendRunCommand)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'backend' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'backend' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {backendRunCommand}
              </pre>
            </div>

            <div className="p-4 rounded-xl glass-subtle space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>3. Start React Frontend</span>
                <button
                  type="button"
                  onClick={() => copyText('frontend', frontendRunCommand)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'frontend' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd === 'frontend' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/70 p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {frontendRunCommand}
              </pre>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/10 py-6 text-center text-xs text-slate-500">
        <p>
          FinAI • Owned by <span className="text-slate-300 font-medium">Satyam Chaurasia</span> •
          Developed &amp; Built by <span className="text-slate-300 font-medium">Shiva</span>
        </p>
      </footer>
    </div>
  );
};
