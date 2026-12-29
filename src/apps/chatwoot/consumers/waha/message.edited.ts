import { Processor } from '@nestjs/bullmq';
import { JOB_CONCURRENCY } from '@waha/apps/app_sdk/constants';
import { QueueName } from '@waha/apps/chatwoot/consumers/QueueName';
import { EventData } from '@waha/apps/chatwoot/consumers/types';
import {
  ChatWootMessagePartial,
  ChatWootWAHABaseConsumer,
  IMessageInfo,
  MessageBaseHandler,
} from '@waha/apps/chatwoot/consumers/waha/base';
import { SessionManager } from '@waha/core/abc/manager.abc';
import { RMutexService } from '@waha/modules/rmutex/rmutex.service';
import { WAHAEvents } from '@waha/structures/enums.dto';
import {
  WAHAWebhookMessageEdited,
  WAMessageEditedBody,
} from '@waha/structures/webhooks.dto';
import { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { WAHASessionAPI } from '../../../app_sdk/waha/WAHASelf';
import {
  InteractiveMessage,
  MessageEdited,
  MessageToChatWootConverter,
  resolveProtoMessage,
} from '@waha/apps/chatwoot/messages/to/chatwoot';
import {
  botRichCoalescer,
  botRichKey,
  isBotChatId,
} from '@waha/apps/chatwoot/consumers/waha/botRichCoalescer';
import { TKey } from '@waha/apps/chatwoot/i18n/templates';
import { EngineHelper } from '@waha/apps/chatwoot/waha';

@Processor(QueueName.WAHA_MESSAGE_EDITED, { concurrency: JOB_CONCURRENCY })
export class WAHAMessageEditedConsumer extends ChatWootWAHABaseConsumer {
  constructor(
    protected readonly manager: SessionManager,
    log: PinoLogger,
    rmutex: RMutexService,
  ) {
    super(manager, log, rmutex, 'WAHAMessageEditedConsumer');
  }

  GetChatId(event: WAHAWebhookMessageEdited): string {
    return EngineHelper.ChatID(event.payload);
  }

  protected ShouldUseMutex(job: Job<EventData, any, WAHAEvents>): boolean {
    // Bot rich-response edits must run while the original message is being
    // held by the coalescer, otherwise they queue behind the chat mutex and
    // each edit becomes a separate ChatWoot message.
    const event: WAHAWebhookMessageEdited = job.data.event as any;
    return !isBotChatId(this.GetChatId(event));
  }

  async Process(
    job: Job<EventData, any, WAHAEvents>,
    info: IMessageInfo,
  ): Promise<any> {
    const container = await this.DIContainer(job, job.data.app);
    const event: WAHAWebhookMessageEdited = job.data.event as any;
    const session = new WAHASessionAPI(event.session, container.WAHASelf());
    const handler = new MessageEditedHandler(
      job,
      container.MessageMappingService(),
      container.ContactConversationService(),
      container.Logger(),
      info,
      session,
      container.Locale(),
      container.WAHASelf(),
      container.OutgoingMode(),
    );
    return await handler.handle(event.payload);
  }
}

class MessageEditedHandler extends MessageBaseHandler<WAMessageEditedBody> {
  private coalescedContent: string | null = null;

  async handle(payload: WAMessageEditedBody): Promise<any> {
    const chatId = EngineHelper.ChatID(payload as any);
    if (isBotChatId(chatId) && payload.editedMessageId) {
      const protoMessage = resolveProtoMessage(payload._data);
      const interactive = new InteractiveMessage(this.l).convert(
        payload as any,
        protoMessage,
      );
      if (interactive?.content) {
        const key = botRichKey(
          this.job.data.app,
          chatId,
          payload.editedMessageId,
        );
        const coalesced = await botRichCoalescer.joinEdited(
          key,
          interactive.content,
        );
        if (coalesced.suppress) {
          this.logger.debug(
            `Coalesced bot rich-response edit into the original message: ${payload.editedMessageId}`,
          );
          return null;
        }
        this.coalescedContent = coalesced.content;
      }
    }
    return super.handle(payload);
  }

  protected async getMessage(
    payload: WAMessageEditedBody,
  ): Promise<ChatWootMessagePartial> {
    if (this.coalescedContent) {
      const content = this.l
        .key(TKey.MESSAGE_EDITED_IN_WHATSAPP)
        .render({ text: this.coalescedContent });
      return { content: content, attachments: [], private: undefined };
    }
    const protoMessage = resolveProtoMessage(payload._data);
    const converter: MessageToChatWootConverter = new MessageEdited(this.l);
    return converter.convert(payload, protoMessage);
  }

  getReplyToWhatsAppID(payload: WAMessageEditedBody): string {
    return payload.editedMessageId;
  }
}
