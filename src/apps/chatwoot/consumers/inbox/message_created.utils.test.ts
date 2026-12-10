import { SingleEmoji } from '@waha/apps/chatwoot/consumers/inbox/message_created.utils';

describe('SingleEmoji', () => {
  const emojis = [
    '👍',
    '👍🏽',
    '❤️',
    '❤',
    '🙏',
    '😂',
    '👨‍👩‍👧',
    '🧑🏽‍💻',
    '🤷🏽‍♀️',
    '🧑🏻‍🤝‍🧑🏿',
    '🏳️‍🌈',
    '🇨🇴',
    '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    '1️⃣',
  ];
  for (const emoji of emojis) {
    it(`accepts ${JSON.stringify(emoji)}`, () => {
      expect(SingleEmoji(emoji)).toBe(emoji);
    });
  }

  it('trims spaces', () => {
    expect(SingleEmoji(' 👍 ')).toBe('👍');
    expect(SingleEmoji('👍\n')).toBe('👍');
  });

  const notEmojis = [
    '',
    null,
    undefined,
    'ok',
    '1',
    '#',
    '👍👍',
    '👍 ok',
    'ok 👍',
    '🇨',
    '🏽',
    '😂🏽',
    ':thumbsup:',
  ];
  for (const text of notEmojis) {
    it(`rejects ${JSON.stringify(text)}`, () => {
      expect(SingleEmoji(text)).toBeNull();
    });
  }
});
