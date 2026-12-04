import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SessionManager } from '@waha/core/abc/manager.abc';
import type { WhatsappSession } from '@waha/core/abc/session.abc';
import { WHATSAPP_DEFAULT_SESSION_NAME } from '@waha/structures/base.dto';
import { WAHASessionStatus } from '@waha/structures/enums.dto';
import { Observable } from 'rxjs';

import { SendGuardService } from './SendGuardService';

// Routes that send a message to a chat - "METHOD path" as express matched it
const SEND_ROUTES = new Set([
  'POST /api/sendText',
  'GET /api/sendText',
  'POST /api/sendImage',
  'POST /api/sendFile',
  'POST /api/sendVoice',
  'POST /api/sendVideo',
  'POST /api/sendSticker',
  'POST /api/send/link-custom-preview',
  'POST /api/sendButtons',
  'POST /api/sendList',
  'POST /api/forwardMessage',
  'POST /api/sendPoll',
  'POST /api/sendLocation',
  'POST /api/sendContactVcard',
  'POST /api/send/buttons/reply',
  'POST /api/reply',
  'POST /api/sendLinkPreview',
  'POST /api/:session/events',
]);

// Routes that check whether a phone number is on WhatsApp
const CHECK_ROUTES = new Set([
  'GET /api/contacts/check-exists',
  'GET /api/checkNumberStatus',
]);

function routeKey(req: any): string | null {
  const path = req.route?.path;
  if (!path) {
    return null;
  }
  return `${req.method} ${String(path).replace(/\/$/, '')}`;
}

function sessionName(req: any): string {
  return (
    req.params?.session ??
    req.body?.session ??
    req.query?.session ??
    WHATSAPP_DEFAULT_SESSION_NAME
  );
}

function textLength(req: any): number {
  const source = req.body ?? {};
  const query = req.query ?? {};
  const text = source.text ?? source.caption ?? source.body ?? query.text ?? '';
  if (typeof text !== 'string') {
    return 0;
  }
  return text.length;
}

/**
 * Applies the anti-ban guardrails (SendGuardService) to the HTTP send / check-number routes, whatever the engine.
 */
@Injectable()
export class SendGuardInterceptor implements NestInterceptor {
  private manager: SessionManager | null = null;

  constructor(
    private guard: SendGuardService,
    private moduleRef: ModuleRef,
  ) {}

  private getWorkingSession(name: string): WhatsappSession | null {
    try {
      if (!this.manager) {
        this.manager = this.moduleRef.get(SessionManager, { strict: false });
      }
      const session = this.manager.getSession(name);
      if (session?.status !== WAHASessionStatus.WORKING) {
        return null;
      }
      return session;
    } catch (error) {
      return null;
    }
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest();
    const key = routeKey(req);
    if (!key) {
      return next.handle();
    }
    const isSend = SEND_ROUTES.has(key);
    const isCheck = CHECK_ROUTES.has(key);
    if (!isSend && !isCheck) {
      return next.handle();
    }
    const name = sessionName(req);
    const whatsapp = this.getWorkingSession(name);
    if (!whatsapp) {
      // not running / not WORKING - the handler answers with the usual error, nothing to count
      return next.handle();
    }
    if (isCheck) {
      await this.guard.beforeCheck(name);
      return next.handle();
    }
    const chatId = req.body?.chatId ?? req.query?.chatId ?? null;
    await this.guard.beforeSend(
      {
        session: name,
        chatId: chatId,
        textLength: textLength(req),
        typing: true,
      },
      whatsapp,
    );
    return next.handle();
  }
}
