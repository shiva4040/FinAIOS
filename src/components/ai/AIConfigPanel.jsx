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

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const data = await assistantApi.getConfig();
      setConfig(data);
      setProvider(data.preferred_provider || 'auto');
      setModelInput(data.model || '');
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
          <Badge variant={config.configured ? 'emerald' : 'slate'} size="sm" className="self-start sm:self-center">
            {config.configured
              ? `${config.provider.toUpperCase()} • ${config.source === 'user' ? 'Personal Key' : 'Env Key'}`
              : 'Local SQL Engine'}
          </Badge>
        )}
      </div>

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
          placeholder={provider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite'}
          value={modelInput}
          onChange={(e) => setModelInput(e.target.value)}
        />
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

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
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
    </form>
  );
}
