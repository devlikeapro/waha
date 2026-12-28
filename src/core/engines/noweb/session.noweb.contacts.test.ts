import { requireModule } from '@waha/__tests__/esm';
import { WhatsappSessionNoWebCore } from '@waha/core/engines/noweb/session.noweb.core';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);

describe('NOWEB contact blocking', () => {
  const activity = jest.fn();
  const resolveId = jest.fn();
  const updateBlockStatus = jest.fn();
  const session: WhatsappSessionNoWebCore = Object.assign(
    Object.create(WhatsappSessionNoWebCore.prototype),
    {
      hooks: {
        activity: { promise: activity },
        wid: { chat: { promise: resolveId } },
      },
      sock: { updateBlockStatus: updateBlockStatus },
    },
  );

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['blockContact', 'block', '123@c.us', '123@s.whatsapp.net'],
    ['unblockContact', 'unblock', '456@lid', '456@lid'],
  ] as const)(
    '%s uses the resolved contact ID',
    async (method, action, id, jid) => {
      resolveId.mockResolvedValueOnce(jid);
      await session[method]({ session: 'default', contactId: id });

      expect(activity).toHaveBeenCalledWith(method);
      expect(resolveId).toHaveBeenCalledWith(id, method);
      expect(updateBlockStatus).toHaveBeenCalledTimes(1);
      expect(updateBlockStatus).toHaveBeenCalledWith(jid, action);
    },
  );

  it('propagates a rejected block request', async () => {
    resolveId.mockResolvedValueOnce('123@s.whatsapp.net');
    const error = new Error('Unable to resolve LID');
    updateBlockStatus.mockRejectedValueOnce(error);
    await expect(
      session.blockContact({ session: 'default', contactId: '123@c.us' }),
    ).rejects.toBe(error);
  });
});
