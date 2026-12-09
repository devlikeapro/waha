import {
  IsSingleEmoji,
  ShouldSendAsReaction,
} from '@waha/apps/chatwoot/consumers/inbox/message_created.utils';

describe('IsSingleEmoji', () => {
  const emojis = [
    '👍',
    '👍🏽',
    '❤️',
    '🙏',
    '😂',
    '👨‍👩‍👧',
    '🧑🏽‍💻',
    '🇨🇴',
    '1️⃣',
    ' 👍 ',
    '👍\n',
  ];
  for (const emoji of emojis) {
    it(`accepts ${JSON.stringify(emoji)}`, () => {
      expect(IsSingleEmoji(emoji)).toBe(true);
    });
  }

  const notEmojis = [
    '',
    null,
    undefined,
    'ok',
    '1',
    '👍👍',
    '👍 ok',
    'ok 👍',
    '🇨',
    ':thumbsup:',
  ];
  for (const text of notEmojis) {
    it(`rejects ${JSON.stringify(text)}`, () => {
      expect(IsSingleEmoji(text)).toBe(false);
    });
  }
});

describe('ShouldSendAsReaction', () => {
  const base = {
    enabled: true,
    content: '👍',
    attachments: 0,
    replyTo: 'false_11111111111@c.us_AAAAAAAAAAAAAAAAAAAA',
  };

  it('sends a single emoji reply as a reaction', () => {
    expect(ShouldSendAsReaction(base)).toBe(true);
  });

  it('is disabled by the setting', () => {
    expect(ShouldSendAsReaction({ ...base, enabled: false })).toBe(false);
  });

  it('needs a replied-to message', () => {
    expect(ShouldSendAsReaction({ ...base, replyTo: undefined })).toBe(false);
  });

  it('ignores messages with attachments', () => {
    expect(ShouldSendAsReaction({ ...base, attachments: 1 })).toBe(false);
  });

  it('ignores text', () => {
    expect(ShouldSendAsReaction({ ...base, content: 'Thanks 👍' })).toBe(false);
  });
});
