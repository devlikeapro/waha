import { WhatsAppContactInfo } from '@waha/apps/chatwoot/contacts/WhatsAppContactInfo';

describe('WhatsAppContactInfo for bot chats', () => {
  it('creates a phone-less ChatWoot contact identified by the full @bot JID', async () => {
    const session: any = {
      getContact: jest.fn().mockResolvedValue({ pushName: 'Meta AI' }),
      getChatPicture: jest.fn().mockResolvedValue(null),
    };
    const locale: any = {};
    const info = WhatsAppContactInfo(session, '867051314767696@bot', locale);

    expect(info.ChatId()).toBe('867051314767696@bot');
    await expect(info.JidId()).resolves.toBe('867051314767696@bot');
    await expect(info.LidId()).resolves.toBeNull();
    await expect(info.PhoneNumberE164()).resolves.toBeNull();
    await expect(info.PublicContactCreate()).resolves.toEqual({
      identifier: '867051314767696@bot',
      name: 'Meta AI',
      custom_attributes: {
        waha_whatsapp_chat_id: '867051314767696@bot',
        waha_whatsapp_jid: '867051314767696@bot',
      },
    });
  });

  it('falls back to the JID as name when the bot contact is unknown', async () => {
    const session: any = {
      getContact: jest.fn().mockRejectedValue(new Error('not found')),
      getChatPicture: jest.fn().mockRejectedValue(new Error('not found')),
    };
    const locale: any = {};
    const info = WhatsAppContactInfo(session, '123456789@bot', locale);

    await expect(info.AvatarUrl()).resolves.toBeNull();
    const payload: any = await info.PublicContactCreate();
    expect(payload.name).toBe('123456789@bot');
    expect(payload.phone_number).toBeUndefined();
  });
});
