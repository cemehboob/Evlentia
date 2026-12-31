export interface ApiClientConfig {
  baseUrl: string;
  getToken?: () => Promise<string | null> | string | null;
  includeCredentials?: boolean;
}

export class EvlentiaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface OfflineManifestTicket {
  ticketId: string;
  serial: string;
  reference: string;
  attendeeName: string;
  categoryName: string;
  status: string;
  admitCount: number;
  tokenHash: string | null;
  alreadyCheckedInAt: string | null;
}

export interface OfflineManifest {
  eventId: string;
  eventTitle: string;
  generatedAt: string;
  publicKeyPem: string;
  defaultSessionId: string | null;
  sessions: { id: string; name: string }[];
  tickets: OfflineManifestTicket[];
}

export function createEvlentiaClient(cfg: ApiClientConfig) {
  const base = cfg.baseUrl.replace(/\/$/, '');

  async function request<T>(
    path: string,
    options: {
      method?: string;
      json?: unknown;
      headers?: Record<string, string>;
      idempotencyKey?: string;
    } = {},
  ): Promise<T> {
    const token = cfg.getToken ? await cfg.getToken() : null;
    const headers: Record<string, string> = {
      ...(options.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      ...(options.headers ?? {}),
    };
    const res = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      credentials: cfg.includeCredentials ? 'include' : undefined,
      headers,
      body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
    });
    if (res.status === 204) return undefined as T;
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        typeof data.message === 'string'
          ? data.message
          : Array.isArray(data.message)
            ? data.message.join(', ')
            : `Request failed (${res.status})`;
      throw new EvlentiaApiError(msg, res.status, data);
    }
    return data as T;
  }

  return {
    request,
    auth: {
      login: (email: string, password: string) =>
        request<{ user?: any; accessToken?: string; mfaRequired?: boolean; challengeToken?: string }>(
          '/auth/login',
          { method: 'POST', json: { email, password } },
        ),
      me: () => request<{ user: any; memberships: any[] }>('/auth/me'),
    },
    public: {
      listEvents: (q?: string) =>
        request<{ items: any[]; total: number }>(
          `/public/events${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        ),
      getEvent: (slug: string) => request<any>(`/public/events/${encodeURIComponent(slug)}`),
      myRegistrations: () => request<any[]>('/public/me/registrations'),
      getPass: (reference: string, token?: string) =>
        request<any>(
          `/public/passes/${encodeURIComponent(reference)}${token ? `?t=${encodeURIComponent(token)}` : ''}`,
        ),
    },
    checkIn: {
      scan: (
        orgId: string,
        eventId: string,
        payload: {
          qrToken?: string;
          serial?: string;
          reference?: string;
          gateId?: string | null;
          deviceId?: string;
          direction?: 'IN' | 'OUT';
          clientScanId?: string;
          override?: boolean;
          overrideReason?: string;
        },
      ) =>
        request<{
          result: 'ACCEPTED' | 'ALREADY_USED' | 'REJECTED';
          reason?: string;
          ticket?: any;
          attendee?: any;
        }>(`/orgs/${orgId}/events/${eventId}/checkin/scan`, { method: 'POST', json: payload }),
      manifest: (orgId: string, eventId: string) =>
        request<OfflineManifest>(`/orgs/${orgId}/events/${eventId}/checkin/manifest`),
      sync: (
        orgId: string,
        eventId: string,
        payload: {
          deviceId: string;
          scans: {
            clientScanId: string;
            ticketId: string;
            sessionId?: string;
            gateId?: string | null;
            direction: 'IN' | 'OUT';
            scannedAt: string;
          }[];
        },
      ) =>
        request<{ synced: number; conflicts: number; results: any[] }>(
          `/orgs/${orgId}/events/${eventId}/checkin/sync`,
          { method: 'POST', json: payload },
        ),
      search: (orgId: string, eventId: string, q: string) =>
        request<any[]>(
          `/orgs/${orgId}/events/${eventId}/checkin/search?q=${encodeURIComponent(q)}`,
        ),
    },
    push: {
      register: (platform: 'IOS' | 'ANDROID' | 'WEB', app: 'ATTENDEE' | 'ORGANIZER' | 'ADMIN', token: string) =>
        request('/push-tokens', { method: 'POST', json: { platform, app, token } }),
    },
  };
}
