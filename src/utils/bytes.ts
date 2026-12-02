// audio-decode reads `buf.buffer` from byte 0, so a pooled Buffer (byteOffset > 0) decodes the wrong bytes
export function toStandaloneBuffer(data: Uint8Array): Buffer {
  return Buffer.from(new Uint8Array(data).buffer);
}

export function ensureBase64(
  data: string | Uint8Array | ArrayBuffer | null | undefined,
): string | null | undefined {
  // Preserves null or undefined
  if (!data) {
    return data as any;
  }
  // Already base64
  if (typeof data === 'string') {
    return data.trim();
  }

  if (data instanceof Uint8Array) {
    return Buffer.from(data).toString('base64');
  }

  if (data instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(data)).toString('base64');
  }

  return null;
}
