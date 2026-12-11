import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Reveal } from '../components/common/Reveal';
import { playClickSound } from '../utils/sound';
import {
  Sparkles,
  Download,
  Bot,
  Receipt,
  FileText,
  Users,
  BarChart3,
  ShieldCheck,
  ExternalLink,
  Monitor,
  Menu,
  X,
  CheckCircle2,
  Package,
  Laptop,
  Lock,
  HardDrive,
  ChevronDown,
} from 'lucide-react';

const GITHUB_REPO_URL = 'https://github.com/shiva4040/finAI';
const RELEASE_BASE = 'https://github.com/shiva4040/finAI/releases/latest/download';

function detectUserOS() {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform || ''}`.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'ios';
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
    filename: 'FinAIOS-Windows-x64.exe',
    url: `${RELEASE_BASE}/FinAIOS-Windows-x64.exe`,
    subtitle: 'Windows 10 / 11 Setup Installer (64-bit)',
    steps: [
      'Download FinAIOS-Windows-x64.exe',
      'Run the FinAIOS Setup Wizard to install Start Menu & Desktop icons',
      'Launch as a borderless fullscreen app (registered in Control Panel)',
    ],
  },
  linux: {
    id: 'linux',
    label: 'Linux',
    ext: '.deb',
    filename: 'FinAIOS-Linux-x64.deb',
    url: `${RELEASE_BASE}/FinAIOS-Linux-x64.deb`,
    altFilename: 'FinAIOS-Linux-x64.tar.gz',
    altUrl: `${RELEASE_BASE}/FinAIOS-Linux-x64.tar.gz`,
    subtitle: 'Ubuntu / Debian (.deb) & Universal (.tar.gz)',
    steps: [
      'Download FinAIOS-Linux-x64.deb or extract the .tar.gz archive',
      'Install the package cleanly and launch FinAIOS from Applications',
      'Adapts seamlessly to your Linux system theme and desktop window',
    ],
  },
  macos: {
    id: 'macos',
    label: 'macOS',
    ext: '.dmg',
    filename: 'FinAIOS-macOS.dmg',
    url: `${RELEASE_BASE}/FinAIOS-macOS.dmg`,
    subtitle: 'Apple Silicon & Intel (.dmg)',
    steps: [
      'Download FinAIOS-macOS.dmg',
      'Drag FinAIOS into your Applications folder',
      'Launch directly as a native macOS desktop app',
    ],
  },
  android: {
    id: 'android',
    label: 'Android',
    ext: '.apk',
    filename: 'FinAIOS-Android.apk',
    url: `${RELEASE_BASE}/FinAIOS-Android.apk`,
    subtitle: 'Native Kotlin Android App (Android 8.0+)',
    steps: [
      'Download FinAIOS-Android.apk on your Android device',
      'Tap to install (allow install from browser/files if prompted)',
      'Open FinAIOS offline with private SQLite ledger & BYOK AI',
    ],
  },
  ios: {
    id: 'ios',
    label: 'iOS',
    ext: '.ipa',
    filename: 'FinAIOS-iOS.ipa',
    url: `${RELEASE_BASE}/FinAIOS-iOS.ipa`,
    subtitle: 'Native Swift Package (.ipa, unsigned sideload)',
    steps: [
      'Download FinAIOS-iOS.ipa (unsigned sideload build)',
      'Sign and install on iPhone/iPad via AltStore, Sideloadly, or Xcode',
      'Run FinAIOS offline with local SQLite ledger & iOS Light/Dark UI',
    ],
  },
};

const TRUST_HIGHLIGHTS = [
  {
    icon: Lock,
    title: 'Protected Financial Ledger',
    desc: 'Every account is secured locally with encrypted credentials, isolated sessions, and automatic lock protection.',
  },
  {
    icon: HardDrive,
    title: '100% On-Device Storage',
    desc: 'All transactions, invoices, and customer records stay strictly on your own computer—never held on external servers.',
  },
];

export const LandingPage = () => {
  const [selectedOs, setSelectedOs] = useState(() => detectUserOS());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [latestVersion, setLatestVersion] = useState('v1.1.17');
  const [releaseHistory, setReleaseHistory] = useState([]);
  const [openVersionMenu, setOpenVersionMenu] = useState(null);

  useEffect(() => {
    let active = true;
    fetch('https://api.github.com/repos/shiva4040/FinAIOS/releases?per_page=6', {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (!active || !Array.isArray(list) || list.length === 0) return;
        const firstTag = String(list[0].tag_name || '1.1.17');
        setLatestVersion(firstTag.startsWith('v') ? firstTag : `v${firstTag}`);
        setReleaseHistory(list.slice(0, 6));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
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

  const features = [
    {
      icon: Receipt,
      title: 'Live Ledger & CSV Import',
      desc: 'Track income and expenses with precision categories, instant editing, and batch CSV imports.',
    },
    {
      icon: FileText,
      title: 'Invoicing & PDF Vouchers',
      desc: 'Generate clean itemized invoices with automatic tax totals, payment tracking, and PDF exports.',
    },
    {
      icon: Bot,
      title: 'BYOK AI Financial Copilot',
      desc: 'Paste your own Gemini or OpenAI API key inside Settings or Chat to query live ledger numbers.',
    },
    {
      icon: Users,
      title: 'Clients & Vendors CRM',
      desc: 'Keep complete customer and vendor histories, outstanding balances, and settled payments organized.',
    },
    {
      icon: BarChart3,
      title: 'Reports & Cash Flow Charts',
      desc: 'Interactive monthly charts and clean PDF / CSV exports ready for audits.',
    },
    {
      icon: ShieldCheck,
      title: 'Native System Integration',
      desc: 'Runs in its own desktop window with zero terminal prompts and matches your OS Light or Dark look.',
    },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 selection:bg-indigo-100 selection:text-indigo-900 overflow-x-hidden">
      {/* Minimal ambient light wash */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-44 left-1/2 -translate-x-1/2 w-[780px] h-[420px] rounded-full bg-gradient-to-tr from-indigo-100/50 via-slate-100/70 to-emerald-50/40 blur-3xl animate-pulse-subtle" />
      </div>

      {/* Minimal Translucent Sticky Navigation */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-slate-200/80 transition-all duration-300">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            onClick={() => playClickSound('soft')}
            className="flex items-center gap-2.5 shrink-0 group"
          >
            <img
              src="/favicon.svg"
              alt="FinAIOS"
              className="w-8 h-8 rounded-xl shadow-sm transition-transform duration-300 group-hover:scale-105 group-active:scale-95"
            />
            <span className="font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
              FinAIOS
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
            <a
              href="#hero"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Overview
            </a>
            <a
              href="#desktop-overview"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Native Apps
            </a>
            <a
              href="#downloads"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Downloads
            </a>
            <a
              href="#features"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Features
            </a>
            <a
              href="#privacy"
              onClick={() => playClickSound('soft')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Privacy
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={primaryPlatform.url}
              onClick={() => handleDownloadClick(primaryPlatform.id, primaryPlatform.filename)}
              className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-sm whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download {primaryPlatform.ext}</span>
            </a>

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
              href="#hero"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Overview
            </a>
            <a
              href="#desktop-overview"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Native Apps
            </a>
            <a
              href="#downloads"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Downloads (.exe / .deb / .dmg / .apk / .ipa)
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
              href="#privacy"
              onClick={() => {
                playClickSound('soft');
                setMobileMenuOpen(false);
              }}
              className="py-1.5"
            >
              Privacy
            </a>
          </div>
        )}
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-20 sm:pb-28 space-y-24 sm:space-y-32">
        {/* Clean Minimal Hero Section */}
        <section
          id="hero"
          className="min-h-[calc(100vh-5rem)] flex flex-col justify-center items-center text-center max-w-3xl mx-auto space-y-6 py-12 sm:py-16 animate-fade-up"
        >
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-slate-900 leading-[1.08]">
            Simple, private desktop financial software.
          </h1>

          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto">
            Manage ledgers, invoices, clients, and AI insights in a dedicated desktop app that
            blends into your system and keeps your database on your computer.
          </p>

          {/* Primary Download & Action Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
            <div className="relative inline-flex items-stretch">
              <a
                href={primaryPlatform.url}
                onClick={() => handleDownloadClick(primaryPlatform.id, primaryPlatform.filename)}
                className={`btn-tactile inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white shadow-lg shadow-slate-900/15 whitespace-nowrap ${
                  releaseHistory.length > 0 ? 'rounded-l-2xl' : 'rounded-2xl'
                }`}
              >
                <Download className="w-4 h-4" />
                <span>
                  Download for {primaryPlatform.label} ({primaryPlatform.ext})
                </span>
              </a>
              {releaseHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setOpenVersionMenu((prev) => (prev === 'hero' ? null : 'hero'))
                  }
                  aria-label="Choose version"
                  title="Choose version"
                  className="px-2.5 py-3.5 rounded-r-2xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border-l border-white/15 shadow-lg shadow-slate-900/15 transition-colors"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              )}
              {openVersionMenu === 'hero' && releaseHistory.length > 0 && (
                <div className="absolute left-0 top-full mt-2 w-60 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 z-50 text-left">
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Select Version ({primaryPlatform.ext})
                  </div>
                  {releaseHistory.map((rel) => {
                    const tag = rel.tag_name || '';
                    const asset = (rel.assets || []).find((a) => a.name === primaryPlatform.filename);
                    const href = asset?.browser_download_url || rel.html_url;
                    const dateLabel = rel.published_at
                      ? new Date(rel.published_at).toLocaleDateString()
                      : '';
                    return (
                      <a
                        key={rel.id || tag}
                        href={href}
                        onClick={() => {
                          setOpenVersionMenu(null);
                          handleDownloadClick(primaryPlatform.id, primaryPlatform.filename);
                        }}
                        className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 text-slate-700"
                      >
                        <span className="font-mono font-semibold text-slate-900">{tag}</span>
                        <span className="text-[10px] text-slate-400">{dateLabel}</span>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>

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

          {releaseHistory.length > 0 && (
            <div className="rounded-2xl bg-white/80 backdrop-blur-md border border-slate-200/90 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">All Release Versions</h3>
                <span className="text-[11px] text-slate-500">Direct installer links by version</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {releaseHistory.map((rel) => {
                  const tag = rel.tag_name || '';
                  const asset = (rel.assets || []).find((a) => a.name === primaryPlatform.filename);
                  const href = asset?.browser_download_url || rel.html_url;
                  const dateLabel = rel.published_at
                    ? new Date(rel.published_at).toLocaleDateString()
                    : '';
                  return (
                    <a
                      key={rel.id || tag}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200/80 hover:border-indigo-300 transition-colors text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900">{tag}</span>
                        {dateLabel && (
                          <span className="block text-[10px] text-slate-500">{dateLabel}</span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 shrink-0">
                        <Download className="w-3 h-3" />
                        {primaryPlatform.ext}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Native Desktop Software Overview */}
        <Reveal variant="scale" delay={60} as="section" className="scroll-mt-24">
          <div
            id="desktop-overview"
            className="rounded-3xl bg-white/75 backdrop-blur-xl border border-slate-200/90 p-6 sm:p-9 shadow-xl shadow-slate-200/40"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
              <div className="lg:col-span-7 space-y-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                  Native Desktop Application
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Opens as real software. Zero commands.
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Double-click FinAIOS after installing to launch directly in its own native desktop
                  window—no terminal windows, no browser tabs, and automatic syncing with your
                  operating system theme.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700 pt-1">
                  {[
                    'Native OS window with zero console',
                    'Adapts cleanly to system Light / Dark UI',
                    'Full Create, Edit & Delete ledger control',
                    'Paste your own Gemini or OpenAI API key',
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
                        FinAIOS for {PLATFORM_DOWNLOADS[detectedOs].label}
                      </span>
                    </div>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {detectedOs === 'android' || detectedOs === 'ios' ? 'Mobile App' : 'Desktop App'}
                    </span>
                  </div>
                  <ol className="space-y-2 text-xs text-slate-600 list-decimal list-inside">
                    {primaryPlatform.steps.map((step) => (
                      <li key={step} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Native Downloads Grid */}
        <section id="downloads" className="space-y-7">
          <Reveal variant="up" className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 flex items-center justify-center gap-2.5 flex-wrap">
              <span>Download FinAIOS</span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {latestVersion}
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Choose your operating system for native desktop or mobile installation.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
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
                      <div className="relative flex items-stretch w-full">
                        <a
                          href={plat.url}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadClick(plat.id, plat.filename);
                          }}
                          className={`btn-tactile flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white ${
                            releaseHistory.length > 0 ? 'rounded-l-xl' : 'rounded-xl'
                          }`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download {plat.ext}</span>
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-white/15 text-indigo-200">
                            {latestVersion}
                          </span>
                        </a>
                        {releaseHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenVersionMenu((prev) => (prev === plat.id ? null : plat.id));
                            }}
                            aria-label={`Choose ${plat.label} version`}
                            title="Choose version"
                            className="px-2.5 py-2.5 rounded-r-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border-l border-white/15 transition-colors"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {openVersionMenu === plat.id && releaseHistory.length > 0 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-full mt-1.5 w-56 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5 z-50 text-left"
                          >
                            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              {plat.label} Versions
                            </div>
                            {releaseHistory.map((rel) => {
                              const tag = rel.tag_name || '';
                              const asset = (rel.assets || []).find((a) => a.name === plat.filename);
                              const href = asset?.browser_download_url || rel.html_url;
                              const dateLabel = rel.published_at
                                ? new Date(rel.published_at).toLocaleDateString()
                                : '';
                              return (
                                <a
                                  key={rel.id || tag}
                                  href={href}
                                  onClick={() => {
                                    setOpenVersionMenu(null);
                                    handleDownloadClick(plat.id, plat.filename);
                                  }}
                                  className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-slate-50 text-slate-700"
                                >
                                  <span className="font-mono font-semibold text-slate-900">{tag}</span>
                                  <span className="text-[10px] text-slate-400">{dateLabel}</span>
                                </a>
                              );
                            })}
                          </div>
                        )}
                      </div>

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
        </section>

        {/* Minimal Features Grid */}
        <section id="features" className="space-y-8">
          <Reveal variant="up" className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Built for Everyday Clarity
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Essential accounting, invoicing, and AI insights with minimal visual noise.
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

          {releaseHistory.length > 0 && (
            <div className="rounded-2xl bg-white/80 backdrop-blur-md border border-slate-200/90 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">All Release Versions</h3>
                <span className="text-[11px] text-slate-500">Direct installer links by version</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {releaseHistory.map((rel) => {
                  const tag = rel.tag_name || '';
                  const asset = (rel.assets || []).find((a) => a.name === primaryPlatform.filename);
                  const href = asset?.browser_download_url || rel.html_url;
                  const dateLabel = rel.published_at
                    ? new Date(rel.published_at).toLocaleDateString()
                    : '';
                  return (
                    <a
                      key={rel.id || tag}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200/80 hover:border-indigo-300 transition-colors text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900">{tag}</span>
                        {dateLabel && (
                          <span className="block text-[10px] text-slate-500">{dateLabel}</span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 shrink-0">
                        <Download className="w-3 h-3" />
                        {primaryPlatform.ext}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Concise Privacy & Security Overview */}
        <section id="privacy" className="space-y-7">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {TRUST_HIGHLIGHTS.map((pillar, idx) => {
              const Icon = pillar.icon;
              return (
                <Reveal
                  key={pillar.title}
                  variant={idx % 2 === 0 ? 'left' : 'right'}
                  delay={idx * 80}
                >
                  <div className="h-full rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/90 p-6 space-y-3 shadow-sm hover-lift">
                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{pillar.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{pillar.desc}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>

          {releaseHistory.length > 0 && (
            <div className="rounded-2xl bg-white/80 backdrop-blur-md border border-slate-200/90 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">All Release Versions</h3>
                <span className="text-[11px] text-slate-500">Direct installer links by version</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {releaseHistory.map((rel) => {
                  const tag = rel.tag_name || '';
                  const asset = (rel.assets || []).find((a) => a.name === primaryPlatform.filename);
                  const href = asset?.browser_download_url || rel.html_url;
                  const dateLabel = rel.published_at
                    ? new Date(rel.published_at).toLocaleDateString()
                    : '';
                  return (
                    <a
                      key={rel.id || tag}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200/80 hover:border-indigo-300 transition-colors text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900">{tag}</span>
                        {dateLabel && (
                          <span className="block text-[10px] text-slate-500">{dateLabel}</span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 shrink-0">
                        <Download className="w-3 h-3" />
                        {primaryPlatform.ext}
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="relative z-10 border-t border-slate-200 bg-white/90 backdrop-blur-md py-8 px-4 text-center text-xs text-slate-500">
        <p>
          FinAIOS • Built by <strong className="text-slate-800">Shiva</strong>
        </p>
      </footer>
    </div>
  );
};
