import crypto from 'node:crypto';

export interface PaymentIntentInput {
  orderId: string;
  amountMinor: number;
  currency: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  description: string;
  redirectUrl: string;
  webhookUrl: string;
  metadata?: Record<string, string>;
}

export interface PaymentIntentResult {
  provider: string;
  providerRef: string;
  status: 'PENDING' | 'PAID';
  checkoutUrl?: string | null;
  sandbox: boolean;
}

export interface PaymentRefundResult {
  provider: string;
  providerRef: string;
  status: 'SUCCEEDED' | 'PENDING';
  sandbox: boolean;
}

export interface PaymentAdapter {
  readonly name: string;
  createCharge(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  refundCharge(providerRef: string, amountMinor: number, currency: string, reason?: string): Promise<PaymentRefundResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader?: string): boolean;
}

/** Labelled local sandbox payment adapter (instant simulated capture). */
export class SandboxPaymentAdapter implements PaymentAdapter {
  readonly name = 'sandbox-payment';

  async createCharge(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    return {
      provider: this.name,
      providerRef: `sbx_${input.orderId.slice(0, 12)}_${Date.now()}`,
      status: 'PAID',
      checkoutUrl: null,
      sandbox: true,
    };
  }

  async refundCharge(providerRef: string): Promise<PaymentRefundResult> {
    return {
      provider: this.name,
      providerRef: `sbx_ref_${providerRef.slice(0, 12)}_${Date.now()}`,
      status: 'SUCCEEDED',
      sandbox: true,
    };
  }

  verifyWebhookSignature(): boolean {
    return true;
  }
}

/**
 * Tap Payments adapter (Bahrain / GCC — BenefitPay, Visa, Mastercard, Apple Pay).
 * Configure PAYMENT_PROVIDER=tap, TAP_SECRET_KEY=sk_live_...
 */
export class TapPaymentAdapter implements PaymentAdapter {
  readonly name = 'tap';

  constructor(private readonly secretKey: string) {
    if (!secretKey) throw new Error('TAP_SECRET_KEY is required when PAYMENT_PROVIDER=tap');
  }

  private toMajor(amountMinor: number, currency: string): number {
    const threeDec = ['BHD', 'KWD', 'OMR', 'JOD', 'TND'].includes(currency.toUpperCase());
    return Number((amountMinor / (threeDec ? 1000 : 100)).toFixed(threeDec ? 3 : 2));
  }

  async createCharge(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const res = await fetch('https://api.tap.company/v2/charges', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: this.toMajor(input.amountMinor, input.currency),
        currency: input.currency.toUpperCase(),
        threeDSecure: true,
        description: input.description,
        reference: { order: input.orderId },
        customer: {
          first_name: input.customerName,
          email: input.customerEmail ?? undefined,
          phone: input.customerPhone ? { number: input.customerPhone } : undefined,
        },
        source: { id: 'src_all' },
        post: { url: input.webhookUrl },
        redirect: { url: input.redirectUrl },
        metadata: input.metadata ?? {},
      }),
    });
    if (!res.ok) {
      throw new Error(`Tap Payments error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      id: string;
      status: string;
      transaction?: { url?: string };
    };
    return {
      provider: this.name,
      providerRef: data.id,
      status: data.status === 'CAPTURED' ? 'PAID' : 'PENDING',
      checkoutUrl: data.transaction?.url ?? null,
      sandbox: false,
    };
  }

  async refundCharge(
    providerRef: string,
    amountMinor: number,
    currency: string,
    reason?: string,
  ): Promise<PaymentRefundResult> {
    const res = await fetch('https://api.tap.company/v2/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        charge_id: providerRef,
        amount: this.toMajor(amountMinor, currency),
        currency: currency.toUpperCase(),
        reason: reason ?? 'requested_by_customer',
      }),
    });
    if (!res.ok) {
      throw new Error(`Tap refund error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { id: string; status: string };
    return {
      provider: this.name,
      providerRef: data.id,
      status: data.status === 'REFUNDED' ? 'SUCCEEDED' : 'PENDING',
      sandbox: false,
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader?: string): boolean {
    if (!signatureHeader) return false;
    const expected = crypto.createHmac('sha256', this.secretKey).update(rawBody).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(expected));
  }
}

/**
 * Stripe Checkout / Payments adapter (Global cards, Apple Pay, Google Pay).
 * Configure PAYMENT_PROVIDER=stripe, STRIPE_SECRET_KEY=sk_live_...
 */
export class StripePaymentAdapter implements PaymentAdapter {
  readonly name = 'stripe';

  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret?: string,
  ) {
    if (!secretKey) throw new Error('STRIPE_SECRET_KEY is required when PAYMENT_PROVIDER=stripe');
  }

  async createCharge(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('success_url', input.redirectUrl);
    params.set('cancel_url', input.redirectUrl);
    params.set('client_reference_id', input.orderId);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', input.currency.toLowerCase());
    params.set('line_items[0][price_data][unit_amount]', String(input.amountMinor));
    params.set('line_items[0][price_data][product_data][name]', input.description);
    if (input.customerEmail) params.set('customer_email', input.customerEmail);

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    if (!res.ok) {
      throw new Error(`Stripe error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { id: string; url?: string; payment_status?: string };
    return {
      provider: this.name,
      providerRef: data.id,
      status: data.payment_status === 'paid' ? 'PAID' : 'PENDING',
      checkoutUrl: data.url ?? null,
      sandbox: false,
    };
  }

  async refundCharge(providerRef: string, amountMinor: number): Promise<PaymentRefundResult> {
    const params = new URLSearchParams();
    params.set('payment_intent', providerRef);
    params.set('amount', String(amountMinor));
    const res = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    if (!res.ok) {
      throw new Error(`Stripe refund error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { id: string; status: string };
    return {
      provider: this.name,
      providerRef: data.id,
      status: data.status === 'succeeded' ? 'SUCCEEDED' : 'PENDING',
      sandbox: false,
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader?: string): boolean {
    if (!this.webhookSecret || !signatureHeader) return false;
    const parts = Object.fromEntries(signatureHeader.split(',').map((p) => p.split('=')));
    if (!parts.t || !parts.v1) return false;
    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${parts.t}.${rawBody}`)
      .digest('hex');
    const a = Buffer.from(parts.v1);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}
