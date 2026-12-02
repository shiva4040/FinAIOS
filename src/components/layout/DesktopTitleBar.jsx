import React from 'react';
import { Maximize2, Minimize2, Minus, Square, X } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { OS_PROFILES } from '../../utils/systemProfile';

export const DesktopTitleBar = () => {
  const {
    isDesktopApp,
    systemProfile,
    effectiveSkin,
    systemPrefs,
    isFullscreen,
    toggleFullscreen,
    minimizeWindow,
    toggleMaximizeWindow,
    closeWindow,
  } = useTheme();

  // Only render the custom desktop borderless bar on Windows, macOS, and Linux desktop windows
  if (!isDesktopApp || systemProfile.os === 'android' || systemProfile.os === 'ios') {
    return null;
  }

  const skinMeta = OS_PROFILES[effectiveSkin] || OS_PROFILES.windows;
  const isMac = effectiveSkin === 'macos';
  const isLinux = effectiveSkin === 'linux';

  return (
    <div
      className={`pywebview-drag-region sticky top-0 z-50 h-8 w-full flex items-center justify-between px-3 select-none border-b text-[11px] backdrop-blur-xl transition-colors ${
        isMac
          ? 'bg-white/75 dark:bg-slate-950/75 border-slate-200/70 dark:border-white/10'
          : isLinux
            ? 'bg-slate-100/90 dark:bg-slate-900/90 border-slate-200 dark:border-white/10'
            : 'bg-white/85 dark:bg-slate-950/85 border-slate-200/80 dark:border-white/10'
      }`}
    >
      {/* Left slot: macOS traffic lights OR Windows/Linux brand badge */}
      {isMac ? (
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={closeWindow}
            title="Close Window"
            aria-label="Close"
            className="w-3 h-3 rounded-full bg-rose-500 hover:bg-rose-400 ring-1 ring-black/15 transition-transform active:scale-90"
          />
          <button
            type="button"
            onClick={minimizeWindow}
            title="Minimize Window"
            aria-label="Minimize"
            className="w-3 h-3 rounded-full bg-amber-400 hover:bg-amber-300 ring-1 ring-black/15 transition-transform active:scale-90"
          />
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (⌃⌘F)' : 'Enter Fullscreen (⌃⌘F)'}
            aria-label="Toggle Fullscreen"
            className="w-3 h-3 rounded-full bg-emerald-500 hover:bg-emerald-400 ring-1 ring-black/15 transition-transform active:scale-90"
          />
        </div>
      ) : (
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-semibold tracking-tight">
          <img src="/favicon.svg" alt="" className="w-4 h-4 rounded" />
          <span>FinAIOS</span>
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300">
            {systemProfile.platform_label}
            {systemPrefs.frameless ? ' · Borderless' : ''}
          </span>
        </div>
      )}

      {/* Center slot */}
      <div className="hidden sm:flex items-center gap-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
        {isMac && (
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            FinAIOS · {systemProfile.platform_label}
          </span>
        )}
        <span>{skinMeta.skinName}</span>
        {isFullscreen && (
          <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
            Fullscreen
          </span>
        )}
      </div>

      {/* Right slot: Fullscreen action (all desktop OS) + Windows/Linux window buttons */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={toggleFullscreen}
          title={`Toggle Fullscreen (${skinMeta.fullscreenShortcut})`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors"
        >
          {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          <span className="hidden md:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
        </button>

        {!isMac && (
          <>
            <button
              type="button"
              onClick={minimizeWindow}
              title="Minimize"
              aria-label="Minimize"
              className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={toggleMaximizeWindow}
              title="Maximize / Restore"
              aria-label="Maximize"
              className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors"
            >
              <Square className="w-2.5 h-2.5" />
            </button>
            <button
              type="button"
              onClick={closeWindow}
              title="Close FinAIOS"
              aria-label="Close"
              className={`p-1.5 transition-colors ${
                isLinux
                  ? 'rounded-full text-slate-600 dark:text-slate-300 hover:bg-rose-500 hover:text-white'
                  : 'rounded text-slate-600 dark:text-slate-300 hover:bg-[#e81123] hover:text-white'
              }`}
            >
              <X className="w-3 h-3" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
