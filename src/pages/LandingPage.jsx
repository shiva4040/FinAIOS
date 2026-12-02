import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Reveal } from '../components/common/Reveal';
import { isSoundEnabled, toggleSound, playClickSound } from '../utils/sound';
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
  Monitor,
  Terminal,
  Menu,
  X,
  CheckCircle2,
  Package,
  Laptop,
  Cpu,
  Lock,
  KeyRound,
  HardDrive,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/shiva4040/finAI';
const RELEASE_BASE = 'https://github.com/shiva4040/finAI/releases/latest/download';
const PACKAGE_ZIP_URL = '/downloads/FinAI-CrossPlatform-Package.zip';

function detectUserOS() {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'windows';
}

function recordDownloadEvent(platform, file) {
  try {
    const body = JSON.stringify({ platform, file });
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon('/api/downloads', blob);
      return;
    }
    fetch('/api/downloads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-blocking telemetry
  }
}

const PLATFORM_DOWNLOADS = {
  windows: {
    id: 'windows',
    label: 'Windows',
    ext: '.exe',
    filename: 'FinAI-Windows-x64.exe',
    url: `${RELEASE_BASE}/FinAI-Windows-x64.exe`,
    subtitle: 'Windows 10 / 11 (64-bit)',
    steps: [
      'Download FinAI-Windows-x64.exe',
      'Double-click the .exe file to launch FinAI (zero commands needed)',
      'FinAI opens automatically in Light Mode with local SQLite storage in ~/.finai/finai.db',
    ],
    command: '.\\FinAI-Windows-x64.exe',
  },
  linux: {
    id: 'linux',
    label: 'Linux',
    ext: '.deb',
    filename: 'FinAI-Linux-x64.deb',
    url: `${RELEASE_BASE}/FinAI-Linux-x64.deb`,
    altFilename: 'FinAI-Linux-x64.tar.gz',
    altUrl: `${RELEASE_BASE}/FinAI-Linux-x64.tar.gz`,
    subtitle: 'Ubuntu / Debian (.deb) & Universal (.tar.gz)',
    steps: [
      'Download FinAI-Linux-x64.deb (or .tar.gz for any distro)',
      'Double-click .deb to install or install with sudo apt install ./FinAI-Linux-x64.deb',
      'Launch FinAI from Applications — opens directly into Light Mode workspace',
    ],
    command: 'sudo apt install ./FinAI-Linux-x64.deb\nfinai',
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    ext: '.dmg',
    filename: 'FinAI-macOS.dmg',
    url: `${RELEASE_BASE}/FinAI-macOS.dmg`,
    subtitle: 'Apple Silicon & Intel (.dmg)',
    steps: [
      'Download FinAI-macOS.dmg',
      'Open the disk image and drag FinAI to Applications',
      'Double-click FinAI — opens natively with local ~/.finai/finai.db database',
    ],
    command: 'open /Applications/FinAI.app',
  },
};

const LIVE_PREVIEW_METRICS = [
  { label: 'Architecture', value: 'React 19 + FastAPI' },
  { label: 'Security', value: 'Argon2id + 48B JWT Key' },
  { label: 'Storage', value: '100% Local SQLite Database' },
  { label: 'Platforms', value: '.exe • .deb • .dmg • .zip' },
];

const SECURITY_PILLARS = [
  {
    icon: Lock,
    badge: 'Cryptographic Auth',
    title: 'Argon2id + Rotating JWT Sessions',
    desc: 'Passwords are hashed with Argon2id. Rotating refresh tokens support reuse revocation and optional sessionStorage-only mode.',
  },
  {
    icon: KeyRound,
    badge: 'Zero Shared Secrets',
    title: 'Per-Install 48-Byte JWT Key',
    desc: 'Every standalone install auto-generates a unique secrets.token_urlsafe(48) signing key locked with 0600 file permissions.',
  },
  {
    icon: ShieldAlert,
    badge: 'Hardened Perimeter',
    title: 'Rate Limiting & Strict Headers',
    desc: 'Auth endpoints enforce IP rate limits alongside X-Frame-Options: DENY, nosniff, Referrer-Policy, and no-store API headers.',
  },
  {
    icon: HardDrive,
    badge: 'Private Ownership',
    title: 'On-Device ~/.finai/finai.db Ledger',
    desc: 'All transactions, invoices, customers, and vendors persist strictly on your own machine—full create, edit, and delete freedom.',
  },
];

export const LandingPage = () => {
  const { isAuthenticated } = useAuth();
  const [selectedOs, setSelectedOs] = useState(() => detectUserOS());
  const [copiedId, setCopiedId] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeMetricIdx, setActiveMetricIdx] = useState(0);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveMetricIdx((prev) => (prev + 1) % LIVE_PREVIEW_METRICS.length);
    }, 2600);
    return () => clearInterval(timer);
  }, []);

  const detectedOs = useMemo(() => detectUserOS(), []);
  const primaryPlatform = PLATFORM_DOWNLOADS[selectedOs] || PLATFORM_DOWNLOADS.windows;

  const handleSelectOs = (osId) => {
    playClickSound('click');
    setSelectedOs(osId);
  };

  const handleDownloadClick = (platform, filename) => {
    playClickSound('confirm');
    recordDownloadEvent(platform, filename);
  };

  const handleToggleSound = () => {
    const next = toggleSound();
    setSoundOn(next);
  };

  const handleCopy = async (id, text) => {
    playClickSound('confirm');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const features = [
    {
      icon: Receipt,
      title: 'Live Ledger & CSV Import',
      desc: 'Track inflows and expenses with Decimal precision, custom categories, and delimiter-aware batch CSV ingestion.',
    },
    {
      icon: FileText,
      title: 'Invoicing & PDF Vouchers',
      desc: 'Itemized invoices with automatic tax, discounts, payment reconciliation, and instant ReportLab PDF downloads.',
    },
    {
      icon: Bot,
      title: 'Gemini AI Copilot',
      desc: 'Domain-locked financial assistant with live SQL tool calling and deterministic fallback accuracy.',
    },
    {
      icon: Users,
      title: 'Clients & Vendors CRM',
      desc: 'Real-time counterparty profiles tracking total invoiced, settled payments, and vendor spend.',
    },
    {
      icon: BarChart3,
      title: 'Analytics & Reports',
      desc: 'Interactive Recharts visualizations with date-range filtering and sanitized CSV / PDF audit exports.',
    },
    {
      icon: ShieldCheck,
      title: 'Zero-Command Execution',
      desc: 'Double-click to auto-migrate your database, start the local engine, and open directly in crisp Light Mode.',
    },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 selection:bg-indigo-100 selection:text-indigo-900 overflow-x-hidden">
      {/* Minimal classic white ambient wash */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        <div className="absolute -top-44 left-1/2 -translate-x-1/2 w-[820px] h-[440px] rounded-full bg-gradient-to-tr from-indigo-100/60 via-slate-100/80 to-emerald-50/50 blur-3xl animate-pulse-subtle" />
        <div className="absolute bottom-[-180px] right-[-100px] w-[420px] h-[420px] rounded-full bg-slate-100/70 blur-3xl animate-float" />
      </div>

      {/* Minimal Translucent Sticky Navigation */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-slate-200/80 transition-all duration-300">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            onClick={() => playClickSound('soft')}
            className="flex items-center gap-2.5 shrink-0 group"
          >
            <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm transition-transform duration-300 group-hover:scale-105 group-active:scale-95">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
              FinAI
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-slate-600">
            <a
              href="#downloads"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Downloads
            </a>
            <a
              href="#security"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Security
            </a>
            <a
              href="#features"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Features
            </a>
            <a
              href="#setup"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Quick Start
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleSound}
              title={soundOn ? 'Mute UI click sounds' : 'Enable UI click sounds'}
              aria-label={soundOn ? 'Mute UI click sounds' : 'Enable UI click sounds'}
              className="btn-tactile p-2 rounded-xl bg-slate-100/80 hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 border border-slate-200/70"
            >
              {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <a
              href={primaryPlatform.url}
              onClick={() => handleDownloadClick(primaryPlatform.id, primaryPlatform.filename)}
              className="btn-tactile hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200/80 text-slate-900 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download {primaryPlatform.ext}</span>
            </a>

            <Link
              to={isAuthenticated ? '/dashboard' : '/login'}
              onClick={() => playClickSound('click')}
              className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-sm whitespace-nowrap"
            >
              <span>{isAuthenticated ? 'Dashboard' : 'Open App'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen((prev) => !prev);
              }}
              className="btn-tactile md:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white/95 backdrop-blur-xl px-4 py-3 flex flex-col gap-2 text-xs font-medium text-slate-700 animate-fade-in">
            <a
              href="#downloads"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Native Installers (.exe / .deb / .dmg)
            </a>
            <a
              href="#security"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Security Architecture
            </a>
            <a
              href="#features"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Features
            </a>
            <a
              href="#setup"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Quick Start
            </a>
            <a
              href={primaryPlatform.url}
              onClick={() => handleDownloadClick(primaryPlatform.id, primaryPlatform.filename)}
              className="py-1.5 text-indigo-600 font-semibold"
            >
              Download {primaryPlatform.filename}
            </a>
          </div>
        )}
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-22 space-y-24 sm:space-y-28">
        {/* Hero Section */}
        <section className="text-center max-w-3xl mx-auto space-y-6 animate-fade-up">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/80 backdrop-blur-md border border-slate-200/90 shadow-sm text-xs font-medium text-slate-700">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Minimal Classic Ledger • Windows, Linux &amp; macOS</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-slate-900 leading-[1.08]">
            Simple, secured financial intelligence.
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto">
            Manage ledgers, invoices, clients, and AI treasury insights with zero setup commands.
            Download the native desktop software, open directly in Light Mode, and store every
            transaction locally on your own machine.
          </p>

          {/* Primary Download & Action Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
            <a
              href={primaryPlatform.url}
              onClick={() => handleDownloadClick(primaryPlatform.id, primaryPlatform.filename)}
              className="btn-tactile inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-lg shadow-slate-900/15 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>
                Download for {primaryPlatform.label} ({primaryPlatform.ext})
              </span>
            </a>

            <a
              href="#downloads"
              onClick={() => playClickSound('click')}
              className="btn-tactile inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-semibold bg-white/85 backdrop-blur-md hover:bg-slate-50 text-slate-800 border border-slate-200 shadow-sm whitespace-nowrap"
            >
              <Monitor className="w-4 h-4 text-slate-500" />
              <span>All Platforms</span>
            </a>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              onClick={() => playClickSound('soft')}
              className="btn-tactile inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100/70 whitespace-nowrap"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Dynamic animated telemetry pill */}
          <div className="pt-2 flex justify-center">
            <div className="inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-white/80 backdrop-blur-md border border-slate-200/80 shadow-sm text-xs text-slate-600 transition-all duration-500">
              <Cpu className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
              <span className="font-medium text-slate-500">
                {LIVE_PREVIEW_METRICS[activeMetricIdx].label}:
              </span>
              <span className="font-semibold text-slate-900 transition-opacity duration-300">
                {LIVE_PREVIEW_METRICS[activeMetricIdx].value}
              </span>
            </div>
          </div>

          {/* Attribution Pill */}
          <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500 pt-1">
            <span>
              Owner: <strong className="text-slate-800 font-semibold">Satyam Chaurasia</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span>
              Built &amp; Coded by <strong className="text-slate-800 font-semibold">Shiva</strong>
            </span>
          </div>
        </section>

        {/* Scroll-Animated Glassmorphism Desktop Showcase */}
        <Reveal variant="scale" delay={80} as="section">
          <div className="rounded-3xl bg-white/75 backdrop-blur-xl border border-slate-200/90 p-6 sm:p-9 shadow-xl shadow-slate-200/40">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
              <div className="lg:col-span-7 space-y-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                  Zero-Command Desktop Experience
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Install once. Double-click and work.
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Every native installer packages the pre-built React workspace in default Light
                  Mode alongside the FastAPI server and automatic SQLite migrations—no terminal
                  commands, Node.js, or Python setup required.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700 pt-1">
                  {[
                    'Opens straight into crisp Light Mode',
                    'Full Create, Edit & Delete control',
                    'Private local DB in ~/.finai/finai.db',
                    'Signed sessions & rate-limited auth',
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 animate-float">
                <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-xl shadow-slate-200/60 p-5 space-y-4 hover-lift">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <Laptop className="w-4 h-4 text-indigo-600" />
                      <span className="text-xs font-semibold text-slate-900">
                        Detected OS: {PLATFORM_DOWNLOADS[detectedOs].label}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Desktop App
                    </span>
                  </div>
                  <div className="space-y-2 text-xs font-mono text-slate-600 bg-slate-50/90 rounded-xl p-3.5 border border-slate-100">
                    <p className="text-slate-900 font-semibold">Launch {primaryPlatform.filename}</p>
                    <p>→ Generating unique 48-byte JWT secret</p>
                    <p>→ Locking ~/.finai/finai.db (local SQLite)</p>
                    <p className="text-emerald-600">✓ Desktop Light Window Ready</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Native Downloads Grid */}
        <section id="downloads" className="space-y-7">
          <Reveal variant="up" className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Native Software for Every Platform
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Select your operating system to download the standalone installer with everything
              bundled inside.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {Object.values(PLATFORM_DOWNLOADS).map((plat, idx) => {
              const isDetected = plat.id === selectedOs;
              return (
                <Reveal key={plat.id} variant="up" delay={idx * 90}>
                  <div
                    onClick={() => handleSelectOs(plat.id)}
                    className={`h-full cursor-pointer rounded-2xl p-6 border transition-all duration-300 hover-lift ${
                      isDetected
                        ? 'bg-white border-slate-900 shadow-lg shadow-slate-200/70 ring-1 ring-slate-900/10'
                        : 'bg-white/85 backdrop-blur-md border-slate-200 hover:border-slate-300 shadow-sm'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {plat.label}
                      </span>
                      <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                        {plat.ext}
                      </span>
                    </div>

                    <h3 className="text-lg font-bold text-slate-900 mb-1">{plat.filename}</h3>
                    <p className="text-xs text-slate-500 mb-5">{plat.subtitle}</p>

                    <div className="space-y-2">
                      <a
                        href={plat.url}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownloadClick(plat.id, plat.filename);
                        }}
                        className="btn-tactile w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download {plat.ext}</span>
                      </a>

                      {plat.altUrl && (
                        <a
                          href={plat.altUrl}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadClick(plat.id, plat.altFilename);
                          }}
                          className="btn-tactile w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-medium bg-slate-100 hover:bg-slate-200/70 text-slate-700"
                        >
                          <Package className="w-3.5 h-3.5" />
                          <span>Alternative: {plat.altFilename}</span>
                        </a>
                      )}
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>

          {/* Universal Source / Script Package */}
          <Reveal variant="up" delay={140}>
            <div className="rounded-2xl bg-slate-50/90 backdrop-blur-md border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover-lift">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-900">
                  Universal Cross-Platform Bundle (.zip)
                </p>
                <p className="text-xs text-slate-500">
                  Includes dist/, backend/, launch.py, start_finai.bat, and start_finai.sh served
                  over HTTPS.
                </p>
              </div>
              <a
                href={PACKAGE_ZIP_URL}
                download="FinAI-CrossPlatform-Package.zip"
                onClick={() => handleDownloadClick('bundle', 'FinAI-CrossPlatform-Package.zip')}
                className="btn-tactile inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 shadow-sm whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span>Download Universal .zip</span>
              </a>
            </div>
          </Reveal>
        </section>

        {/* Dedicated Transaction Security Architecture Section */}
        <section id="security" className="space-y-7">
          <Reveal variant="up" className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-3 py-1 rounded-full">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Financial-Grade Security</span>
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Hardened for Real Financial Transactions
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Built with layered cryptographic protection, strict perimeter headers, and isolated
              on-device storage so your accounting stays yours.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {SECURITY_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              return (
                <Reveal
                  key={pillar.title}
                  variant={idx % 2 === 0 ? 'left' : 'right'}
                  delay={idx * 80}
                >
                  <div className="h-full rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/90 p-6 space-y-3 shadow-sm hover-lift">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 rounded-full">
                        {pillar.badge}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{pillar.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{pillar.desc}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* Minimal Features Grid */}
        <section id="features" className="space-y-8">
          <Reveal variant="up" className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Everything You Need, Nothing Extra
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Clean Swiss minimalism backed by real SQLite accounting, fluid animations, and Gemini
              intelligence.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {features.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <Reveal key={feat.title} variant="up" delay={idx * 65}>
                  <div className="h-full rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/90 p-6 space-y-3 shadow-sm hover-lift">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-800">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{feat.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{feat.desc}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* Quick Start Section */}
        <Reveal variant="up" delay={80} as="section" id="setup">
          <div className="rounded-3xl bg-white/90 backdrop-blur-md border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Quick Start for {primaryPlatform.label}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{primaryPlatform.subtitle}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.values(PLATFORM_DOWNLOADS).map((plat) => (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={() => handleSelectOs(plat.id)}
                    className={`btn-tactile px-3 py-1.5 rounded-xl text-xs font-semibold ${
                      selectedOs === plat.id
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {plat.label} ({plat.ext})
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <ol className="space-y-2.5 text-xs text-slate-700 list-decimal list-inside">
                {primaryPlatform.steps.map((step) => (
                  <li key={step} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>

              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 min-w-0">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-slate-500" />
                    <span>Optional Terminal Launch</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('setup', primaryPlatform.command)}
                    className="btn-tactile text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
                  >
                    {copiedId === 'setup' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === 'setup' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="text-[11px] font-mono text-slate-800 bg-white p-3 rounded-xl border border-slate-200 overflow-x-auto whitespace-pre-wrap">
                  {primaryPlatform.command}
                </pre>
              </div>
            </div>
          </div>
        </Reveal>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="relative z-10 border-t border-slate-200 bg-white/90 backdrop-blur-md py-8 px-4 text-center text-xs text-slate-500">
        <p>
          FinAI • Project Owner: <strong className="text-slate-800">Satyam Chaurasia</strong> •
          Main Developer, Builder &amp; Provider: <strong className="text-slate-800">Shiva</strong>
        </p>
      </footer>
    </div>
  );
};
