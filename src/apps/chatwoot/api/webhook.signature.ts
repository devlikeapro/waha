import * as crypto from 'crypto';

export const SIGNATURE_HEADER = 'x-chatwoot-signature';
export const TIMESTAMP_HEADER = 'x-chatwoot-timestamp';

/**
 * Reject deliveries signed too long ago (or in the future), to stop replays
 */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

/**
 * Chatwoot signs API inbox webhooks with the inbox secret:
 * X-Chatwoot-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>
 * https://github.com/chatwoot/chatwoot/blob/develop/lib/webhooks/trigger.rb
 *
 * Returns the reason when the request is not valid, null when it is.
 */
export function VerifyChatwootSignature(
  secret: string,
  rawBody: Buffer | undefined,
  signature: string | undefined,
  timestamp: string | undefined,
  now: number = Math.floor(Date.now() / 1000),
): string | null {
  if (!rawBody) {
    return 'Request raw body is not available';
  }
  if (!signature || !timestamp) {
    return `Missing ${SIGNATURE_HEADER} or ${TIMESTAMP_HEADER} header`;
  }
  const ts = Number(timestamp);
  if (
    !Number.isInteger(ts) ||
    Math.abs(now - ts) > SIGNATURE_TOLERANCE_SECONDS
  ) {
    return `${TIMESTAMP_HEADER} is outside the allowed window`;
  }
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex');
  const expected = Buffer.from(`sha256=${hmac}`);
  const actual = Buffer.from(signature);
  if (
    expected.length !== actual.length ||
    !crypto.timingSafeEqual(expected, actual)
  ) {
    return `Invalid ${SIGNATURE_HEADER}`;
  }
  return null;
}
