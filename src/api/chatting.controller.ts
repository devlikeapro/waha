import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import {
  GetChatMessagesFilter,
  ReadChatMessagesQuery,
  transformAck,
} from '@waha/structures/chats.dto';
import { SendButtonsRequest } from '@waha/structures/chatting.buttons.dto';
import { SendListRequest } from '@waha/structures/chatting.list.dto';
import {
  PixChargeRequest,
  PixKeyRequest,
} from '@waha/structures/chatting.pix.dto';

import { SessionManager } from '../core/abc/manager.abc';
import {
  ChatRequest,
  CheckNumberStatusQuery,
  GetMessageQuery,
  MessageButtonReply,
  MessageContactVcardRequest,
  MessageFileRequest,
  MessageForwardRequest,
  MessageImageRequest,
  MessageLinkCustomPreviewRequest,
  MessageLinkPreviewRequest,
  MessageLocationRequest,
  MessagePollRequest,
  MessagePollVoteRequest,
  MessageReactionRequest,
  MessageReplyRequest,
  MessageStarRequest,
  MessageStickerRequest,
  MessageTextQuery,
  MessageTextRequest,
  MessageVideoRequest,
  MessageVoiceRequest,
  NewMessageIDResponse,
  SendSeenRequest,
  SendSeenType,
  WANumberExistResult,
} from '../structures/chatting.dto';
import { WAMessage } from '../structures/responses.dto';
import {
  hasMentionAllText,
  mentionsAll,
  validateRequestMentions,
} from '@waha/core/utils/mentions.all';
import {
  SessionApiParam,
  WorkingSessionParam,
} from '@waha/nestjs/params/SessionApiParam';
import { WhatsappSession } from '@waha/core/abc/session.abc';
import { PoliciesGuard } from '@waha/core/auth/policies.guard';
import { CheckPolicies } from '@waha/core/auth/policies.decorator';
import {
  CanSession,
  FromBody,
  FromParam,
  FromQuery,
} from '@waha/core/auth/policies';

import { Action } from '@waha/core/auth/casl.types';

@ApiSecurity('api_key')
@Controller('api')
@ApiTags('📤 Chatting')
@UseGuards(PoliciesGuard)
export class ChattingController {
  constructor(private manager: SessionManager) {}

  @Post('/sendText')
  @ApiOperation({ summary: 'Send a text message' })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendText(@Body() request: MessageTextRequest): Promise<WAMessage> {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    if (mentionsAll(request)) {
      validateRequestMentions(request);
      request.mentions = await whatsapp.resolveMentionsAll(request.chatId);
      request.mentionAll = hasMentionAllText(request.text);
    }
    return whatsapp.sendText(request);
  }

  @Post('/sendImage')
  @ApiOperation({
    summary: 'Send an image',
    description:
      'Either from an URL or base64 data - look at the request schemas for details.',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendImage(@Body() request: MessageImageRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    if (mentionsAll(request)) {
      validateRequestMentions(request);
      request.mentions = await whatsapp.resolveMentionsAll(request.chatId);
      request.mentionAll = hasMentionAllText(request.caption);
    }
    return whatsapp.sendImage(request);
  }

  @Post('/sendFile')
  @ApiOperation({
    summary: 'Send a file',
    description:
      'Either from an URL or base64 data - look at the request schemas for details.',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendFile(@Body() request: MessageFileRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    if (mentionsAll(request)) {
      validateRequestMentions(request);
      request.mentions = await whatsapp.resolveMentionsAll(request.chatId);
      request.mentionAll = hasMentionAllText(request.caption);
    }
    return whatsapp.sendFile(request);
  }

  @Post('/sendVoice')
  @ApiOperation({
    summary: 'Send an voice message',
    description:
      'Either from an URL or base64 data - look at the request schemas for details.',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendVoice(@Body() request: MessageVoiceRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendVoice(request);
  }

  @Post('/sendVideo')
  @ApiOperation({
    summary: 'Send a video',
    description:
      'Either from an URL or base64 data - look at the request schemas for details.',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendVideo(@Body() request: MessageVideoRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    if (mentionsAll(request)) {
      validateRequestMentions(request);
      request.mentions = await whatsapp.resolveMentionsAll(request.chatId);
      request.mentionAll = hasMentionAllText(request.caption);
    }
    return whatsapp.sendVideo(request);
  }

  @Post('/sendSticker')
  @ApiOperation({
    summary: 'Send a sticker',
    description:
      'The image will not be converted. It must already be in WebP format. PNG and JPEG are not supported.',
  })
  @ApiBody({
    type: MessageStickerRequest,
    examples: {
      url: {
        summary: 'From URL',
        value: {
          session: 'default',
          chatId: '111111111111111@lid',
          reply_to: null,
          file: {
            url: 'https://www.gstatic.com/webp/gallery/1.webp',
          },
        },
      },
      base64webp: {
        summary: 'From base64 WebP',
        value: {
          session: 'default',
          chatId: '111111111111111@lid',
          reply_to: null,
          file: {
            mimetype: 'image/webp',
            data: 'your-base64-data-of-webp',
          },
        },
      },
      sound: {
        summary: 'Sound sticker (WebP + Opus)',
        value: {
          session: 'default',
          chatId: '11111111111@c.us',
          file: { mimetype: 'image/webp', data: 'your-base64-data-of-webp' },
          audio: { mimetype: 'audio/ogg; codecs=opus', data: 'your-base64-opus' },
        },
      },
    },
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendSticker(@Body() request: MessageStickerRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendSticker(request);
  }

  @Post('/send/link-custom-preview')
  @ApiOperation({
    summary: 'Send a text message with a CUSTOM link preview.',
    description:
      'You can use regular /api/sendText if you wanna send auto-generated link preview.',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendLinkCustomPreview(
    @Body() request: MessageLinkCustomPreviewRequest,
  ): Promise<any> {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    if (!request.text.includes(request.preview.url)) {
      throw new Error(
        '"text" must include the URL provided in the "preview.url"',
      );
    }
    return whatsapp.sendLinkCustomPreview(request);
  }

  @Post('/sendButtons')
  @ApiOperation({
    summary: 'Send buttons message (interactive)',
    description: 'Send Buttons',
    deprecated: true,
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendButtons(@Body() request: SendButtonsRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendButtons(request);
  }

  @Post('/sendList')
  @ApiOperation({
    summary: 'Send a list message (interactive)',
    description: 'Send a List message with sections and rows',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendList(@Body() request: SendListRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendList(request);
  }

  @Post('/send/pix/key')
  @ApiOperation({
    summary: 'Send a PIX key (interactive)',
    description:
      'Send a PIX key card with a native "Copy PIX key" button (Brazil payments)',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendPixKey(@Body() request: PixKeyRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendPixKey(request);
  }

  @Post('/send/pix/charge')
  @ApiOperation({
    summary: 'Send a PIX charge (interactive)',
    description:
      'Send a PIX charge card with the amount, items and a native "Copy PIX code" button (Brazil payments)',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendPixCharge(@Body() request: PixChargeRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendPixCharge(request);
  }

  @Post('/forwardMessage')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async forwardMessage(
    @Body() request: MessageForwardRequest,
  ): Promise<WAMessage> {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return await whatsapp.forwardMessage(request);
  }

  @Post('/sendSeen')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendSeen(@Body() chat: SendSeenRequest) {
    const hasMessageId = chat.messageIds?.length > 0 || Boolean(chat.messageId);
    chat.type = chat.type ?? SendSeenType.READ;
    if (!Object.values(SendSeenType).includes(chat.type)) {
      const types = Object.values(SendSeenType).join(', ');
      throw new BadRequestException(`'type' must be one of: ${types}`);
    }
    if (chat.type === SendSeenType.PLAYED && !hasMessageId) {
      throw new BadRequestException(`'messageIds' are required for 'played'`);
    }
    if (!hasMessageId) {
      const whatsapp = await this.manager.getWorkingSession(chat.session);
      const query: ReadChatMessagesQuery = {
        messages: null,
        days: 7,
      };
      return whatsapp.readChatMessages(chat.chatId, query);
    }
    const whatsapp = await this.manager.getWorkingSession(chat.session);
    return whatsapp.sendSeen(chat);
  }

  @Post('/startTyping')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async startTyping(@Body() chat: ChatRequest) {
    // It's infinitive action
    const whatsapp = await this.manager.getWorkingSession(chat.session);
    await whatsapp.startTyping(chat);
    return { result: true };
  }

  @Post('/stopTyping')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async stopTyping(@Body() chat: ChatRequest) {
    const whatsapp = await this.manager.getWorkingSession(chat.session);
    await whatsapp.stopTyping(chat);
    return { result: true };
  }

  @Put('/reaction')
  @ApiOperation({ summary: 'React to a message with an emoji' })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async setReaction(@Body() request: MessageReactionRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.setReaction(request);
  }

  @Put('/star')
  @ApiOperation({ summary: 'Star or unstar a message' })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async setStar(@Body() request: MessageStarRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    await whatsapp.setStar(request);
    return;
  }

  @Post('/sendPoll')
  @ApiOperation({
    summary: 'Send a poll with options',
    description: 'You can use it as buttons or list replacement',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendPoll(@Body() request: MessagePollRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendPoll(request);
  }

  @Post('/sendPollVote')
  @ApiOperation({
    summary: 'Vote on a poll',
    description: 'Cast vote(s) on an existing poll message',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new WAHAValidationPipe())
  async sendPollVote(@Body() request: MessagePollVoteRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendPollVote(request);
  }

  @Post('/sendLocation')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendLocation(@Body() request: MessageLocationRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendLocation(request);
  }

  @Post('/sendContactVcard')
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendContactVcard(@Body() request: MessageContactVcardRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendContactVCard(request);
  }

  @Post('/send/buttons/reply')
  @ApiOperation({
    summary: 'Reply on a button message',
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async sendButtonsReply(@Body() request: MessageButtonReply) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendButtonsReply(request);
  }

  @Get('/sendText')
  @ApiOperation({ summary: 'Send a text message', deprecated: true })
  @CheckPolicies(CanSession(Action.Send, FromQuery('session')))
  async sendTextGet(@Query() query: MessageTextQuery) {
    const whatsapp = await this.manager.getWorkingSession(query.session);
    const msg = new MessageTextRequest();
    msg.chatId = query.phone;
    msg.text = query.text;
    return whatsapp.sendText(msg);
  }

  @Get('/messages')
  @ApiOperation({
    summary: 'Get messages in a chat',
    description: 'DEPRECATED. Use "GET /api/chats/{id}/messages" instead',
    deprecated: true,
  })
  @CheckPolicies(CanSession(Action.Read, FromQuery('session')))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async getMessages(
    @Query() query: GetMessageQuery,
    @Query() filter: GetChatMessagesFilter,
  ) {
    filter = transformAck(filter);
    const whatsapp = await this.manager.getWorkingSession(query.session);
    return whatsapp.getChatMessages(query.chatId, query, filter);
  }

  @Get('/checkNumberStatus')
  @ApiOperation({
    summary: 'Check number status',
    description: 'DEPRECATED. Use "POST /contacts/check-exists" instead',
    deprecated: true,
  })
  @CheckPolicies(CanSession(Action.Read, FromQuery('session')))
  async DEPRECATED_checkNumberStatus(
    @Query() request: CheckNumberStatusQuery,
  ): Promise<WANumberExistResult> {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.checkNumberStatus(request);
  }

  @Post('/reply')
  @ApiOperation({
    summary:
      'DEPRECATED - you can set "reply_to" field when sending text, image, etc',
    deprecated: true,
  })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async reply(@Body() request: MessageReplyRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.reply(request);
  }

  @Post('/sendLinkPreview')
  @ApiOperation({ deprecated: true })
  @CheckPolicies(CanSession(Action.Send, FromBody('session')))
  async sendLinkPreview_DEPRECATED(@Body() request: MessageLinkPreviewRequest) {
    const whatsapp = await this.manager.getWorkingSession(request.session);
    return whatsapp.sendLinkPreview(request);
  }

  @Get('/:session/new-message-id')
  @SessionApiParam
  @ApiOperation({ summary: 'Generate a new message ID' })
  @CheckPolicies(CanSession(Action.Read, FromParam('session')))
  async getNewMessageId(
    @WorkingSessionParam session: WhatsappSession,
  ): Promise<NewMessageIDResponse> {
    const id = await session.generateNewMessageId();
    return { id: id };
  }
}
