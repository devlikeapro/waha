import ChatwootClient, {
  contact_conversations,
} from '@devlikeapro/chatwoot-sdk';
import { ILogger } from '@waha/apps/app_sdk/ILogger';
import {
  ChatWootAPIConfig,
  ChatWootInboxAPI,
} from '@waha/apps/chatwoot/client/interfaces';
import type { conversation } from '@devlikeapro/chatwoot-sdk/dist/models/conversation';
import { ConversationSelector } from '@waha/apps/chatwoot/services/ConversationSelector';

export type ConversationResult = Pick<conversation, 'id' | 'account_id'>;

export interface ContactIds {
  id: number;
  sourceId: string;
}

export class ConversationService {
  constructor(
    private config: ChatWootAPIConfig,
    private accountAPI: ChatwootClient,
    private inboxAPI: ChatWootInboxAPI,
    private selector: ConversationSelector,
    private logger: ILogger,
  ) {}

  public async find(contact: ContactIds): Promise<ConversationResult | null> {
    const result: { payload: contact_conversations } =
      (await this.accountAPI.contacts.listConversations({
        accountId: this.config.accountId,
        id: contact.id,
      })) as any;
    const conversations = result.payload;
    const conversation = this.selector.select(conversations);
    if (conversation) {
      this.logger.debug(
        `Found existing conversation.id: ${conversation.id} for contact.id: ${contact.id}, contact.sourceId: ${contact.sourceId}`,
      );
    }
    return conversation;
  }

  private async create(contact: ContactIds): Promise<ConversationResult> {
    const conversation = await this.inboxAPI.conversations.create({
      inboxIdentifier: this.config.inboxIdentifier,
      contactIdentifier: contact.sourceId,
    });
    this.logger.debug(
      `Created conversation.id: ${conversation.id} for contact.id: ${contact.id}, contact.sourceId: ${contact.sourceId}`,
    );
    return conversation;
  }

  async upsert(contact: ContactIds): Promise<ConversationResult> {
    let conversation = await this.find(contact);
    if (!conversation) {
      conversation = await this.create(contact);
    }
    return conversation;
  }

  async markAsRead(conversationId: number, sourceId: string): Promise<void> {
    try {
      await this.inboxAPI.conversations.updateLastSeen({
        inboxIdentifier: this.config.inboxIdentifier,
        contactIdentifier: sourceId,
        conversationId: conversationId,
      });
      this.logger.info(
        `Marked conversation.id: ${conversationId} as read in inbox: ${this.config.inboxIdentifier} for contact: ${sourceId}`,
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Error marking conversation.id: ${conversationId} as read: ${reason}`,
      );
      throw error;
    }
  }

  /**
   * Marks the conversation as seen by the agent - clears its unread count.
   * markAsRead only moves the contact's last seen.
   */
  async markAsSeenByAgent(conversationId: number): Promise<void> {
    await this.accountAPI.conversations.updateLastSeen({
      accountId: this.config.accountId,
      conversationId: conversationId,
    });
    this.logger.info(
      `Marked conversation.id: ${conversationId} as seen by the agent`,
    );
  }

  async resolve(conversationId: number): Promise<any> {
    return this.accountAPI.conversations.toggleStatus({
      accountId: this.config.accountId,
      conversationId: conversationId,
      data: {
        status: 'resolved',
      },
    });
  }
}
