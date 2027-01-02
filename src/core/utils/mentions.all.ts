import { isJidGroup } from '@waha/core/utils/jids';
import { UnprocessableEntityException } from '@nestjs/common';

const ALL = 'all';
// WhatsApp highlights only the lowercase "@all"
const ALL_TEXT_REGEX = /@all\b/;

export function mentionsAll(request: { mentions?: string[] }) {
  return request.mentions && request.mentions.includes(ALL);
}

export function validateRequestMentions(request: {
  chatId: string;
  mentions?: string[];
}) {
  if (!isJidGroup(request.chatId)) {
    throw new UnprocessableEntityException(
      `"mentions":["all"] can be used only in group chats, not in '${request.chatId}'`,
    );
  }
}

export function hasMentionAllText(text?: string): boolean {
  return ALL_TEXT_REGEX.test(text ?? '');
}
