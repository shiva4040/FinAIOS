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
  PackageCheck,
  CheckCircle2,
  Cpu,
} from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/shiva4040/finAI';
const PACKAGE_ZIP_URL = '/downloads/FinAI-CrossPlatform-Package.zip';
const SOURCE_ZIP_URL = 'https://github.com/shiva4040/finAI/archive/refs/heads/main.zip';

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
    shell: 'One-Click / PowerShell',
    runSteps: [
      'Unzip FinAI-CrossPlatform-Package.zip',
      'Double-click start_finai.bat (or run: python launch.py)',
      'FinAI opens automatically at http://127.0.0.1:8000',
    ],
    command: 'start_finai.bat\n# or in PowerShell:\npython launch.py',
  },
  linux: {
    label: 'Linux',
    shell: 'Bash / Terminal',
    runSteps: [
      'unzip FinAI-CrossPlatform-Package.zip && cd FinAI',
      'chmod +x start_finai.sh && ./start_finai.sh',
      'Open http://127.0.0.1:8000 in your browser',
    ],
    command: 'unzip FinAI-CrossPlatform-Package.zip\ncd FinAI\nchmod +x start_finai.sh\n./start_finai.sh',
  },
  macos: {
    label: 'macOS',
    shell: 'Zsh / Terminal',
    runSteps: [
      'Unzip FinAI-CrossPlatform-Package.zip and open Terminal in FinAI/',
      'Run chmod +x start_finai.sh && ./start_finai.sh',
      'FinAI opens automatically at http://127.0.0.1:8000',
    ],
    command: 'unzip FinAI-CrossPlatform-Package.zip\ncd FinAI\nchmod +x start_finai.sh\n./start_finai.sh',
  },
  docker: {
    label: 'Docker (Any OS)',
    shell: 'Docker Compose',
    runSteps: [
      'Navigate to FinAI/backend',
      'Copy .env.example to .env and add your GEMINI_API_KEY',
      'Run docker compose up -d to launch PostgreSQL + API',
    ],
    command: 'cd FinAI/backend\ncp .env.example .env\ndocker compose up -d',
  },
};

export const LandingPage = () => {
  const { isAuthenticated } = useAuth();
  const [copiedCmd, setCopiedCmd] = useState(null);
  const [selectedOs, setSelectedOs] = useState(() => detectUserOS());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const detectedOsLabel = useMemo(() => OS_GUIDE[detectUserOS()]?.label || 'Windows', []);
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

  return (
    <div className="min-h-screen relative bg-fin-bg-light dark:bg-fin-bg-dark text-slate-800 dark:text-slate-100 overflow-x-hidden">
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      {/* Responsive Navigation */}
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
              <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                All-in-One Package
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
            <a href="#preview" className="hover:text-white transition-colors">
              Overview
            </a>
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#stack" className="hover:text-white transition-colors">
              Architecture
            </a>
            <a href="#download" className="hover:text-white transition-colors">
              Download Package
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={PACKAGE_ZIP_URL}
              download="FinAI-CrossPlatform-Package.zip"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>

            <Link to={isAuthenticated ? '/dashboard' : '/login'}>
              <Button variant="primary" size="sm" icon={ArrowRight}>
                {isAuthenticated ? 'Dashboard' : 'Open App'}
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

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 px-4 py-3 flex flex-col gap-2 text-xs text-slate-300 bg-slate-950/80">
            <a href="#preview" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Overview
            </a>
            <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Features
            </a>
            <a href="#stack" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Architecture
            </a>
            <a href="#download" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">
              Download ({detectedOsLabel})
            </a>
            <a
              href={PACKAGE_ZIP_URL}
              download="FinAI-CrossPlatform-Package.zip"
              className="py-1.5 text-emerald-400 font-semibold"
            >
              Download Cross-Platform Package (.zip)
            </a>
          </div>
        )}
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 space-y-16 sm:space-y-20">
        {/* Hero Section */}
        <section className="text-center max-w-4xl mx-auto space-y-6 animate-fade-in">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full glass-subtle border border-indigo-500/30 text-xs font-medium text-indigo-300">
            <Monitor className="w-3.5 h-3.5" />
            <span>Self-Contained Package • Runs on Windows, Linux, macOS &amp; Docker</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-100 leading-[1.12] font-sans">
            Autonomous Financial Intelligence, Packaged for{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400">
              Every Platform
            </span>
          </h1>

          <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-2xl mx-auto px-2">
            Download the complete FinAI package with a pre-built React 19 UI, FastAPI backend,
            SQLite/PostgreSQL database engine, PDF/CSV tools, and Gemini AI Copilot—ready to launch
            with a single command on Windows, Linux, or macOS.
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3 pt-2">
            <a
              href={PACKAGE_ZIP_URL}
              download="FinAI-CrossPlatform-Package.zip"
              className="w-full sm:w-auto"
            >
              <Button variant="success" size="lg" icon={Download} className="w-full sm:w-auto">
                Download Package for {detectedOsLabel} (.zip)
              </Button>
            </a>

            <a
              href={SOURCE_ZIP_URL}
              download="finAI-main.zip"
              className="w-full sm:w-auto"
            >
              <Button variant="secondary" size="lg" icon={Code2} className="w-full sm:w-auto">
                Download Source (.zip)
              </Button>
            </a>

            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" icon={ExternalLink} className="w-full sm:w-auto">
                GitHub Repo
              </Button>
            </a>
          </div>

          {/* Ownership & Builder Attribution */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-400">
            <span className="px-3.5 py-1.5 rounded-xl glass-subtle border border-white/10">
              Project Owner: <strong className="text-slate-100">Satyam Chaurasia</strong>
            </span>
            <span className="px-3.5 py-1.5 rounded-xl glass-subtle border border-white/10">
              Main Developer, Builder &amp; Provider: <strong className="text-slate-100">Shiva</strong>
            </span>
          </div>
        </section>

        {/* Visual Showcase & Package Contents */}
        <section id="preview" className="glass-panel rounded-3xl p-5 sm:p-8 border border-white/10 shadow-2xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <PackageCheck className="w-4 h-4" />
                <span>What&apos;s Inside FinAI-CrossPlatform-Package.zip</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-100">
                Zero Node.js Setup Needed for End Users
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                The combined package bundles the optimized Vite production build (<code className="text-indigo-300">dist/</code>)
                together with the FastAPI server (<code className="text-indigo-300">backend/</code>) and cross-platform
                launchers (<code className="text-indigo-300">start_finai.bat</code>,{' '}
                <code className="text-indigo-300">start_finai.sh</code>,{' '}
                <code className="text-indigo-300">launch.py</code>). FastAPI automatically serves both the API and the
                full React interface at <code className="text-emerald-300">http://127.0.0.1:8000</code>.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  'Pre-built React 19 UI (no npm required)',
                  'Auto virtual-env & dependency installer',
                  'Automatic Alembic SQLite initialization',
                  'Zero pre-filled mock data (100% live DB)',
                  'Gemini 3.5 Flash Lite AI tool-calling',
                  'Windows, Linux, macOS & Docker ready',
                ].map((item) => (
                  <div key={item} className="flex items-center gap-2 text-slate-300">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-slate-950/80 border border-white/10 p-4 sm:p-5 space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                </div>
                <span className="text-[10px] text-slate-500">FinAI Launcher</span>
              </div>
              <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                <p className="text-indigo-400">$ python launch.py</p>
                <p className="text-slate-400">[FinAI] Creating isolated Python environment...</p>
                <p className="text-slate-400">[FinAI] Applying database migrations...</p>
                <p className="text-emerald-400">[FinAI] Serving UI + API at http://127.0.0.1:8000</p>
              </div>
              <div className="pt-2 border-t border-white/10 grid grid-cols-3 gap-2 text-center text-[10px]">
                <div className="p-2 rounded-lg bg-white/5">
                  <span className="block text-slate-400">API Routes</span>
                  <span className="text-slate-100 font-bold">15 v1 Modules</span>
                </div>
                <div className="p-2 rounded-lg bg-white/5">
                  <span className="block text-slate-400">ORM Models</span>
                  <span className="text-slate-100 font-bold">14 Tables</span>
                </div>
                <div className="p-2 rounded-lg bg-white/5">
                  <span className="block text-slate-400">Tests</span>
                  <span className="text-emerald-400 font-bold">43 Passing</span>
                </div>
              </div>
            </div>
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
                <span>Download &amp; Launch Across Any OS</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Detected OS: <strong className="text-slate-200">{detectedOsLabel}</strong> — choose a platform below for quick-start commands.
              </p>
            </div>
            <a href={PACKAGE_ZIP_URL} download="FinAI-CrossPlatform-Package.zip" className="shrink-0">
              <Button variant="success" size="md" icon={Download} className="w-full sm:w-auto">
                Download Combined Package (.zip)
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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="p-4 sm:p-5 rounded-xl glass-subtle space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Cpu className="w-4 h-4 text-emerald-400" />
                <span>{activeGuide.label} Steps ({activeGuide.shell})</span>
              </div>
              <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside">
                {activeGuide.runSteps.map((step) => (
                  <li key={step} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="p-4 sm:p-5 rounded-xl glass-subtle space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>Launch Command ({activeGuide.label})</span>
                <button
                  type="button"
                  onClick={() => copyText('os-cmd', activeGuide.command)}
                  className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                >
                  {copiedCmd === 'os-cmd' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCmd === 'os-cmd' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/75 p-3.5 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {activeGuide.command}
              </pre>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/10 py-6 px-4 text-center text-xs text-slate-500">
        <p>
          FinAI • Owned by <span className="text-slate-300 font-medium">Satyam Chaurasia</span> •
          Developed, Built &amp; Provided by <span className="text-slate-300 font-medium">Shiva</span>
        </p>
      </footer>
    </div>
  );
};
