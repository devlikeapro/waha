import { requireModule } from '@waha/__tests__/esm';
import { WhatsappSessionNoWebCore } from './session.noweb.core';
import { NowebPersistentStore } from './store/NowebPersistentStore';
import { Sqlite3Storage } from './store/sqlite3/Sqlite3Storage';
import { toJID } from '@waha/core/utils/jids';
import { loadESMModules } from '@waha/vendor/esm';
import { LabelAssociationType } from '@adiwajshing/baileys/lib/Types/LabelAssociation';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);

describe('NOWEB chat labels', () => {
  const pn = '123@s.whatsapp.net';
  const lid = '456@lid';
  const storage = new Sqlite3Storage(':memory:');
  const store = new NowebPersistentStore(null, storage, null);
  const session: WhatsappSessionNoWebCore = Object.assign(
    Object.create(WhatsappSessionNoWebCore.prototype),
    {
      store: store,
      hooks: { wid: { chat: { promise: toJID } } },
    },
  );

  beforeAll(async () => {
    await loadESMModules();
    await store.init();
    await storage.getLidPNRepository().saveLids([{ id: lid, pn: pn }]);
    for (const id of ['1', '2', '3', '4']) {
      await storage.getLabelsRepository().save({
        id: id,
        name: id,
        color: 0,
        deleted: false,
      });
    }
    for (const [chatId, labelId] of [
      [lid, '1'],
      [pn, '2'],
      [lid, '2'],
      ['789@g.us', '3'],
      [pn, '4'],
    ]) {
      await storage.getLabelAssociationRepository().save({
        type: LabelAssociationType.Chat,
        chatId: chatId,
        labelId: labelId,
      });
    }
  });

  afterAll(() => storage.close());

  it.each([
    ['123@c.us', ['1', '2', '4']],
    [lid, ['1', '2', '4']],
    ['999@c.us', []],
    ['789@g.us', ['3']],
  ] as const)('returns distinct labels for %s', async (chatId, expected) => {
    const labels = await session.getChatLabels(chatId);
    expect(labels.map((label) => label.id).sort()).toEqual(expected);
  });
});
