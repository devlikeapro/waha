import { parseBool } from '@waha/helpers';
import axios from 'axios';
import * as dns from 'dns';
import { Agent as HttpAgent } from 'http';
import { Agent as HttpsAgent } from 'https';
import { BlockList, isIP, LookupFunction } from 'net';
// @ts-ignore
import * as UserAgent from 'user-agents';

/**
 * Every download of a caller supplied URL goes through fetchFile():
 * only public addresses, checked on the address that is actually connected,
 * and checked again on every redirect.
 *
 * Environment:
 * - WAHA_FILE_URL_ALLOW_PRIVATE=true  allow loopback, private and link-local
 *   addresses (files served from your own network)
 * - WAHA_FILE_URL_TIMEOUT             timeout of the whole download in ms (30000)
 * - WAHA_FILE_URL_MAX_SIZE            max size of a file in bytes (67108864)
 */
const MAX_REDIRECTS = 10;
const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_MAX_SIZE = 64 * 1024 * 1024;
const MAX_TIMER = 2 ** 31 - 1;

function readNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  if (Number.isInteger(value) && value > 0 && value <= MAX_TIMER) {
    return value;
  }
  return fallback;
}

function allowPrivate(): boolean {
  try {
    return parseBool(process.env.WAHA_FILE_URL_ALLOW_PRIVATE);
  } catch (error) {
    return false;
  }
}

function isAllowedAddress(address: string): boolean {
  return allowPrivate() || isPublicAddress(address);
}

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as [string, number][]) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
// IPv6: only global unicast (2000::/3) is allowed, minus tunnels that can wrap IPv4.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
blocked.addSubnet('2001::', 32, 'ipv6'); // Teredo
blocked.addSubnet('2002::', 16, 'ipv6'); // 6to4

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) {
    return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  }
  return false;
}

export type AddressCheck = (address: string) => boolean;

function refused(): Error {
  // Never include the resolved address: it would leak internal DNS answers.
  return new Error('Refusing to fetch a URL that is not on a public address');
}

function guardedLookup(allow: AddressCheck): LookupFunction {
  return (hostname, options: any, callback: any) => {
    dns.lookup(hostname, { ...options, all: true }, (err, result: any) => {
      // Same error as a private answer, so callers cannot probe internal names.
      if (err) return callback(refused());
      const list = result as dns.LookupAddress[];
      if (!list.length || !list.every((item) => allow(item.address))) {
        return callback(refused());
      }
      if (options.all) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  };
}

function checkUrl(url: URL, allow: AddressCheck): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Refusing to fetch a non-http(s) URL');
  }
  // An IP literal never reaches the lookup above, so check it here.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !allow(host)) throw refused();
}

export interface FetchedFile {
  buffer: Buffer;
  mimetype: string | null;
  disposition: string | null;
  length: number | null;
}

export async function fetchFile(
  url: string,
  headers: Record<string, string> = {},
  allow: AddressCheck = isAllowedAddress,
): Promise<FetchedFile> {
  const lookup = guardedLookup(allow);
  const httpAgent = new HttpAgent({ lookup: lookup } as any);
  const httpsAgent = new HttpsAgent({ lookup: lookup } as any);
  const userAgent = new UserAgent();
  const maxSize = readNumber('WAHA_FILE_URL_MAX_SIZE', DEFAULT_MAX_SIZE);
  const timeout = readNumber('WAHA_FILE_URL_TIMEOUT', DEFAULT_TIMEOUT);
  const signal = AbortSignal.timeout(timeout);
  let target = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    checkUrl(target, allow);
    const res = await axios.get(target.href, {
      responseType: 'arraybuffer',
      httpAgent,
      httpsAgent,
      proxy: false, // a proxy would resolve the name itself and skip the guard
      maxRedirects: 0, // followed by hand so every hop is checked
      timeout: timeout,
      signal: signal, // axios timeout stops at the headers; this bounds the whole download
      maxContentLength: maxSize,
      maxBodyLength: maxSize,
      validateStatus: (status) => status >= 200 && status < 400,
      headers: { ...headers, 'User-Agent': userAgent.toString() },
    });
    if (res.status < 300) {
      return {
        buffer: Buffer.from(res.data),
        mimetype: (res.headers['content-type'] as string) || null,
        disposition: (res.headers['content-disposition'] as string) || null,
        length: Number(res.headers['content-length']) || null,
      };
    }
    const location = res.headers['location'] as string;
    if (!location) throw new Error(`Fetch failed with status ${res.status}`);
    target = new URL(location, target);
  }
  throw new Error('Too many redirects');
}

export async function fetchBuffer(url: string): Promise<Buffer> {
  return (await fetchFile(url)).buffer;
}
