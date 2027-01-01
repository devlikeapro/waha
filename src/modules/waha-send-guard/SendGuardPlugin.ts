import { PluginEvent } from '@waha/core/abc/session.plugin.events';
import { SessionPlugin } from '@waha/core/abc/session.plugin';
import { WAHAEvents } from '@waha/structures/enums.dto';
import { WASessionStatusBody } from '@waha/structures/webhooks.dto';
import { Observable } from 'rxjs';

import { SendGuardService } from './SendGuardService';

export interface SendGuardPluginDeps {
  guard: SendGuardService;
}

/**
 * Feeds the guardrails with what happens in the session:
 * known contacts (incoming / phone messages) and WhatsApp restriction signals.
 */
export class SendGuardPlugin extends SessionPlugin<null, SendGuardPluginDeps> {
  @PluginEvent(WAHAEvents.MESSAGE_ANY)
  onMessage(events$: Observable<any>) {
    events$.subscribe((message) => {
      const chatId = message?.fromMe ? message?.to : message?.from;
      if (!chatId) {
        return;
      }
      let promise: Promise<void>;
      if (message.fromMe) {
        promise = this.deps.guard.markOutgoingContact(
          this.session.name,
          chatId,
        );
      } else {
        promise = this.deps.guard.markIncoming(this.session.name, chatId);
      }
      promise.catch((error) =>
        this.logger.debug({ err: error }, 'Send guard failed to track message'),
      );
    });
  }

  @PluginEvent(WAHAEvents.SESSION_STATUS)
  onSessionStatus(events$: Observable<WASessionStatusBody>) {
    events$.subscribe((body) => {
      if (!body?.data) {
        return;
      }
      this.deps.guard
        .onRestrictionSignal(this.session.name, body.data)
        .catch((error) =>
          this.logger.debug(
            { err: error },
            'Send guard failed to handle status',
          ),
        );
    });
  }
}
