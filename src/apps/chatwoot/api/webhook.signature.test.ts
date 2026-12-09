import * as crypto from 'crypto';
import {
  SIGNATURE_TOLERANCE_SECONDS,
  VerifyChatwootSignature,
} from '@waha/apps/chatwoot/api/webhook.signature';

const SECRET = 'inbox-secret';
const NOW = 1765000000;
const BODY = Buffer.from('{"event":"message_created","content":"hola"}');

// Same as Chatwoot: lib/webhooks/trigger.rb#request_headers
function sign(secret: string, timestamp: string, body: Buffer) {
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${body.toString()}`)
    .digest('hex');
  return `sha256=${hmac}`;
}

describe('VerifyChatwootSignature', () => {
  it('accepts a valid signature', () => {
    const ts = String(NOW);
    const signature = sign(SECRET, ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toBe(
      null,
    );
  });

  it('accepts a timestamp inside the window', () => {
    const ts = String(NOW - SIGNATURE_TOLERANCE_SECONDS);
    const signature = sign(SECRET, ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toBe(
      null,
    );
  });

  it('rejects a missing signature or timestamp', () => {
    const ts = String(NOW);
    const signature = sign(SECRET, ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, undefined, ts, NOW)).toContain(
      'Missing',
    );
    expect(
      VerifyChatwootSignature(SECRET, BODY, signature, undefined, NOW),
    ).toContain('Missing');
  });

  it('rejects a signature made with another secret', () => {
    const ts = String(NOW);
    const signature = sign('other-secret', ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toContain(
      'Invalid',
    );
  });

  it('rejects a modified body', () => {
    const ts = String(NOW);
    const signature = sign(SECRET, ts, BODY);
    const tampered = Buffer.from(
      '{"event":"message_created","content":"adios"}',
    );
    expect(
      VerifyChatwootSignature(SECRET, tampered, signature, ts, NOW),
    ).toContain('Invalid');
  });

  it('rejects a signature without the sha256= prefix', () => {
    const ts = String(NOW);
    const signature = sign(SECRET, ts, BODY).replace('sha256=', '');
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toContain(
      'Invalid',
    );
  });

  it('rejects an old timestamp (replay)', () => {
    const ts = String(NOW - SIGNATURE_TOLERANCE_SECONDS - 1);
    const signature = sign(SECRET, ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toContain(
      'window',
    );
  });

  it('rejects a timestamp in the future', () => {
    const ts = String(NOW + SIGNATURE_TOLERANCE_SECONDS + 1);
    const signature = sign(SECRET, ts, BODY);
    expect(VerifyChatwootSignature(SECRET, BODY, signature, ts, NOW)).toContain(
      'window',
    );
  });

  it('rejects a non-numeric timestamp', () => {
    const signature = sign(SECRET, 'abc', BODY);
    expect(
      VerifyChatwootSignature(SECRET, BODY, signature, 'abc', NOW),
    ).toContain('window');
  });

  it('rejects when the raw body is not available', () => {
    const ts = String(NOW);
    const signature = sign(SECRET, ts, BODY);
    expect(
      VerifyChatwootSignature(SECRET, undefined, signature, ts, NOW),
    ).toContain('raw body');
  });
});
