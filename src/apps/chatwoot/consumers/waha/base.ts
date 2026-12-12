import { conversation_message_create } from '@devlikeapro/chatwoot-sdk';
import type { generic_id } from '@devlikeapro/chatwoot-sdk/dist/models/generic_id';
import type { message } from '@devlikeapro/chatwoot-sdk/dist/models/message';
import { AppConsumer } from '@waha/apps/app_sdk/AppConsumer';
import { ILogger } from '@waha/apps/app_sdk/ILogger';
import { JobLoggerWrapper } from '@waha/apps/app_sdk/JobLoggerWrapper';
import { HasBeenRetried } from '@waha/apps/app_sdk/JobUtils';
import { ContactConversationService } from '@waha/apps/chatwoot/client/ContactConversationService';
import { Conversation } from '@waha/apps/chatwoot/client/Conversation';
import { MessageType, SendAttachment } from '@waha/apps/chatwoot/client/types';
import { WhatsAppChatIdKey } from '@waha/apps/chatwoot/consumers/mutex';
import { EventData } from '@waha/apps/chatwoot/consumers/types';
import { WhatsAppContactInfo } from '@waha/apps/chatwoot/contacts/WhatsAppContactInfo';
import { DIContainer } from '@waha/apps/chatwoot/di/DIContainer';
import { ChatWootAppNotFoundError } from '@waha/apps/chatwoot/errors';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import { WAHASelf, WAHASessionAPI } from '@waha/apps/app_sdk/waha/WAHASelf';
import {
  AppRepository,
  ChatwootMessage,
  MessageMappingService,
  WhatsAppMessage,
} from '@waha/apps/chatwoot/storage';
import { SessionManager } from '@waha/core/abc/manager.abc';
import { parseMessageIdSerialized } from '@waha/core/utils/ids';
import { RMutexService } from '@waha/modules/rmutex/rmutex.service';
import { WAHAEvents } from '@waha/structures/enums.dto';
import { MessageSource } from '@waha/structures/responses.dto';
import { sleep } from '@waha/utils/promiseTimeout';
import { Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { TKey } from '@waha/apps/chatwoot/i18n/templates';
import {
  isJidBroadcast,
  isJidGroup,
  isLidUser,
  toCusFormat,
} from '@waha/core/utils/jids';
import { EngineHelper } from '@waha/apps/chatwoot/waha';
import { EnsureSeconds } from '@waha/utils/timehelper';
import { CHATWOOT_MESSAGE_CALENDAR_THRESHOLD_SECONDS } from '@waha/apps/chatwoot/env';
import {
  ChatWootConfig,
  ChatWootOutgoingMode,
} from '@waha/apps/chatwoot/dto/config.dto';
import { clearContent } from '@waha/apps/chatwoot/consumers/utils';
import { SetExternalEcho } from '@waha/apps/chatwoot/api/webhook.guards';

export function ListenEventsForChatWoot(config: ChatWootConfig) {
  const events = [
    WAHAEvents.MESSAGE_ANY,
    WAHAEvents.MESSAGE_REACTION,
    WAHAEvents.MESSAGE_EDITED,
    WAHAEvents.MESSAGE_REVOKED,
    WAHAEvents.SESSION_STATUS,
    WAHAEvents.CALL_RECEIVED,
    WAHAEvents.CALL_ACCEPTED,
    WAHAEvents.CALL_REJECTED,
  ];
  const conversations = config.conversations;
  if (conversations.markAsRead || conversations.syncMessageStatus) {
    events.push(WAHAEvents.MESSAGE_ACK);
  }
  return events;
}

/**
 * Base class for ChatWoot WAHA consumers
 * Contains common logic for all WAHA consumers
 */
export abstract class ChatWootWAHABaseConsumer extends AppConsumer {
  protected appRepository: AppRepository;

  constructor(
    protected readonly manager: SessionManager,
    log: PinoLogger,
    rmutex: RMutexService,
    protected readonly consumerName: string,
  ) {
    super('ChatWoot', consumerName, log, rmutex);
  }

  protected ErrorHeaderKey(): TKey | null {
    return TKey.WHATSAPP_MESSAGE_RECEIVING_ERROR;
  }

  private async ProcessAndReportErrors(job) {
    const errorReportInfo = new MessageReportInfo();
    try {
      const result = await this.Process(job, errorReportInfo);
      await this.ReportErrorRecovered(errorReportInfo, job);
      return result;
    } catch (err) {
      if (err instanceof ChatWootAppNotFoundError) {
        this.logger.warn(err.message);
        throw err;
      }
      await this.ReportErrorForMessage(errorReportInfo, job, err);
      throw err;
    }
  }

  /**
   * Gets the DIContainer for the specified app.
   */
  protected async DIContainer(job: Job, appId: string): Promise<DIContainer> {
    const knex = this.manager.store.getWAHADatabase();
    this.appRepository = new AppRepository(knex);
    const logger = new JobLoggerWrapper(job, this.logger);
    const app = await this.appRepository.findEnabledAppById(appId);
    if (!app) {
      logger.warn(`Chatwoot app not found or disabled: ${appId}`);
      throw new ChatWootAppNotFoundError(appId);
    }
    return new DIContainer(app.pk, app.config, logger, knex);
  }

  abstract GetChatId(event: any): string;

  abstract Process(
    job: Job<EventData, any, WAHAEvents>,
    messageInfo: IMessageInfo,
  ): Promise<any>;

  ShouldProcess(event: any): boolean {
    return true;
  }

  async processJob(job: Job<EventData, any, WAHAEvents>): Promise<any> {
    const event = job.data.event as any;
    if (!this.ShouldProcess(event)) {
      return;
    }
    const key = WhatsAppChatIdKey(job.data.app, this.GetChatId(event));
    return await this.withMutex(job, key, () =>
      this.ProcessAndReportErrors(job),
    );
  }

  protected async ReportErrorForMessage(
    info: MessageReportInfo,
    job: Job,
    err: any,
  ) {
    const container = await this.DIContainer(job, job.data.app);
    let conversation: Conversation;
    if (info.conversationId) {
      conversation = container
        .ContactConversationService()
        .ConversationById(info.conversationId);
    } else {
      conversation = await container
        .ContactConversationService()
        .InboxNotifications();
    }

    const header: string = this.ErrorHeaderKey()
      ? container.Locale().key(this.ErrorHeaderKey()).render()
      : err.message || `${err}`;
    const reporter = container.ChatWootErrorReporter(job);
    await reporter.ReportError(
      conversation,
      header,
      info.type || MessageType.INCOMING,
      err,
    );
    throw err;
  }

  /**
   * Report a job as recovered after retries
   * This method will only send a report if the job has been retried (not on its first attempt)
   */
  protected async ReportErrorRecovered(info: MessageReportInfo, job: Job) {
    if (!HasBeenRetried(job)) {
      return;
    }

    const container = await this.DIContainer(job, job.data.app);
    let conversation: Conversation;
    if (info.conversationId) {
      conversation = container
        .ContactConversationService()
        .ConversationById(info.conversationId);
    } else {
      conversation = await container
        .ContactConversationService()
        .InboxNotifications();
    }

    const reporter = container.ChatWootErrorReporter(job);
    await reporter.ReportSucceeded(
      conversation,
      info.type || MessageType.INCOMING,
    );
  }
}

export interface IMessageInfo {
  onConversationId(id: number): void;

  onMessageType(type: MessageType): void;
}

export class MessageReportInfo implements IMessageInfo {
  public conversationId: number | null = null;
  public type: MessageType | null = null;

  onConversationId(id: number) {
    this.conversationId = id;
  }

  onMessageType(type: MessageType) {
    this.type = type;
  }
}

export interface ChatWootMessagePartial {
  content: string;
  attachments: SendAttachment[];
  private?: boolean;
}

export interface MessageBaseHandlerPayload {
  id: string;
  timestamp: number;
  from?: string;
  fromMe?: boolean;
  source?: MessageSource;
}

export abstract class MessageBaseHandler<
  Payload extends MessageBaseHandlerPayload,
> {
  constructor(
    protected job: Job,
    protected mappingService: MessageMappingService,
    protected repo: ContactConversationService,
    protected logger: ILogger,
    protected info: IMessageInfo,
    protected session: WAHASessionAPI,
    protected l: Locale,
    protected waha: WAHASelf,
    protected outgoingMode: ChatWootOutgoingMode,
  ) {}

  protected abstract getMessage(
    payload: Payload,
  ): Promise<ChatWootMessagePartial>;

  protected get historyMessage() {
    return false;
  }

  protected finalizeContent(content: string, payload: Payload): string {
    if (!content) {
      return content;
    }
    if (!payload.timestamp) {
      return content;
    }
    if (!this.historyMessage) {
      // Check if the message is recent enough to be considered current
      const now = EnsureSeconds(Date.now() / 1000);
      const messageAge = now - EnsureSeconds(payload.timestamp);
      const recent = messageAge <= CHATWOOT_MESSAGE_CALENDAR_THRESHOLD_SECONDS;
      if (recent) {
        return content;
      }
    }
    const date = this.l.ParseTimestamp(payload.timestamp);
    if (!date) {
      return content;
    }
    const timestamp = this.l.FormatHumanDate(date);
    return this.l.r('whatsapp.history.message.wrapper', {
      content: content,
      payload: payload,
      history: this.historyMessage,
      timestamp: timestamp,
    });
  }

  abstract getReplyToWhatsAppID(payload: Payload): string | undefined;

  protected get delayFromMeAPI() {
    return 3_000;
  }

  /**
   * Weather to add a tag to messages sent from me like via API or WhatsApp
   */
  protected get shouldAddFromTag() {
    return true;
  }

  async ShouldProcessMessage(payload: Payload): Promise<boolean> {
    const key = parseMessageIdSerialized(payload.id);
    const chatwoot = await this.mappingService.getChatWootMessage({
      chat_id: toCusFormat(key.remoteJid),
      message_id: key.id,
    });
    if (chatwoot) {
      return false;
    }
    return true;
  }

  async handle(payload: Payload): Promise<conversation_message_create | null> {
    // Find the type as soon as possible for error reporting
    const type = payload.fromMe ? MessageType.OUTGOING : MessageType.INCOMING;
    this.info.onMessageType(type);

    // Check if we have that message already in ChatWoot to avoid duplication
    // It also handles messages fromMe and ChatWoot (but does not if send via API)
    if (payload.fromMe && payload.source === MessageSource.API) {
      // Sleep a few seconds to save it to a database
      await sleep(this.delayFromMeAPI);
    }

    if (!(await this.ShouldProcessMessage(payload))) {
      const log = `Skipping existing message '${payload.id}' from WhatsApp`;
      this.logger.debug(log);
      return null;
    }
    const contactInfo = WhatsAppContactInfo(
      this.session,
      EngineHelper.ChatID(payload as any),
      this.l,
      EngineHelper.PhoneNumber(payload as any),
    );
    const conversation = await this.repo.ConversationByContact(contactInfo);
    this.info.onConversationId(conversation.conversationId);

    const message = await this.buildChatWootMessage(payload);
    const response = await conversation.send(message);
    this.logger.debug(
      `Created message as '${message.message_type}' from WhatsApp: ${response.id}`,
    );
    await this.saveMapping(response, payload);

    // Best effort: the message is already mapped, a retry would skip it and never run the hook again
    await this.afterMessageCreated(payload, conversation).catch((err) => {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Error after creating message in conversation.id: ${conversation.conversationId}: ${reason}`,
      );
    });

    // Clear attachments content to avoid saving it in the task result
    message.attachments = clearContent(message.attachments);
    return message;
  }

  /**
   * Runs after the message is created in ChatWoot and mapped
   */
  protected async afterMessageCreated(
    payload: Payload,
    conversation: Conversation,
  ): Promise<void> {}

  private async saveMapping(
    chatwootMessage: generic_id & message,
    whatsappMessage: MessageBaseHandlerPayload,
  ) {
    const chatwoot: Omit<ChatwootMessage, 'id'> = {
      timestamp: new Date(chatwootMessage.created_at * 1000),
      conversation_id: chatwootMessage.conversation_id,
      message_id: chatwootMessage.id,
    };
    const key = parseMessageIdSerialized(whatsappMessage.id);
    const whatsapp: WhatsAppMessage = {
      timestamp: new Date(whatsappMessage.timestamp * 1000),
      chat_id: toCusFormat(key.remoteJid),
      message_id: key.id,
      from_me: key.fromMe,
      participant: isJidGroup(key.remoteJid) ? key.participant : null,
    };
    await this.mappingService.map(chatwoot, whatsapp, 1);
    return;
  }

  private async buildChatWootMessage(
    payload: Payload,
  ): Promise<conversation_message_create> {
    const message = await this.getMessage(payload);
    let content = message.content;

    const chatId = EngineHelper.ChatID(payload);
    const manyParticipants = isJidGroup(chatId) || isJidBroadcast(chatId);

    let tag: string | undefined;
    if (payload.fromMe && manyParticipants) {
      // My member tag in that group (if any)
      const myTag: any = await this.session
        .getMyGroupParticipantTag(chatId)
        .catch(() => null);
      tag = myTag?.tag || undefined;
    }

    // Format the content if the message from me
    if (payload.fromMe) {
      if (this.shouldAddFromTag) {
        // Live messages - "Sent from / my tag / text"
        if (payload.source === MessageSource.APP) {
          const key = TKey.MESSAGE_FROM_WHATSAPP;
          content = this.l.key(key).render({ text: content, tag: tag });
        } else if (payload.source === MessageSource.API) {
          const key = TKey.MESSAGE_FROM_API;
          content = this.l.key(key).render({ text: content, tag: tag });
        }
      } else if (manyParticipants) {
        // History pull - just "my tag / text", no "Sent from" (we don't know where actually from)
        content = this.l.key(TKey.WHATSAPP_GROUP_MESSAGE_FROM_ME).render({
          text: content,
          tag: tag,
        });
      }
    }

    // Add participant name to group messages
    if (!payload.fromMe && manyParticipants) {
      const key = parseMessageIdSerialized(payload.id, true);
      const participant = toCusFormat(
        key.participant || (payload as any)._data?.participant,
      );
      let label = participant;
      let memberTag: any;
      if (participant) {
        try {
          const contactInfo = WhatsAppContactInfo(
            this.session,
            participant,
            this.l,
          );
          let name =
            (await contactInfo.SavedName().catch(() => null)) ||
            (await contactInfo.PushName().catch(() => null));
          const jid =
            (await contactInfo.JidId().catch(() => null)) || participant;
          if (!name && isLidUser(participant)) {
            // The push name can exist only on the original LID contact.
            const contact: any = await this.session
              .getContact(participant)
              .catch(() => null);
            name = contact?.name || contact?.pushName || contact?.pushname;
          }
          label = name ? `${name} (${jid})` : jid;
        } catch {
          // fall back to the raw participant id
        }
        memberTag = await this.session
          .getGroupParticipantTag(chatId, participant)
          .catch(() => null);
      }
      content = this.l.key(TKey.WHATSAPP_GROUP_MESSAGE).render({
        text: content,
        participant: label,
        tag: memberTag?.tag || undefined,
      });
    }
    const replyTo = await this.getReplyToChatWootMessageID(payload).catch(
      (err) => {
        this.logger.error(
          `WhatsApp => ChatWoot - error getting reply to message ID: ${err}`,
        );
        return undefined;
      },
    );

    // Send the message as a private note or as a regular message?
    let private_ = message.private;
    if (private_ === undefined) {
      switch (this.outgoingMode) {
        case ChatWootOutgoingMode.MESSAGE:
          // Regular outgoing message, not a note
          private_ = false;
          break;
        case ChatWootOutgoingMode.PRIVATE_NOTE:
        default: // no value - old config, treat it as PRIVATE_NOTE
          // Mark my messages as private notes
          private_ = Boolean(payload.fromMe);
          break;
      }
    }

    // Send the message as incoming or outgoing?
    let type: MessageType = MessageType.INCOMING;
    if (payload.fromMe) {
      // Any message from me is outgoing, private or not
      type = MessageType.OUTGOING;
    }
    if (private_) {
      // Private notes can only be sent as outgoing messages
      type = MessageType.OUTGOING;
    }

    content = this.finalizeContent(content, payload);
    const body: conversation_message_create = {
      content: content,
      message_type: type,
      private: private_,
      attachments: message.attachments as any,
      content_attributes: {
        in_reply_to: replyTo,
      },
    };
    if (payload.fromMe) {
      SetExternalEcho(body);
    }
    return body;
  }

  async getReplyToChatWootMessageID(
    payload: Payload,
  ): Promise<number | undefined> {
    const replyToWhatsAppID = this.getReplyToWhatsAppID(payload);
    if (!replyToWhatsAppID) {
      return;
    }
    const chatwoot = await this.mappingService.getChatWootMessage({
      chat_id: EngineHelper.ChatID(payload),
      message_id: replyToWhatsAppID,
    });
    return chatwoot?.message_id;
  }
}
