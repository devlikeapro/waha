// One emoji: a flag (country or tag sequence), a keycap, or a pictograph with optional skin tone /
// variation selector, possibly joined with ZWJ (👨‍👩‍👧).
// Built with RegExp so the compile target (es2017) does not reject \p{...}.
const PICTO =
  '(?:\\p{Emoji_Modifier_Base}\\p{Emoji_Modifier}|\\p{Extended_Pictographic}\\uFE0F?)';
const SINGLE_EMOJI = new RegExp(
  '^(?:' +
    '\\p{Regional_Indicator}{2}' +
    '|\\u{1F3F4}[\\u{E0061}-\\u{E007A}]+\\u{E007F}' +
    '|[#*0-9]\\uFE0F?\\u20E3' +
    `|${PICTO}(?:\\u200D${PICTO})*` +
    ')$',
  'u',
);

/**
 * The emoji when the text is exactly one emoji (surrounding spaces ignored), otherwise null
 */
export function SingleEmoji(text: string | null | undefined): string | null {
  if (!text) {
    return null;
  }
  const emoji = text.trim();
  if (SINGLE_EMOJI.test(emoji)) {
    return emoji;
  }
  return null;
}
