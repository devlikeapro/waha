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
import { WAHASessionAPI } from '@waha/apps/app_sdk/waha/WAHASelf';
import { SessionManager } from '@waha/core/abc/manager.abc';
import { parseMessageIdSerialized } from '@waha/core/utils/ids';
import { toCusFormat } from '@waha/core/utils/jids';
import { RMutexService } from '@waha/modules/rmutex/rmutex.service';
import { WAHAEvents } from '@waha/structures/enums.dto';
import { WAMessage } from '@waha/structures/responses.dto';
import { WAHAWebhookMessageAny } from '@waha/structures/webhooks.dto';
import { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import {
  FacebookAdMessage,
  EventMessage,
  PixChargeMessage,
  PixKeyMessage,
  LocationMessage,
  MessageToChatWootConverter,
  PollMessage,
  ListMessage,
  ShareContactMessage,
  StatusReplyMessage,
  TextMessage,
  UnsupportedMessage,
  AlbumMessage,
  resolveProtoMessage,
} from '@waha/apps/chatwoot/messages/to/chatwoot';
import { EngineHelper } from '@waha/apps/chatwoot/waha';
import { HasMediaWithNoMediaMessage } from '@waha/apps/chatwoot/messages/to/chatwoot/HasMediaWithNoMediaMessage';
import { Conversation } from '@waha/apps/chatwoot/client/Conversation';
import { ShouldMarkAsReadOnPhoneReply } from '@waha/apps/chatwoot/consumers/waha/message.any.utils';
import {
  DualUploadParentId,
  IsDualUploadCopy,
  IsHDPhoto,
} from '@waha/apps/chatwoot/consumers/waha/message.any.hd.utils';
import { ChatWootHighDefinitionMediaMode } from '@waha/apps/chatwoot/dto/config.dto';
import { TKey } from '@waha/apps/chatwoot/i18n/templates';

@Processor(QueueName.WAHA_MESSAGE_ANY, { concurrency: JOB_CONCURRENCY })
export class WAHAMessageAnyConsumer extends ChatWootWAHABaseConsumer {
  constructor(
    protected readonly manager: SessionManager,
    log: PinoLogger,
    rmutex: RMutexService,
  ) {
    super(manager, log, rmutex, 'WAHAMessageAnyConsumer');
  }

  GetChatId(event: WAHAWebhookMessageAny): string {
    return EngineHelper.ChatID(event.payload);
  }

  async Process(
    job: Job<EventData, any, WAHAEvents>,
    info: IMessageInfo,
  ): Promise<any> {
    const container = await this.DIContainer(job, job.data.app);
    const event: WAHAWebhookMessageAny = job.data.event as any;
    const session = new WAHASessionAPI(event.session, container.WAHASelf());
    const handler = new MessageAnyHandler(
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
    handler.markAsReadOnPhoneReply =
      container.ChatWootConfig().conversations.markAsReadOnPhoneReply;
    handler.highDefinitionMediaMode =
      container.ChatWootConfig().conversations.highDefinitionMediaMode;
    return await handler.handle(event.payload);
  }
}

export class MessageAnyHandler extends MessageBaseHandler<WAMessage> {
  public shouldLogUnsupported: boolean = false;
  public markAsReadOnPhoneReply: boolean = false;
  public highDefinitionMediaMode: ChatWootHighDefinitionMediaMode =
    ChatWootHighDefinitionMediaMode.PRIVATE_NOTE;

  async handle(payload: WAMessage) {
    const skip =
      this.highDefinitionMediaMode === ChatWootHighDefinitionMediaMode.SKIP;
    if (
      skip &&
      IsDualUploadCopy(payload) &&
      (await this.shouldSkipCopy(payload))
    ) {
      this.logger.debug(
        `Skipping HD copy '${payload.id}' of an already sent media message`,
      );
      return null;
    }
    return super.handle(payload);
  }

  private async shouldSkipCopy(payload: WAMessage): Promise<boolean> {
    if (!IsHDPhoto(payload)) {
      return true;
    }
    // If the standard photo never reached this chat, the HD upload is the only copy.
    const parentId = DualUploadParentId(payload);
    if (typeof parentId !== 'string' || !parentId) {
      return false;
    }
    const key = parseMessageIdSerialized(payload.id);
    const parent = await this.mappingService.getChatWootMessage(
      { chat_id: toCusFormat(key.remoteJid), message_id: parentId },
      { matchChatId: true },
    );
    return !!parent;
  }

  protected async afterMessageCreated(
    payload: WAMessage,
    conversation: Conversation,
  ): Promise<void> {
    if (!this.markAsReadOnPhoneReply) {
      return;
    }
    if (this.historyMessage) {
      return;
    }
    if (!ShouldMarkAsReadOnPhoneReply(payload)) {
      return;
    }
    await this.repo.markConversationAsSeenByAgent(conversation.conversationId);
  }

  protected async getMessage(
    payload: WAMessage,
  ): Promise<ChatWootMessagePartial> {
    const msg = await this.convertMessage(payload);
    if (this.highDefinitionMediaMode === ChatWootHighDefinitionMediaMode.SKIP) {
      return msg;
    }
    if (IsDualUploadCopy(payload)) {
      // HD copy of a photo or video - mark it with a title
      msg.content = this.l
        .key(TKey.WHATSAPP_MESSAGE_HD_NOTE)
        .render({ text: msg.content });
      if (
        this.highDefinitionMediaMode ===
        ChatWootHighDefinitionMediaMode.PRIVATE_NOTE
      ) {
        msg.private = true;
      }
      return msg;
    }
    return msg;
  }

  private async convertMessage(
    payload: WAMessage,
  ): Promise<ChatWootMessagePartial> {
    let converter: MessageToChatWootConverter;
    let msg: ChatWootMessagePartial;
    const protoMessage = resolveProtoMessage(payload._data);

    // Check for Facebook Ad first - but let it use the normal flow later
    converter = new FacebookAdMessage(this.l, this.logger);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new StatusReplyMessage(
      this.l,
      this.logger,
      this.waha,
      this.job,
      this.session,
    );
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new ShareContactMessage(this.l, this.logger);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new TextMessage(this.l, this.logger, this.waha, this.job);
    msg = await converter.convert(payload, null);
    if (msg) {
      return msg;
    }

    converter = new LocationMessage(this.l);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new PollMessage(this.l);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new ListMessage(this.l);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new EventMessage(this.l);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new PixKeyMessage(this.l, this.logger);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new PixChargeMessage(this.l, this.logger);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new AlbumMessage(this.l);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new HasMediaWithNoMediaMessage(this.l, this.job);
    msg = await converter.convert(payload, protoMessage);
    if (msg) {
      return msg;
    }

    converter = new UnsupportedMessage(this.l, this.job);
    msg = await converter.convert(payload, protoMessage);
    if (this.shouldLogUnsupported) {
      this.logger.warn(
        `UnsupportedMessage:\n${JSON.stringify(payload, null, 2)}`,
      );
    }
    return msg;
  }

  getReplyToWhatsAppID(payload: WAMessage): string {
    // HD copy - reply to the standard quality message
    if (IsDualUploadCopy(payload)) {
      // A photo kept in skip mode has no original in this chat.
      if (
        this.highDefinitionMediaMode === ChatWootHighDefinitionMediaMode.SKIP
      ) {
        return undefined;
      }
      return DualUploadParentId(payload);
    }
    const replyTo = payload.replyTo;
    if (!replyTo) {
      return undefined;
    }
    if (!replyTo.id) {
      return undefined;
    }
    const key = parseMessageIdSerialized(replyTo.id, true);
    return key.id;
  }
}
