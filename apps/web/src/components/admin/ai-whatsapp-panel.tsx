'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin-api';

interface AiModelRow {
  id: string;
  provider: string;
  modelId: string;
  baseUrl?: string | null;
  hasApiKey: boolean;
  priority: number;
  dailyRequestLimit?: number | null;
  timeoutMs?: number;
  isFreeTier?: boolean;
  isLocal?: boolean;
  allowPersonalData: boolean;
  isEnabled: boolean;
}

interface WaConfigItem {
  id?: string;
  provider: 'SANDBOX' | 'OPENWA' | 'CLOUD_API';
  environment: 'TEST' | 'PRODUCTION';
  baseUrl?: string | null;
  sessionId?: string | null;
  phoneNumberId?: string | null;
  businessAccountId?: string | null;
  hasApiKey?: boolean;
  hasWebhookSecret?: boolean;
  isActive?: boolean;
}

interface WaConfigData {
  active: WaConfigItem;
  configs?: WaConfigItem[];
  testRecipients: { id: string; phoneE164: string; label?: string | null; createdAt: string }[];
}

interface WaMessageRow {
  id: string;
  phoneE164: string;
  templateKey: string;
  providerConfigId?: string;
  status: string;
  errorCode?: string | null;
  createdAt: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  GEMINI_FREE: 'Google Gemini (Free Tier)',
  GROQ_FREE: 'Groq Vision (Free Tier)',
  OPENROUTER_FREE: 'OpenRouter Vision (Free Tier)',
  OLLAMA_LOCAL: 'Ollama Local Vision (100% Free / Self-Hosted)',
};

export function AdminAiWhatsAppPanel() {
  const [models, setModels] = useState<AiModelRow[]>([]);
  const [wa, setWa] = useState<WaConfigData | null>(null);
  const [messages, setMessages] = useState<WaMessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Per-model editable drafts
  const [drafts, setDrafts] = useState<Record<string, Partial<AiModelRow> & { apiKey?: string }>>({});
  const [testingModelId, setTestingModelId] = useState<string | null>(null);

  // WhatsApp form state
  const [waProvider, setWaProvider] = useState<'SANDBOX' | 'OPENWA' | 'CLOUD_API'>('SANDBOX');
  const [waEnv, setWaEnv] = useState<'TEST' | 'PRODUCTION'>('TEST');
  const [waBaseUrl, setWaBaseUrl] = useState('');
  const [waSessionId, setWaSessionId] = useState('evlentia-test');
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waBizId, setWaBizId] = useState('');
  const [waApiKey, setWaApiKey] = useState('');
  const [waWebhookSecret, setWaWebhookSecret] = useState('');
  const [savingWa, setSavingWa] = useState(false);

  // OpenWA allowlist & test send
  const [newRecipientPhone, setNewRecipientPhone] = useState('');
  const [newRecipientLabel, setNewRecipientLabel] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const [testText, setTestText] = useState('Evlentia WhatsApp test message — connection verified!');
  const [sendingTest, setSendingTest] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, waRes, msgRes] = await Promise.all([
        adminFetch<AiModelRow[] | { items: AiModelRow[] }>('/admin/ai-models'),
        adminFetch<WaConfigData>('/admin/whatsapp/config'),
        adminFetch<WaMessageRow[] | { items: WaMessageRow[] }>('/admin/whatsapp/messages?limit=30'),
      ]);
      const modelList = Array.isArray(mRes) ? mRes : (mRes?.items ?? []);
      const msgList = Array.isArray(msgRes) ? msgRes : (msgRes?.items ?? []);
      setModels(modelList);
      setWa(waRes);
      setMessages(msgList);

      const c = waRes?.active;
      if (c) {
        setWaProvider(c.provider ?? 'SANDBOX');
        setWaEnv(c.environment ?? 'TEST');
        setWaBaseUrl(c.baseUrl ?? '');
        setWaSessionId(c.sessionId ?? 'evlentia-test');
        setWaPhoneId(c.phoneNumberId ?? '');
        setWaBizId(c.businessAccountId ?? '');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load AI & WhatsApp configuration');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateDraft = (id: string, patch: Record<string, any>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), ...patch } }));
  };

  const saveModel = async (m: AiModelRow) => {
    const d = drafts[m.id] ?? {};
    setError(null);
    setNotice(null);
    try {
      await adminFetch(`/admin/ai-models/${m.id}`, {
        method: 'PATCH',
        json: {
          modelId: d.modelId ?? m.modelId,
          baseUrl: d.baseUrl !== undefined ? d.baseUrl : m.baseUrl,
          priority: d.priority !== undefined ? Number(d.priority) : m.priority,
          dailyRequestLimit:
            d.dailyRequestLimit !== undefined
              ? d.dailyRequestLimit === null
                ? null
                : Number(d.dailyRequestLimit)
              : m.dailyRequestLimit,
          allowPersonalData: d.allowPersonalData !== undefined ? d.allowPersonalData : m.allowPersonalData,
          isEnabled: d.isEnabled !== undefined ? d.isEnabled : m.isEnabled,
          ...(d.apiKey !== undefined && d.apiKey.trim() ? { apiKey: d.apiKey.trim() } : {}),
        },
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      setNotice(`Saved ${PROVIDER_LABELS[m.provider] ?? m.provider} configuration.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save AI model');
    }
  };

  const testModel = async (m: AiModelRow) => {
    setTestingModelId(m.id);
    setError(null);
    setNotice(null);
    try {
      const res = await adminFetch<{ ok: boolean; latencyMs?: number; error?: string; message?: string }>(
        `/admin/ai-models/${m.id}/test`,
        { method: 'POST' },
      );
      if (res.ok) {
        setNotice(`${PROVIDER_LABELS[m.provider] ?? m.provider} responded OK (${res.latencyMs ?? 0}ms).`);
      } else {
        setError(`${PROVIDER_LABELS[m.provider] ?? m.provider} test failed: ${res.error ?? res.message ?? 'Unknown error'}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Model test failed');
    } finally {
      setTestingModelId(null);
    }
  };

  const saveWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWa(true);
    setError(null);
    setNotice(null);
    try {
      await adminFetch('/admin/whatsapp/config', {
        method: 'PUT',
        json: {
          provider: waProvider,
          environment: waEnv,
          baseUrl: waBaseUrl.trim() || null,
          sessionId: waSessionId.trim() || null,
          phoneNumberId: waPhoneId.trim() || null,
          businessAccountId: waBizId.trim() || null,
          ...(waApiKey.trim() ? { apiKey: waApiKey.trim() } : {}),
          ...(waWebhookSecret.trim() ? { webhookSecret: waWebhookSecret.trim() } : {}),
        },
      });
      setWaApiKey('');
      setWaWebhookSecret('');
      setNotice(`WhatsApp configuration saved (${waProvider} / ${waEnv}).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save WhatsApp config');
    } finally {
      setSavingWa(false);
    }
  };

  const addRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRecipientPhone.trim()) return;
    setError(null);
    try {
      await adminFetch('/admin/whatsapp/test-recipients', {
        method: 'POST',
        json: { phoneE164: newRecipientPhone.trim(), label: newRecipientLabel.trim() || undefined },
      });
      setNewRecipientPhone('');
      setNewRecipientLabel('');
      setNotice('Test recipient added to OpenWA allowlist.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to add recipient');
    }
  };

  const removeRecipient = async (phone: string) => {
    setError(null);
    try {
      await adminFetch(`/admin/whatsapp/test-recipients/${encodeURIComponent(phone)}`, {
        method: 'DELETE',
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to remove recipient');
    }
  };

  const sendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) return;
    setSendingTest(true);
    setError(null);
    setNotice(null);
    try {
      const normalized = testPhone.trim().startsWith('+')
        ? testPhone.trim()
        : testPhone.trim().startsWith('00')
          ? `+${testPhone.trim().slice(2)}`
          : `+${testPhone.trim()}`;
      const res = await adminFetch<any>('/admin/whatsapp/test', {
        method: 'POST',
        json: { phoneE164: normalized, text: testText.trim() },
      });
      const providerName = wa?.active?.provider ?? waProvider;
      if (res.status === 'FAILED') {
        setError(`WhatsApp test failed (${providerName}): ${res.errorCode ?? 'Check provider credentials'}`);
      } else {
        setNotice(`WhatsApp test message status: ${res.status} (${providerName}).`);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to send test WhatsApp message');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return <div className="py-8 text-center text-sm text-[var(--muted)]">Loading AI &amp; WhatsApp settings...</div>;
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          ✓ {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* SECTION A: FREE-TIER AI SLIP SCANNING MODELS */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold">Free-Tier AI Models — Payment Slip Vision Scanning</h2>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Configure zero-cost AI vision providers (Google Gemini Free, Groq Free, OpenRouter Free, or local Ollama). Models are tried in priority order with automatic failover. AI assists organizers by highlighting matches/mismatches and never auto-approves tickets.
          </p>
        </div>

        <div className="space-y-3">
          {models.map((m) => {
            const d = drafts[m.id] ?? {};
            const isEnabled = d.isEnabled !== undefined ? d.isEnabled : m.isEnabled;
            const allowPii = d.allowPersonalData !== undefined ? d.allowPersonalData : m.allowPersonalData;
            const displayName = PROVIDER_LABELS[m.provider] ?? m.provider;
            return (
              <div
                key={m.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-sm">{displayName}</span>
                    <span className="ml-2 rounded bg-[var(--surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                      {m.provider}
                    </span>
                    <span className="ml-2 text-[11px] text-[var(--muted)]">
                      Limit: {m.dailyRequestLimit ? `${m.dailyRequestLimit}/day` : 'Unlimited (local)'}
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(isEnabled)}
                      onChange={(e) => updateDraft(m.id, { isEnabled: e.target.checked })}
                      className="h-4 w-4 accent-[#0A6CF0]"
                    />
                    Enabled
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[10px] text-[var(--muted)] mb-1">Model ID</label>
                    <input
                      value={d.modelId ?? m.modelId}
                      onChange={(e) => updateDraft(m.id, { modelId: e.target.value })}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--muted)] mb-1">Endpoint Base URL</label>
                    <input
                      value={d.baseUrl !== undefined ? (d.baseUrl ?? '') : (m.baseUrl ?? '')}
                      onChange={(e) => updateDraft(m.id, { baseUrl: e.target.value })}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--muted)] mb-1">
                      API Key {m.hasApiKey ? '(saved — leave blank to keep)' : '(not set)'}
                    </label>
                    <input
                      type="password"
                      value={d.apiKey ?? ''}
                      onChange={(e) => updateDraft(m.id, { apiKey: e.target.value })}
                      placeholder={m.provider === 'OLLAMA_LOCAL' ? 'Not required for Ollama' : 'Enter API key...'}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[var(--muted)] mb-1">Priority</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={d.priority ?? m.priority}
                        onChange={(e) => updateDraft(m.id, { priority: Number(e.target.value) })}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[var(--muted)] mb-1">Daily Limit</label>
                      <input
                        type="number"
                        min={1}
                        value={
                          d.dailyRequestLimit !== undefined
                            ? (d.dailyRequestLimit ?? '')
                            : (m.dailyRequestLimit ?? '')
                        }
                        placeholder="∞"
                        onChange={(e) =>
                          updateDraft(m.id, {
                            dailyRequestLimit: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-[var(--muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(allowPii)}
                      onChange={(e) => updateDraft(m.id, { allowPersonalData: e.target.checked })}
                      className="h-3.5 w-3.5 accent-amber-500"
                    />
                    Allow sending payment slip images (personal data) to this external provider
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testingModelId === m.id}
                      onClick={() => testModel(m)}
                      className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs hover:bg-[var(--surface)] disabled:opacity-40"
                    >
                      {testingModelId === m.id ? 'Testing...' : 'Test Connection'}
                    </button>
                    <button
                      type="button"
                      onClick={() => saveModel(m)}
                      className="rounded-lg bg-[#0A6CF0] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0857c2]"
                    >
                      Save Model
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION B: WHATSAPP INTEGRATION */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
        <div>
          <h2 className="text-base font-bold">WhatsApp Ticket &amp; Payment Notification Setup</h2>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Supports Sandbox (log-only), OpenWA (for <strong>TEST environment only</strong> with allowlisted numbers), and official Meta WhatsApp Cloud API for Production.
          </p>
        </div>

        <form onSubmit={saveWhatsApp} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">Provider</label>
              <select
                value={waProvider}
                onChange={(e) => setWaProvider(e.target.value as any)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
              >
                <option value="SANDBOX">SANDBOX (Log-only simulator)</option>
                <option value="OPENWA">OPENWA (Self-hosted — TEST ONLY)</option>
                <option value="CLOUD_API">CLOUD_API (Meta Official WhatsApp Cloud API)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[var(--muted)] mb-1">Environment</label>
              <select
                value={waEnv}
                onChange={(e) => setWaEnv(e.target.value as any)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
              >
                <option value="TEST">TEST</option>
                <option value="PRODUCTION">PRODUCTION</option>
              </select>
            </div>
          </div>

          {waProvider === 'OPENWA' && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              <div className="font-bold">OpenWA Test-Only Guardrail</div>
              <div>
                OpenWA is strictly restricted to <strong>TEST</strong> environment and only sends to allowlisted phone numbers below. Run OpenWA via Docker (<code>openwa/wa-automate:latest</code>) and enter its URL and API key below.
              </div>
            </div>
          )}

          {waProvider === 'OPENWA' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">OpenWA Base URL</label>
                <input
                  value={waBaseUrl}
                  onChange={(e) => setWaBaseUrl(e.target.value)}
                  placeholder="http://localhost:8002"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">Session ID</label>
                <input
                  value={waSessionId}
                  onChange={(e) => setWaSessionId(e.target.value)}
                  placeholder="evlentia-test"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">
                  OpenWA API Key {wa?.active?.hasApiKey ? '(saved)' : ''}
                </label>
                <input
                  type="password"
                  value={waApiKey}
                  onChange={(e) => setWaApiKey(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {waProvider === 'CLOUD_API' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">Meta Phone Number ID</label>
                <input
                  value={waPhoneId}
                  onChange={(e) => setWaPhoneId(e.target.value)}
                  placeholder="e.g. 104928374651234"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">Business Account ID</label>
                <input
                  value={waBizId}
                  onChange={(e) => setWaBizId(e.target.value)}
                  placeholder="e.g. 102938475612345"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">
                  Permanent Access Token {wa?.active?.hasApiKey ? '(saved)' : ''}
                </label>
                <input
                  type="password"
                  value={waApiKey}
                  onChange={(e) => setWaApiKey(e.target.value)}
                  placeholder="EAAG..."
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted)] mb-1">
                  Webhook Secret {wa?.active?.hasWebhookSecret ? '(saved)' : ''}
                </label>
                <input
                  type="password"
                  value={waWebhookSecret}
                  onChange={(e) => setWaWebhookSecret(e.target.value)}
                  placeholder="App secret for HMAC signature check"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={savingWa}
            className="rounded-lg bg-[#0A6CF0] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0857c2] disabled:opacity-50"
          >
            {savingWa ? 'Saving...' : 'Save WhatsApp Configuration'}
          </button>
        </form>

        {/* OpenWA Test Recipients Allowlist */}
        <div className="border-t border-[var(--border)] pt-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            OpenWA Test Recipients Allowlist
          </h3>
          <form onSubmit={addRecipient} className="flex flex-wrap gap-2">
            <input
              required
              value={newRecipientPhone}
              onChange={(e) => setNewRecipientPhone(e.target.value)}
              placeholder="+97333001122 (E.164)"
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
            />
            <input
              value={newRecipientLabel}
              onChange={(e) => setNewRecipientLabel(e.target.value)}
              placeholder="Label (e.g. QA Phone)"
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              + Allow Number
            </button>
          </form>
          {wa && wa.testRecipients && wa.testRecipients.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {wa.testRecipients.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs"
                >
                  <span className="font-mono">{r.phoneE164}</span>
                  {r.label && <span className="text-[var(--muted)]">({r.label})</span>}
                  <button
                    type="button"
                    onClick={() => removeRecipient(r.phoneE164)}
                    className="text-red-400 hover:text-red-300 font-bold"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Send Test Message */}
        <div className="border-t border-[var(--border)] pt-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Send Test WhatsApp Message
          </h3>
          <form onSubmit={sendTestMessage} className="flex flex-wrap gap-2">
            <input
              required
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="+973337784334 (E.164)"
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
            />
            <input
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              className="flex-1 min-w-[220px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={sendingTest}
              className="rounded-lg bg-[#0A6CF0] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0857c2] disabled:opacity-50"
            >
              {sendingTest ? 'Sending...' : 'Send Test'}
            </button>
          </form>
        </div>

        {/* Recent Delivery Log */}
        <div className="border-t border-[var(--border)] pt-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
            Recent WhatsApp Delivery Log ({messages.length})
          </h3>
          {messages.length === 0 ? (
            <div className="text-xs text-[var(--muted)]">No WhatsApp messages logged yet.</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-[var(--bg)] text-[var(--muted)]">
                  <tr>
                    <th className="px-2.5 py-1.5">Time</th>
                    <th className="px-2.5 py-1.5">Phone</th>
                    <th className="px-2.5 py-1.5">Template</th>
                    <th className="px-2.5 py-1.5">Config</th>
                    <th className="px-2.5 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {messages.map((msg) => (
                    <tr key={msg.id}>
                      <td className="px-2.5 py-1.5 text-[var(--muted)]">
                        {new Date(msg.createdAt).toLocaleString()}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono">{msg.phoneE164}</td>
                      <td className="px-2.5 py-1.5">{msg.templateKey}</td>
                      <td className="px-2.5 py-1.5 font-mono text-[10px]">
                        {msg.providerConfigId ?? '—'}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            msg.status === 'SENT' || msg.status === 'DELIVERED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : msg.status === 'FAILED'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-slate-500/20 text-slate-300'
                          }`}
                        >
                          {msg.status}
                        </span>
                        {msg.errorCode && (
                          <span className="ml-1.5 text-red-400">{msg.errorCode}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
