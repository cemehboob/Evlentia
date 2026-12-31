'use client';

import React, { useEffect, useState } from 'react';
import { PublicHeader } from '@/components/shell';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '@/components/states';
import { apiFetch } from '@/lib/api';

interface SandboxMsg {
  id: string;
  channel: string;
  recipient: string;
  subject: string | null;
  body: string;
  attachments: { filename: string; contentType: string; size: number; content?: string }[] | null;
  createdAt: string;
}

export default function SandboxMailboxPage() {
  const [items, setItems] = useState<SandboxMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: SandboxMsg[] }>('/dev/sandbox-messages');
      setItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load sandbox messages');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="min-h-screen flex flex-col">
      <PublicHeader />
      <main className="max-w-4xl w-full mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200 text-xs font-bold mb-1">
              SANDBOX ADAPTER · DEV ONLY
            </span>
            <h1 className="text-2xl font-bold">Captured emails &amp; SMS</h1>
            <p className="text-sm text-[var(--ev-muted)]">
              Messages recorded locally by sandbox adapters — nothing is sent to external providers.
            </p>
          </div>
          <button type="button" onClick={load} className="ev-btn-secondary text-sm">
            Refresh
          </button>
        </div>

        {loading && <LoadingSkeleton rows={3} />}
        {error && <ErrorBanner message={error} onRetry={load} />}
        {!loading && !error && items.length === 0 && (
          <EmptyState message="No sandbox messages captured yet. Register an account or an event to see emails and OTPs here." />
        )}

        <div className="space-y-4">
          {items.map((m) => (
            <article key={m.id} className="ev-card p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ev-muted)]">
                <span>
                  <strong className="uppercase text-[var(--ev-purple)] mr-2">{m.channel}</strong>
                  To: <strong>{m.recipient}</strong>
                </span>
                <span>{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              {m.subject && <h2 className="font-bold text-base">{m.subject}</h2>}
              <pre className="whitespace-pre-wrap text-sm font-sans bg-[var(--ev-surface)] p-3 rounded-lg">
                {m.body}
              </pre>
              {m.attachments && m.attachments.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-[var(--ev-border)]">
                  <p className="text-xs text-[var(--ev-muted)]">
                    Attachments:{' '}
                    {m.attachments.map((a) => `${a.filename} (${a.size} B)`).join(', ')}
                  </p>
                  <div className="flex flex-wrap gap-4">
                    {m.attachments
                      .filter((a) => a.contentType === 'image/png' && a.content)
                      .map((a) => (
                        <div
                          key={a.filename}
                          className="p-2 bg-white rounded-xl border border-[var(--ev-border)] inline-flex flex-col items-center gap-1"
                        >
                          <img
                            src={`data:image/png;base64,${a.content}`}
                            alt={a.filename}
                            className="w-40 h-40"
                          />
                          <span className="text-[11px] font-mono text-[var(--ev-ink)]">{a.filename}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
