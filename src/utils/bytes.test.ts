import { toStandaloneBuffer } from '@waha/utils/bytes';

describe('toStandaloneBuffer', () => {
  it('returns a Buffer that owns its whole ArrayBuffer for a slice at a non-zero offset', () => {
    // A pooled Buffer is a slice like this one: OggS header at byteOffset 3, not at 0
    const pool = Buffer.from([0, 0, 0, 0x4f, 0x67, 0x67, 0x53, 1, 2, 3, 9, 9]);
    const slice = pool.subarray(3, 10);

    const result = toStandaloneBuffer(slice);

    expect(Buffer.isBuffer(result)).toBe(true);
    expect(result.byteOffset).toBe(0);
    expect(result.buffer.byteLength).toBe(result.length);
    expect(new Uint8Array(result.buffer)).toEqual(
      new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3]),
    );
  });

  it('copies the bytes, so later writes to the source do not change it', () => {
    const source = Buffer.from([1, 2, 3]);

    const result = toStandaloneBuffer(source);
    source[0] = 9;

    expect([...result]).toEqual([1, 2, 3]);
  });
});
