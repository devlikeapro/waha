import { WhatsAppContactInfo } from '@waha/apps/chatwoot/contacts/WhatsAppContactInfo';

const BOT = '111111111111111@bot';

function buildSession(contact: any): any {
  return {
    getContact: jest.fn().mockResolvedValue(contact),
    findLIDByPN: jest.fn().mockRejectedValue(new Error('not a phone number')),
  };
}

describe('WhatsAppContactInfo - bot', () => {
  it('creates a contact with identifier and no phone number', async () => {
    const session = buildSession({ pushName: 'Meta AI' });
    const info = WhatsAppContactInfo(session, BOT, null);

    expect(info.ChatId()).toBe(BOT);
    expect(await info.LidId()).toBeNull();
    expect(await info.PhoneNumberE164()).toBeNull();
    expect(await info.PublicContactCreate()).toEqual({
      identifier: BOT,
      name: 'Meta AI',
      phone_number: null,
      custom_attributes: {
        waha_whatsapp_chat_id: BOT,
        waha_whatsapp_jid: BOT,
      },
    });
    expect(session.findLIDByPN).not.toHaveBeenCalled();
  });

  it('uses the chat id as a name for unknown bot', async () => {
    const info = WhatsAppContactInfo(buildSession(null), BOT, null);
    const contact = await info.PublicContactCreate();
    expect(contact.name).toBe(BOT);
  });
});
