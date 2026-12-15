import { requireModule } from '@waha/__tests__/esm';
import { EngineHelper } from '@waha/apps/chatwoot/waha/engines';

jest.mock('@waha/version', () => ({ getEngineName: () => 'WEBJS' }));
jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));

describe('WEBJS ChatID', () => {
  const groupReaction = {
    id: 'false_120363000000000@g.us_REACTION_100@lid',
    from: '100@lid',
    fromMe: false,
    participant: '100@lid',
    to: '120363000000000@g.us',
    reaction: {
      text: '👍',
      messageId: 'false_120363000000000@g.us_ORIGINAL_101@lid',
    },
  };

  it('routes a group reaction without raw data to the group', () => {
    expect(EngineHelper.ChatID(groupReaction)).toBe(groupReaction.to);
  });

  it('keeps a reaction removal in the group when the raw id is missing', () => {
    const removal = {
      ...groupReaction,
      reaction: { ...groupReaction.reaction, text: '' },
      _data: {},
    };
    expect(EngineHelper.ChatID(removal)).toBe(groupReaction.to);
  });

  it('prefers the raw remote when available', () => {
    const message = {
      ...groupReaction,
      _data: { id: { remote: '200@g.us' } },
    };
    expect(EngineHelper.ChatID(message)).toBe('200@g.us');
  });

  it('still uses the sender for an incoming message without raw data', () => {
    const message = { from: '100@lid', to: '200@lid', body: 'Hello' };
    expect(EngineHelper.ChatID(message)).toBe(message.from);
  });
});
