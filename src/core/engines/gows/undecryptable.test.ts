import { requireModule } from '@waha/__tests__/esm';

// ESM-only deps pulled in by session.gows.core (see src/__tests__/esm.ts)
jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Label', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Label'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);
jest.mock('@adiwajshing/baileys/lib/Types', () =>
  requireModule('@adiwajshing/baileys/lib/Types'),
);
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });

import { undecryptableToWAMessage } from '@waha/core/engines/gows/session.gows.core';

const event = (overrides: any = {}) => ({
  Info: {
    Chat: '51909629050982@lid',
    Sender: '51909629050982@lid',
    IsFromMe: false,
    IsGroup: false,
    ID: '3EB0BA854011F75C839CB0',
    Timestamp: '2026-11-28T02:09:00+05:00',
    ...overrides,
  },
  IsUnavailable: true,
  UnavailableType: '',
  DecryptFailMode: '',
});

describe('undecryptableToWAMessage', () => {
  it('undecryptableToWAMessage строит WAMessage из события GOWS', () => {
    const e = event();
    const msg = undecryptableToWAMessage(e);

    expect(msg.id).toBe('false_51909629050982@lid_3EB0BA854011F75C839CB0');
    expect(msg.timestamp).toBe(1795813740);
    expect(msg.from).toBe('51909629050982@lid');
    expect(msg.fromMe).toBe(false);
    expect(msg.body).toBeNull();
    expect(msg.hasMedia).toBe(false);
    expect(msg.media).toBeNull();
    expect(msg.source).toBeNull();
    expect(msg.ack).toBeNull();
    expect(msg.replyTo).toBeNull();
    expect(msg._data).toBe(e);
    expect((msg._data as any).UnavailableType).toBe('');
  });

  it('для группы добавляет participant и суффикс в id', () => {
    const msg = undecryptableToWAMessage(
      event({
        Chat: '120363000000000000@g.us',
        Sender: '77001234567@s.whatsapp.net',
        IsGroup: true,
      }),
    );

    expect(msg.id).toBe(
      'false_120363000000000000@g.us_3EB0BA854011F75C839CB0_77001234567@c.us',
    );
    expect(msg.participant).toBe('77001234567@c.us');
    expect(msg.from).toBe('120363000000000000@g.us');
  });
});
