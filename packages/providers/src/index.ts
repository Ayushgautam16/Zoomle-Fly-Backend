import crypto from 'node:crypto';

export interface StoragePresignInput {
  bucket: string;
  objectKey: string;
  contentType: string;
  expiresInSeconds: number;
}

export interface StorageProvider {
  createPresignedUploadUrl(input: StoragePresignInput): Promise<{ uploadUrl: string; objectKey: string }>;
  createPresignedDownloadUrl(bucket: string, objectKey: string, expiresInSeconds: number): Promise<string>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<{ messageId: string }>;
}

export interface AiPromptInput {
  prompt: string;
  systemPrompt: string;
  maxOutputTokens: number;
  language?: 'en' | 'hi' | 'ne';
}

export interface AiProvider {
  readonly providerName: string;
  generateText(input: AiPromptInput): Promise<{ text: string; inputTokens: number; outputTokens: number }>;
}

/**
 * Deterministic test-only AI adapter for isolated local E2E testing.
 * MUST NEVER be activated in staging/production.
 */
export class DeterministicLocalAiAdapter implements AiProvider {
  readonly providerName = 'local_test_double';

  async generateText(input: AiPromptInput): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
    const langTag = input.language ?? 'en';
    const preview = input.prompt.trim().slice(0, 80);
    const text = `[LOCAL_TEST_DOUBLE:${langTag}] Received: ${preview}`;
    return {
      text,
      inputTokens: Math.max(1, Math.ceil(input.prompt.length / 4)),
      outputTokens: Math.max(1, Math.ceil(text.length / 4)),
    };
  }
}

export type PushPlatform = 'fcm' | 'apns';

export interface PushMessage {
  platform: PushPlatform;
  deviceToken: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushNotificationProvider {
  readonly configured: boolean;
  send(message: PushMessage): Promise<{ accepted: boolean; reason?: string; messageId?: string }>;
}

export class UnconfiguredPushProvider implements PushNotificationProvider {
  readonly configured = false;

  async send(_message: PushMessage): Promise<{ accepted: boolean; reason?: string }> {
    return { accepted: false, reason: 'push_provider_credentials_not_configured' };
  }
}

// === Financial Minor-Unit Arithmetic (NO floating-point money calculations) ===

export type SupportedCurrency = 'INR' | 'NPR';
export type PaymentGateway = 'razorpay' | 'cashfree' | 'esewa' | 'khalti';

export function assertMinorUnitAmount(value: unknown, label = 'amountMinor'): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || !Number.isSafeInteger(value)) {
    throw new Error(`Invalid minor-unit monetary value for ${label}: must be a non-negative safe integer`);
  }
  return value;
}

export function sumMinorUnits(values: number[]): number {
  let total = 0;
  for (const v of values) {
    total += assertMinorUnitAmount(v, 'lineItem');
    if (!Number.isSafeInteger(total)) {
      throw new Error('Monetary total overflowed safe integer minor units');
    }
  }
  return total;
}

export function isGatewayAllowedForCurrency(gateway: PaymentGateway, currency: SupportedCurrency): boolean {
  if (currency === 'INR') return gateway === 'razorpay' || gateway === 'cashfree';
  return gateway === 'esewa' || gateway === 'khalti';
}

export function verifyHmacSha256Signature(
  rawBody: string | Buffer,
  providedSignatureHex: string,
  secret: string,
  encoding: 'hex' | 'base64' = 'hex',
): boolean {
  if (!secret || !providedSignatureHex) return false;
  const computed = crypto.createHmac('sha256', secret).update(rawBody).digest(encoding);
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(providedSignatureHex.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface PaymentWebhookVerificationResult {
  valid: boolean;
  configured: boolean;
  reason?: string;
}

export function resolveWebhookSecret(gateway: PaymentGateway, env: NodeJS.ProcessEnv = process.env): string {
  const keyMap: Record<PaymentGateway, string> = {
    razorpay: 'RAZORPAY_WEBHOOK_SECRET',
    cashfree: 'CASHFREE_WEBHOOK_SECRET',
    esewa: 'ESEWA_WEBHOOK_SECRET',
    khalti: 'KHALTI_WEBHOOK_SECRET',
  };
  return env[keyMap[gateway]]?.trim() ?? '';
}

export function verifyPaymentWebhook(
  gateway: PaymentGateway,
  rawBody: string | Buffer,
  signature: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): PaymentWebhookVerificationResult {
  const secret = resolveWebhookSecret(gateway, env);
  if (!secret) {
    return { valid: false, configured: false, reason: `${gateway}_webhook_secret_missing` };
  }
  if (!signature) {
    return { valid: false, configured: true, reason: 'missing_signature_header' };
  }
  const encoding = gateway === 'cashfree' || gateway === 'esewa' ? 'base64' : 'hex';
  const ok = verifyHmacSha256Signature(rawBody, signature, secret, encoding);
  return { valid: ok, configured: true, reason: ok ? undefined : 'invalid_hmac_signature' };
}

export interface IapReceiptInput {
  platform: 'google_play' | 'apple_storekit';
  productId: string;
  receiptOrToken: string;
}

export interface IapReceiptResult {
  verified: boolean;
  configured: boolean;
  transactionId?: string;
  expiresAt?: Date;
  reason?: string;
}

export interface IapReceiptVerifier {
  verify(input: IapReceiptInput): Promise<IapReceiptResult>;
}

export class UnconfiguredIapVerifier implements IapReceiptVerifier {
  async verify(_input: IapReceiptInput): Promise<IapReceiptResult> {
    return { verified: false, configured: false, reason: 'iap_store_credentials_not_configured' };
  }
}
