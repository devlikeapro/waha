import { ResolveGroupParticipant } from '@waha/apps/chatwoot/contacts/GroupParticipant';

const LID = '123456789012345@lid';
const PN = '11111111111@c.us';

function fakeSession(
  contacts: Record<string, any>,
  lids: Record<string, string | null> = {},
): any {
  return {
    getContact: jest.fn(async function getContact(id: string) {
      if (!(id in contacts)) {
        throw new Error(`Contact ${id} not found`);
      }
      return contacts[id];
    }),
    findPNByLid: jest.fn(async function findPNByLid(lid: string) {
      if (!(lid in lids)) {
        throw new Error(`LID ${lid} not found`);
      }
      return lids[lid];
    }),
  };
}

describe('ResolveGroupParticipant', () => {
  it('uses the name saved under the phone number for a @lid participant', async () => {
    const session = fakeSession(
      {
        [LID]: { id: LID, name: '', pushname: 'zaher' },
        [PN]: { id: PN, name: 'Zaher Z.', pushname: 'zaher' },
      },
      { [LID]: PN },
    );
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({
      id: PN,
      name: 'Zaher Z.',
      phone: '+11111111111',
    });
  });

  it('accepts the phone number in @s.whatsapp.net format', async () => {
    const session = fakeSession(
      {
        [LID]: { id: LID, pushname: 'zaher' },
        [PN]: { id: PN, name: 'Zaher Z.' },
      },
      { [LID]: '11111111111@s.whatsapp.net' },
    );
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({
      id: PN,
      name: 'Zaher Z.',
      phone: '+11111111111',
    });
  });

  it('falls back to the push name and shows the phone number when nothing is saved', async () => {
    const session = fakeSession(
      {
        [LID]: { id: LID, name: '', pushname: 'zaher' },
        [PN]: { id: PN, name: '', pushname: '' },
      },
      { [LID]: PN },
    );
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({ id: PN, name: 'zaher', phone: '+11111111111' });
  });

  it('shows the phone number even without any name', async () => {
    const session = fakeSession({}, { [LID]: PN });
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({ id: PN, name: null, phone: '+11111111111' });
  });

  it('keeps the @lid id when the phone number is unknown', async () => {
    const session = fakeSession(
      { [LID]: { id: LID, pushName: 'zaher' } },
      { [LID]: null },
    );
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({ id: LID, name: 'zaher', phone: null });
  });

  it('keeps the @lid id when the lookup fails', async () => {
    const session = fakeSession({ [LID]: { id: LID, pushname: 'zaher' } });
    const result = await ResolveGroupParticipant(session, LID);
    expect(result).toEqual({ id: LID, name: 'zaher', phone: null });
  });

  it('does not look up a phone number for @c.us participants', async () => {
    const session = fakeSession({
      [PN]: { id: PN, name: 'Zaher Z.', pushname: 'zaher' },
    });
    const result = await ResolveGroupParticipant(session, PN);
    expect(result).toEqual({
      id: PN,
      name: 'Zaher Z.',
      phone: '+11111111111',
    });
    expect(session.findPNByLid).not.toHaveBeenCalled();
  });
});
