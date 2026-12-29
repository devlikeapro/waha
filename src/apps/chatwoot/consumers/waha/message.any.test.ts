import { requireModule } from '@waha/__tests__/esm';
import { MessageMappingService } from '@waha/apps/chatwoot/storage/MessageMappingService';
import { WAMessage } from '@waha/structures/responses.dto';
import { MessageAnyHandler } from './message.any';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });

function createHandler(messageId: string, chatId = '123@c.us') {
  const service = new MessageMappingService(
    null,
    {
      getByMessageId: jest.fn(async (id: string) =>
        id === messageId ? { id: 1, chat_id: chatId } : null,
      ),
    } as any,
    { getById: jest.fn().mockResolvedValue({ id: 2 }) } as any,
    {
      getByWhatsAppMessageId: jest.fn().mockResolvedValue({
        chatwoot_message_id: 2,
      }),
    } as any,
  );
  return new MessageAnyHandler(
    null,
    service,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
  );
}

function hdPhoto(): WAMessage {
  return {
    id: 'true_123@c.us_HD',
    _data: {
      Message: {
        messageContextInfo: {
          messageAssociation: {
            associationType: 10,
            parentMessageKey: { ID: 'ORIGINAL' },
          },
        },
        associatedChildMessage: { message: { imageMessage: {} } },
      },
    },
  } as WAMessage;
}

describe('MessageAnyHandler.ShouldProcessMessage', () => {
  it('skips an HD photo when its original already reached ChatWoot', async () => {
    const handler = createHandler('ORIGINAL');
    await expect(handler.ShouldProcessMessage(hdPhoto())).resolves.toBe(false);
  });

  it('matches a NOWEB parent with a lower-case id', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    const message = photo._data.Message;
    message.messageContextInfo.messageAssociation.parentMessageKey = {
      id: 'ORIGINAL',
    };
    photo._data = { message: message };
    await expect(handler.ShouldProcessMessage(photo)).resolves.toBe(false);
  });

  it('delivers the HD photo when the original is missing', async () => {
    const handler = createHandler('UNRELATED');
    await expect(handler.ShouldProcessMessage(hdPhoto())).resolves.toBe(true);
  });

  it('ignores an original mapped in a different chat', async () => {
    const handler = createHandler('ORIGINAL', '456@c.us');
    await expect(handler.ShouldProcessMessage(hdPhoto())).resolves.toBe(true);
  });

  it('leaves other image associations alone', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    photo._data.Message.messageContextInfo.messageAssociation.associationType = 12;
    await expect(handler.ShouldProcessMessage(photo)).resolves.toBe(true);
  });

  it('delivers a photo without a parent key', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    delete photo._data.Message.messageContextInfo.messageAssociation
      .parentMessageKey;
    await expect(handler.ShouldProcessMessage(photo)).resolves.toBe(true);
  });

  it('delivers ordinary images without association metadata', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    photo._data = { Message: { imageMessage: {} } };
    await expect(handler.ShouldProcessMessage(photo)).resolves.toBe(true);
  });

  it('still skips a repeated message ID', async () => {
    const handler = createHandler('HD');
    await expect(handler.ShouldProcessMessage(hdPhoto())).resolves.toBe(false);
  });
});
