// One emoji: a flag, a keycap, or a pictograph with optional skin tone /
// variation selector, possibly joined with ZWJ (👨‍👩‍👧).
// Built with RegExp so the compile target (es2017) does not reject \p{...}.
const PICTO = '\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?';
const SINGLE_EMOJI = new RegExp(
  '^(?:' +
    '\\p{Regional_Indicator}{2}' +
    '|[#*0-9]\\uFE0F?\\u20E3' +
    `|${PICTO}(?:\\u200D${PICTO})*` +
    ')$',
  'u',
);

/**
 * Whether the text is exactly one emoji (surrounding spaces ignored)
 */
export function IsSingleEmoji(text: string | null | undefined): boolean {
  if (!text) {
    return false;
  }
  return SINGLE_EMOJI.test(text.trim());
}

export interface EmojiReplyCandidate {
  // conversations.emojiReplyAsReaction
  enabled: boolean;
  // Raw ChatWoot content, before markdown and templates
  content: string | null | undefined;
  attachments: number;
  // WhatsApp message the agent replied to, if any
  replyTo: string | undefined;
}

/**
 * Send an agent reply as a WhatsApp reaction instead of a text message
 * when it is a single emoji replying to a specific message
 */
export function ShouldSendAsReaction(candidate: EmojiReplyCandidate): boolean {
  if (!candidate.enabled) {
    return false;
  }
  if (!candidate.replyTo) {
    return false;
  }
  if (candidate.attachments > 0) {
    return false;
  }
  return IsSingleEmoji(candidate.content);
}
