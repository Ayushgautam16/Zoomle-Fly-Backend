import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DeterministicLocalAiAdapter,
  assertMinorUnitAmount,
  isGatewayAllowedForCurrency,
  sumMinorUnits,
  verifyPaymentWebhook,
} from '@zoomle/providers';

describe('Financial minor-unit arithmetic & payment webhook verification', () => {
  it('enforces safe non-negative integer minor units and rejects floats', () => {
    expect(assertMinorUnitAmount(0)).toBe(0);
    expect(assertMinorUnitAmount(24000)).toBe(24000);
    expect(() => assertMinorUnitAmount(240.5)).toThrow(/safe integer/);
    expect(() => assertMinorUnitAmount(-100)).toThrow(/safe integer/);
    expect(() => assertMinorUnitAmount(Number.NaN)).toThrow(/safe integer/);
    expect(sumMinorUnits([24000, 192000, 500])).toBe(216500);
  });

  it('restricts gateways to their approved currency', () => {
    expect(isGatewayAllowedForCurrency('razorpay', 'INR')).toBe(true);
    expect(isGatewayAllowedForCurrency('cashfree', 'INR')).toBe(true);
    expect(isGatewayAllowedForCurrency('esewa', 'INR')).toBe(false);
    expect(isGatewayAllowedForCurrency('esewa', 'NPR')).toBe(true);
    expect(isGatewayAllowedForCurrency('khalti', 'NPR')).toBe(true);
    expect(isGatewayAllowedForCurrency('razorpay', 'NPR')).toBe(false);
  });

  it('fails closed when webhook secret is absent and verifies HMAC timing-safely when set', () => {
    const body = JSON.stringify({ orderId: '00000000-0000-0000-0000-000000000001', amountMinor: 24000 });
    expect(verifyPaymentWebhook('razorpay', body, 'deadbeef', {})).toMatchObject({
      valid: false,
      configured: false,
    });

    const secret = 'whsec_local_unit_test_secret_987654321';
    const goodHex = crypto.createHmac('sha256', secret).update(body).digest('hex');
    expect(verifyPaymentWebhook('razorpay', body, goodHex, { RAZORPAY_WEBHOOK_SECRET: secret })).toMatchObject({
      valid: true,
      configured: true,
    });
    expect(verifyPaymentWebhook('razorpay', body, '0'.repeat(goodHex.length), { RAZORPAY_WEBHOOK_SECRET: secret })).toMatchObject({
      valid: false,
      configured: true,
    });

    const goodB64 = crypto.createHmac('sha256', secret).update(body).digest('base64');
    expect(verifyPaymentWebhook('esewa', body, goodB64, { ESEWA_WEBHOOK_SECRET: secret })).toMatchObject({
      valid: true,
      configured: true,
    });
  });

  it('supports deterministic local Zora AI adapter without external keys', async () => {
    const ai = new DeterministicLocalAiAdapter();
    const out = await ai.generateText({
      prompt: 'Namaste Zoomlefly',
      systemPrompt: 'Helpful assistant',
      maxOutputTokens: 200,
      language: 'ne',
    });
    expect(out.text).toContain('[LOCAL_TEST_DOUBLE:ne]');
    expect(out.inputTokens).toBeGreaterThan(0);
    expect(out.outputTokens).toBeGreaterThan(0);
  });
});
