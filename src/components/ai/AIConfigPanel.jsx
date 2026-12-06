import React, { useState, useEffect, useCallback } from 'react';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Trash2,
  Sparkles,
  Zap,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from 'lucide-react';
import { assistantApi } from '../../api/assistant';
import { useToast } from '../../context/ToastContext';
import { Button } from '../common/Button';
import { Input, Select } from '../common/Input';
import { Badge } from '../common/Badge';
import { playClickSound } from '../../utils/sound';

/**
 * Shared BYOK (Bring Your Own Key) configuration panel allowing any user
 * to paste, test, save, and clear their own Gemini or OpenAI API key for chatbots.
 */
export function AIConfigPanel({ onConfigChange, compact = false }) {
  const { showToast } = useToast();
  const [config, setConfig] = useState(null);
  const [provider, setProvider] = useState('auto');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [showGuide, setShowGuide] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const data = await assistantApi.getConfig();
      setConfig(data);
      setProvider(data.preferred_provider || 'auto');
      setModelInput(data.model || '');
      if (data.trial_exhausted) {
        setShowGuide(true);
      }
      if (onConfigChange) onConfigChange(data);
    } catch {
      // ignore initial load failures when unauthenticated
    } finally {
      setLoading(false);
    }
  }, [onConfigChange]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setTestResult(null);
    try {
      const payload = {
        provider,
        model: modelInput.trim() || null,
      };
      if (apiKeyInput.trim()) {
        payload.api_key = apiKeyInput.trim();
      }
      const updated = await assistantApi.updateConfig(payload);
      setConfig(updated);
      setApiKeyInput('');
      if (onConfigChange) onConfigChange(updated);
      playClickSound('confirm');
      showToast({
        title: 'AI Chatbot Updated',
        message: updated.configured
          ? `Connected via ${updated.provider.toUpperCase()} (${updated.masked_key || 'saved'}).`
          : 'Preferences saved (using local deterministic SQL copilot).',
        type: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Failed to Save Key',
        message: err?.message || 'Unable to save API configuration.',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    playClickSound('click');
    setTesting(true);
    setTestResult(null);
    try {
      const res = await assistantApi.testConfig({
        provider,
        api_key: apiKeyInput.trim() || null,
        model: modelInput.trim() || null,
      });
      setTestResult(res);
      showToast({
        title: res.ok ? 'API Key Verified' : 'Verification Failed',
        message: res.detail,
        type: res.ok ? 'success' : 'error',
      });
    } catch (err) {
      setTestResult({ ok: false, detail: err?.message || 'Test request failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleClear = async () => {
    playClickSound('click');
    setSaving(true);
    setTestResult(null);
    try {
      const updated = await assistantApi.clearConfig();
      setConfig(updated);
      setApiKeyInput('');
      setProvider('auto');
      setModelInput(updated.model || '');
      if (onConfigChange) onConfigChange(updated);
      showToast({
        title: 'Personal API Key Removed',
        message: 'Reverted to default engine configuration.',
        type: 'info',
      });
    } catch (err) {
      showToast({
        title: 'Clear Failed',
        message: err?.message || 'Unable to remove saved API key.',
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !config) {
    return (
      <div className="p-4 text-xs text-slate-400">Loading AI chatbot API settings...</div>
    );
  }

  return (
    <form onSubmit={handleSave} className={compact ? 'space-y-4' : 'space-y-6 max-w-2xl'}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center text-indigo-500 dark:text-indigo-400 shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
              AI Chatbot API Key (Bring Your Own Key)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste your Google Gemini (`AIza...`) or OpenAI (`sk-...`) API key. Stored encrypted in your local database.
            </p>
          </div>
        </div>

        {config && (
          <Badge variant={config.configured ? 'income' : 'neutral'} size="sm" className="self-start sm:self-center">
            {config.configured
              ? `${config.provider.toUpperCase()} • ${config.source === 'user' ? 'Personal Key' : config.plan_label || 'Starter'}`
              : 'Local SQL Engine'}
          </Badge>
        )}
      </div>

      {config && config.source !== 'user' && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-2 ${
            config.trial_exhausted
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
              : 'bg-indigo-500/10 border-indigo-500/25 text-slate-700 dark:text-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              {config.trial_exhausted
                ? 'AI Token Allowance Reached'
                : `${config.plan_label || 'Starter'} Token Balance`}
            </span>
            <span className="font-mono font-semibold">
              {(config.free_tokens_used ?? 0).toLocaleString()} used •{' '}
              {(config.free_tokens_remaining ?? 0).toLocaleString()} / {(config.free_tokens_limit ?? 10000).toLocaleString()} left
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                config.trial_exhausted ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{
                width: `${Math.min(
                  100,
                  Math.max(
                    0,
                    ((config.free_tokens_remaining ?? 0) / Math.max(1, config.free_tokens_limit ?? 10000)) * 100
                  )
                )}%`,
              }}
            />
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {config.trial_exhausted
              ? 'Your included tokens are used up. Paste your own free Gemini or OpenAI API key below, or switch to Silver / Gold in Settings.'
              : 'Every chat consumes tokens from your workspace allowance. Paste your own personal Gemini or OpenAI API key below anytime for unlimited usage.'}
          </p>
        </div>
      )}

      {config?.masked_key && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Active Key ({config.provider.toUpperCase()}):{' '}
              <code className="font-mono font-semibold">{config.masked_key}</code>
            </span>
          </div>
          {config.source === 'user' && (
            <button
              type="button"
              onClick={handleClear}
              disabled={saving}
              className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label="AI Provider"
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
          options={[
            { value: 'auto', label: 'Auto-Detect (AIza -> Gemini, sk -> OpenAI)' },
            { value: 'gemini', label: 'Google Gemini' },
            { value: 'openai', label: 'OpenAI' },
          ]}
        />
        <Input
          label="Model Override (Optional)"
          placeholder={provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash-lite'}
          value={modelInput}
          onChange={(e) => setModelInput(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-slate-500 dark:text-slate-400 mr-1">Quick model presets:</span>
        {(provider === 'openai'
          ? ['gpt-4o-mini', 'gpt-4.1-mini']
          : ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash']
        ).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setModelInput(preset)}
            className={`px-2 py-0.5 rounded-lg font-mono border transition-colors ${
              modelInput === preset
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-indigo-400'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      <div className="relative">
        <Input
          label="Paste Gemini or OpenAI API Key"
          type={showKey ? 'text' : 'password'}
          placeholder={config?.source === 'user' ? 'Paste new key to replace existing key' : 'AIza... or sk-...'}
          value={apiKeyInput}
          onChange={(e) => setApiKeyInput(e.target.value)}
          className="pr-10 font-mono"
        />
        <button
          type="button"
          onClick={() => setShowKey((prev) => !prev)}
          aria-label={showKey ? 'Hide API key' : 'Show API key'}
          className="absolute right-3 bottom-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>

      {testResult && (
        <div
          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs ${
            testResult.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{testResult.detail}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => setShowGuide((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>How to Create Your Own Free API Key</span>
          {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={Zap}
            isLoading={testing}
            onClick={handleTest}
          >
            Test API Key
          </Button>
          <Button type="submit" variant="primary" size="sm" icon={Sparkles} isLoading={saving}>
            Save AI Settings
          </Button>
        </div>
      </div>

      {showGuide && (
        <div className="rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3 text-xs">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Step-by-Step Guide: Create Your Personal AI API Key
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200/70 dark:border-white/10 p-3 space-y-1.5 bg-white/80 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Option A: Google Gemini (Free Tier)
                </span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Open AI Studio <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                <li>Sign in at aistudio.google.com/apikey with Google.</li>
                <li>Click Create API key and select or create a project.</li>
                <li>Copy your new key (AIza...) and paste it in the field above.</li>
                <li>Click Test API Key, then Save AI Settings for unlimited chat.</li>
              </ol>
            </div>

            <div className="rounded-lg border border-slate-200/70 dark:border-white/10 p-3 space-y-1.5 bg-white/80 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sky-700 dark:text-sky-400">
                  Option B: OpenAI API Key (sk-...)
                </span>
                <a
                  href="https://platform.openai.com/api-keys"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Open Platform <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                <li>Sign in at platform.openai.com/api-keys.</li>
                <li>Click + Create new secret key and name it FinAIOS.</li>
                <li>Copy the sk-... secret key and paste it above.</li>
                <li>Select Auto-Detect or OpenAI, click Test API Key, then Save.</li>
              </ol>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
