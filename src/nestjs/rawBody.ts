import { IncomingMessage } from 'http';

export type RawBodyRequest = IncomingMessage & { rawBody?: Buffer };

/**
 * Keep the raw JSON body on the request (body-parser "verify" hook),
 * so incoming webhooks can check an HMAC signature over the exact bytes
 */
export function KeepRawBody(req: RawBodyRequest, _res: any, buf: Buffer) {
  req.rawBody = buf;
}
