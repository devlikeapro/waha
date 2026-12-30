import { ChatWootAPIConfig } from '@waha/apps/chatwoot/client/interfaces';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDynamicObject } from '@waha/nestjs/validation/IsDynamicObject';
import { ConversationSort } from '@waha/apps/chatwoot/services/ConversationSelector';
import { ConversationStatus } from '@waha/apps/chatwoot/client/types';

export const DEFAULT_LOCALE = 'en-US';

export class ChatWootCommandsConfig {
  @IsBoolean()
  server: boolean = true;

  @IsOptional()
  @IsBoolean()
  queue?: boolean = false;
}

export enum LinkPreview {
  OFF = 'OFF',
  LQ = 'LG',
  HQ = 'HG',
}

export enum ChatWootOutgoingMode {
  PRIVATE_NOTE = 'private-note',
  MESSAGE = 'message',
}

export enum ChatWootHighDefinitionMediaMode {
  PRIVATE_NOTE = 'private-note',
  MESSAGE = 'message',
  SKIP = 'skip',
}

export class ChatWootConversationsConfig {
  @IsEnum(ConversationSort)
  sort: ConversationSort;

  @IsOptional()
  @IsEnum(ConversationStatus, { each: true })
  status: Array<ConversationStatus> | null;

  @ApiPropertyOptional({
    description:
      'Process message.ack events to mark ChatWoot conversations as read. Enabled by default.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  markAsRead?: boolean = true;

  @ApiPropertyOptional({
    description:
      'Mark ChatWoot conversations as seen by the agent (clear the unread count) when you reply from the phone. Enabled by default.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  markAsReadOnPhoneReply?: boolean = true;

  @ApiPropertyOptional({
    description:
      'Update Chatwoot message status (delivered/read) for messages sent from Chatwoot using WhatsApp acks. Disabled by default',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  syncMessageStatus?: boolean = false;

  @ApiPropertyOptional({
    description:
      'Send an agent reply that is a single emoji as a WhatsApp reaction.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  emojiReplyAsReaction?: boolean = true;

  @ApiPropertyOptional({
    description:
      'How to show messages sent from WhatsApp (not from ChatWoot): ' +
      "'private-note' (default) or 'message' - a regular outgoing message, as if an agent sent it.",
    enum: ChatWootOutgoingMode,
    default: ChatWootOutgoingMode.PRIVATE_NOTE,
  })
  @IsOptional()
  @IsEnum(ChatWootOutgoingMode)
  outgoing?: ChatWootOutgoingMode = ChatWootOutgoingMode.PRIVATE_NOTE;

  @ApiPropertyOptional({
    description:
      'How to show the HD copy of a photo or video that WhatsApp sends after the standard quality one: ' +
      "'private-note' (default) or 'message' - a reply to the standard quality message, 'skip' - do not show it.",
    enum: ChatWootHighDefinitionMediaMode,
    default: ChatWootHighDefinitionMediaMode.PRIVATE_NOTE,
  })
  @IsOptional()
  @IsEnum(ChatWootHighDefinitionMediaMode)
  highDefinitionMediaMode?: ChatWootHighDefinitionMediaMode =
    ChatWootHighDefinitionMediaMode.PRIVATE_NOTE;
}

export class ChatWootWebhookConfig {
  @ApiPropertyOptional({
    description:
      'Verify X-Chatwoot-Signature on requests Chatwoot sends to WAHA, using the inbox webhook secret. ' +
      'Requests with a missing or invalid signature are rejected. Disabled by default',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  verifySignature?: boolean = false;

  @ApiPropertyOptional({
    description:
      "Chatwoot API inbox webhook secret (Inbox settings - Configuration). Used when 'verifySignature' is enabled",
    nullable: true,
  })
  @IsOptional()
  @IsString()
  secret?: string | null = null;
}

export interface ChatWootConfig {
  templates: Record<string, string>;
  linkPreview: LinkPreview;
  commands: ChatWootCommandsConfig;
  conversations: ChatWootConversationsConfig;
}

export class ChatWootAppConfig implements ChatWootAPIConfig {
  @IsString()
  url: string;

  @IsNumber()
  accountId: number;

  @IsString()
  accountToken: string;

  @IsNumber()
  inboxId: number;

  @IsString()
  inboxIdentifier: string;

  @IsEnum(LinkPreview)
  @IsOptional()
  linkPreview?: LinkPreview = LinkPreview.OFF;

  @IsString()
  locale: string = DEFAULT_LOCALE;

  @IsOptional()
  @IsDynamicObject()
  templates?: Record<string, string>;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChatWootCommandsConfig)
  commands?: ChatWootCommandsConfig;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChatWootConversationsConfig)
  conversations?: ChatWootConversationsConfig;

  @IsOptional()
  @ValidateNested()
  @Type(() => ChatWootWebhookConfig)
  webhook?: ChatWootWebhookConfig;
}
