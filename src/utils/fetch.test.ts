import * as http from 'http';
import * as https from 'https';
import * as net from 'net';
import { execFileSync } from 'child_process';
import * as dns from 'dns';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { fetchBuffer, fetchFile, isPublicAddress } from './fetch';

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('allows %s', (a) => {
    expect(isPublicAddress(a)).toBe(true);
  });

  it.each([
    '0.0.0.0',
    '10.0.0.5',
    '100.64.0.1',
    '127.0.0.1',
    '127.9.9.9',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.8',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.5',
    '::ffff:7f00:1',
    '::127.0.0.1',
    '64:ff9b::a00:5',
    '2001:0:1::1',
    '2002:a00:5::1',
    'fc00::1',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    'bukan-ip',
  ])('refuses %s', (a) => {
    expect(isPublicAddress(a)).toBe(false);
  });
});

describe('fetchFile guard', () => {
  let server: http.Server;
  let port: number;
  let hits: string[] = [];
  // Test seam: pretend 127.0.0.1 is the only "public" address.
  function onlyV4Loopback(a: string): boolean {
    return a === '127.0.0.1';
  }
  function loopback(a: string): boolean {
    return a === '127.0.0.1' || a === '::1';
  }

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      hits.push(req.url);
      const to = new URL(req.url, 'http://x').searchParams.get('to');
      if (to) {
        res.writeHead(302, { location: to });
        return res.end();
      }
      if (req.url === '/missing') {
        res.writeHead(404);
        return res.end('nope');
      }
      if (req.url === '/big') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('x'.repeat(1000));
      }
      if (req.url === '/slow') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.write('x');
      }
      if (req.url === '/drip') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        const timer = setInterval(() => res.write('x'), 50);
        return res.on('close', () => clearInterval(timer));
      }
      if (req.url === '/loop') {
        res.writeHead(302, { location: '/loop' });
        return res.end();
      }
      res.writeHead(200, {
        'content-type': 'text/plain',
        'content-disposition': 'attachment; filename="a b.txt"',
        'content-length': Buffer.byteLength(`accept=${req.headers.accept}`),
      });
      res.end(`accept=${req.headers.accept}`);
    });
    server.listen(0, '127.0.0.1', () => {
      port = (server.address() as any).port;
      done();
    });
  });
  afterAll((done) => {
    server.close(done);
  });
  beforeEach(() => (hits = []));

  it.each([
    '127.0.0.1',
    'localhost',
    '2130706433',
    '127.1',
    '0x7f.0.0.1',
    '[::ffff:127.0.0.1]',
    '[::1]',
    '0.0.0.0',
  ])('never connects to %s', async (host) => {
    await expect(fetchBuffer(`http://${host}:${port}/`)).rejects.toThrow(
      /public address/,
    );
    expect(hits).toEqual([]);
  });

  it.each(['file:///etc/passwd', 'ftp://example.com/a', 'data:text/plain,a'])(
    'refuses scheme of %s',
    async (url) => {
      await expect(fetchBuffer(url)).rejects.toThrow(/non-http/);
    },
  );

  it('downloads, passes headers and returns file details', async () => {
    const res = await fetchFile(
      `http://127.0.0.1:${port}/f`,
      { accept: 'image/*' },
      onlyV4Loopback,
    );
    expect(res.buffer.toString()).toBe('accept=image/*');
    expect(res.mimetype).toBe('text/plain');
    expect(res.disposition).toContain('a b.txt');
    expect(res.length).toBe(14);
  });

  it('connects by host name through the guarded lookup', async () => {
    const res = await fetchFile(`http://localhost:${port}/f`, {}, loopback);
    expect(res.buffer.length).toBeGreaterThan(0);
  });

  it('refuses a host name if any of its addresses is not allowed', async () => {
    await expect(
      fetchFile(`http://localhost:${port}/f`, {}, (a) => a === '10.9.9.9'),
    ).rejects.toThrow(/public address/);
    expect(hits).toEqual([]);
  });

  function answers(err: any, ...addresses: string[]) {
    return jest.spyOn(dns, 'lookup').mockImplementation(((
      _h: any,
      _o: any,
      cb: any,
    ) =>
      cb(
        err,
        addresses.map((address) => ({ address: address, family: 4 })),
      )) as any);
  }

  it.each([[['127.0.0.1', '10.0.0.5']], [['10.0.0.5', '127.0.0.1']]])(
    'refuses a DNS answer that mixes addresses: %s',
    async (list) => {
      const spy = answers(null, ...list);
      try {
        await expect(
          fetchFile(`http://campur.test:${port}/f`, {}, onlyV4Loopback),
        ).rejects.toThrow(/public address/);
        expect(hits).toEqual([]);
      } finally {
        spy.mockRestore();
      }
    },
  );

  it('gives the same error for an unknown name', async () => {
    const spy = answers(
      Object.assign(new Error('getaddrinfo ENOTFOUND x'), {
        code: 'ENOTFOUND',
      }),
    );
    try {
      await expect(fetchBuffer('http://tidak-ada.test/')).rejects.toThrow(
        /public address/,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('guards the lookup when Node asks for a single address', async () => {
    const before = (net as any).getDefaultAutoSelectFamily();
    (net as any).setDefaultAutoSelectFamily(false);
    try {
      await fetchFile(`http://localhost:${port}/f`, {}, loopback).catch((e) => {
        // localhost may resolve to ::1 first, where nothing listens
        expect(e.message).toContain('ECONNREFUSED');
      });
      hits = [];
      await expect(
        fetchFile(`http://localhost:${port}/f`, {}, () => false),
      ).rejects.toThrow(/public address/);
      expect(hits).toEqual([]);
    } finally {
      (net as any).setDefaultAutoSelectFamily(before);
    }
  });

  it('guards the https lookup too', async () => {
    await expect(
      fetchFile(`https://localhost:${port}/f`, {}, () => false),
    ).rejects.toThrow(/public address/);
  });

  it('ignores a proxy from the environment', async () => {
    const seen: string[] = [];
    const proxy = http.createServer((req, res) => {
      seen.push(req.url);
      res.end('via proxy');
    });
    await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
    const saved = { ...process.env };
    delete process.env.NO_PROXY;
    delete process.env.no_proxy;
    const via = `http://127.0.0.1:${(proxy.address() as any).port}`;
    process.env.HTTP_PROXY = via;
    process.env.http_proxy = via;
    try {
      await fetchFile(`http://127.0.0.1:${port}/f`, {}, onlyV4Loopback);
      expect(seen).toEqual([]);
      expect(hits).toEqual(['/f']);
    } finally {
      process.env = saved;
      await new Promise((r) => proxy.close(r));
    }
  });

  it('follows an allowed relative redirect', async () => {
    await fetchFile(`http://127.0.0.1:${port}/r?to=/f`, {}, onlyV4Loopback);
    expect(hits).toEqual(['/r?to=/f', '/f']);
  });

  it.each([
    'http://10.0.0.5/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:10.0.0.5]/',
  ])('checks the redirect target %s', async (to) => {
    await expect(
      fetchFile(
        `http://127.0.0.1:${port}/r?to=${encodeURIComponent(to)}`,
        {},
        onlyV4Loopback,
      ),
    ).rejects.toThrow(/public address/);
    expect(hits).toHaveLength(1);
  });

  it('checks the scheme of a redirect target', async () => {
    await expect(
      fetchFile(
        `http://127.0.0.1:${port}/r?to=file:///etc/passwd`,
        {},
        onlyV4Loopback,
      ),
    ).rejects.toThrow(/non-http/);
  });

  it('stops a redirect loop', async () => {
    await expect(
      fetchFile(`http://127.0.0.1:${port}/loop`, {}, onlyV4Loopback),
    ).rejects.toThrow(/Too many redirects/);
    expect(hits).toHaveLength(11);
  });

  it('fails on an error status instead of returning the error page', async () => {
    await expect(
      fetchFile(`http://127.0.0.1:${port}/missing`, {}, onlyV4Loopback),
    ).rejects.toThrow(/404/);
  });

  it('verifies TLS certificates', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-'));
    const key = path.join(dir, 'k.pem');
    const cert = path.join(dir, 'c.pem');
    execFileSync(
      'openssl',
      // self-signed certificate for the test only
      `req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -keyout ${key} -out ${cert}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    );
    const tls = https.createServer(
      { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
      (_req, res) => res.end('x'),
    );
    await new Promise<void>((r) => tls.listen(0, '127.0.0.1', r));
    const p = (tls.address() as any).port;
    try {
      await expect(
        fetchFile(`https://127.0.0.1:${p}/`, {}, onlyV4Loopback),
      ).rejects.toThrow(/certificate/i);
    } finally {
      await new Promise((r) => tls.close(r));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  describe('limits and switch', () => {
    const saved = { ...process.env };
    afterEach(() => {
      process.env = { ...saved };
    });

    it('refuses a file bigger than WAHA_FILE_URL_MAX_SIZE', async () => {
      process.env.WAHA_FILE_URL_MAX_SIZE = '100';
      await expect(
        fetchFile(`http://127.0.0.1:${port}/big`, {}, onlyV4Loopback),
      ).rejects.toThrow(/maxContentLength/);
    });

    it('accepts the same file under the limit', async () => {
      process.env.WAHA_FILE_URL_MAX_SIZE = '5000';
      const res = await fetchFile(
        `http://127.0.0.1:${port}/big`,
        {},
        onlyV4Loopback,
      );
      expect(res.buffer.length).toBe(1000);
    });

    it('times out with WAHA_FILE_URL_TIMEOUT', async () => {
      process.env.WAHA_FILE_URL_TIMEOUT = '300';
      await expect(
        fetchFile(`http://127.0.0.1:${port}/slow`, {}, onlyV4Loopback),
      ).rejects.toThrow(/timeout|cancel|abort/i);
    });

    it('times out a download that keeps dripping bytes', async () => {
      process.env.WAHA_FILE_URL_TIMEOUT = '300';
      const started = Date.now();
      await expect(
        fetchFile(`http://127.0.0.1:${port}/drip`, {}, onlyV4Loopback),
      ).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(2000);
    });

    it('treats an unreadable ALLOW_PRIVATE value as false', async () => {
      process.env.WAHA_FILE_URL_ALLOW_PRIVATE = 'yes';
      await expect(fetchBuffer(`http://127.0.0.1:${port}/f`)).rejects.toThrow(
        /public address/,
      );
      await expect(
        fetchBuffer(`http://localtest.me:${port}/f`),
      ).rejects.toThrow();
    });

    it('falls back to the default for a timeout beyond the timer limit', async () => {
      process.env.WAHA_FILE_URL_TIMEOUT = '3000000000';
      const res = await fetchFile(
        `http://127.0.0.1:${port}/big`,
        {},
        onlyV4Loopback,
      );
      expect(res.buffer.length).toBe(1000);
    });

    it('allows a private address only with WAHA_FILE_URL_ALLOW_PRIVATE', async () => {
      await expect(fetchBuffer(`http://127.0.0.1:${port}/f`)).rejects.toThrow(
        /public address/,
      );
      process.env.WAHA_FILE_URL_ALLOW_PRIVATE = 'true';
      const buffer = await fetchBuffer(`http://127.0.0.1:${port}/f`);
      expect(buffer.length).toBeGreaterThan(0);
    });

    it('keeps refusing other schemes when private addresses are allowed', async () => {
      process.env.WAHA_FILE_URL_ALLOW_PRIVATE = 'true';
      await expect(fetchBuffer('file:///etc/passwd')).rejects.toThrow(
        /non-http/,
      );
    });
  });
});
