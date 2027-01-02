import { requireModule } from '@waha/__tests__/esm';
import { ChatWootHighDefinitionMediaMode as HD } from '@waha/apps/chatwoot/dto/config.dto';
import { i18n } from '@waha/apps/chatwoot/i18n';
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
    { getById: jest.fn().mockResolvedValue({ id: 2, message_id: 42 }) } as any,
    {
      getByWhatsAppMessageId: jest.fn().mockResolvedValue({
        chatwoot_message_id: 2,
      }),
    } as any,
  );
  jest.spyOn(service, 'map').mockResolvedValue(null);
  const conversation = {
    conversationId: 1,
    send: jest.fn().mockResolvedValue({ id: 3 }),
  };
  const handler = new MessageAnyHandler(
    null,
    service,
    { ConversationByContact: jest.fn().mockResolvedValue(conversation) } as any,
    { debug: jest.fn() } as any,
    { onMessageType: jest.fn(), onConversationId: jest.fn() } as any,
    null,
    i18n.locale('en-US'),
    null,
    null,
  );
  handler.highDefinitionMediaMode = HD.SKIP;
  jest
    .spyOn(handler as any, 'convertMessage')
    .mockResolvedValue({ content: 'Caption' });
  return handler;
}

function hdPhoto(): WAMessage {
  return {
    id: 'false_123@c.us_HD',
    from: '123@c.us',
    fromMe: false,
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

describe('ChatWoot HD photos', () => {
  it('skips an HD photo when its original already reached ChatWoot', async () => {
    const handler = createHandler('ORIGINAL');
    await expect(handler.handle(hdPhoto())).resolves.toBeNull();
  });

  it('matches a NOWEB parent with a lower-case id', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    const message = photo._data.Message;
    message.messageContextInfo.messageAssociation.parentMessageKey = {
      id: 'ORIGINAL',
    };
    photo._data = { message: message };
    await expect(handler.handle(photo)).resolves.toBeNull();
  });

  it('delivers the HD photo when the original is missing', async () => {
    const handler = createHandler('UNRELATED');
    await expect(handler.handle(hdPhoto())).resolves.toMatchObject({
      content: 'Caption',
      content_attributes: { in_reply_to: undefined },
    });
  });

  it('ignores an original mapped in a different chat', async () => {
    const handler = createHandler('ORIGINAL', '456@c.us');
    await expect(handler.handle(hdPhoto())).resolves.toMatchObject({
      content: 'Caption',
      content_attributes: { in_reply_to: undefined },
    });
  });

  it('leaves other image associations alone', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    photo._data.Message.messageContextInfo.messageAssociation.associationType = 12;
    await expect(handler.handle(photo)).resolves.toMatchObject({
      content: 'Caption',
    });
  });

  it('delivers a photo without a parent key', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    delete photo._data.Message.messageContextInfo.messageAssociation
      .parentMessageKey;
    await expect(handler.handle(photo)).resolves.toMatchObject({
      content: 'Caption',
    });
  });

  it('delivers ordinary images without association metadata', async () => {
    const handler = createHandler('ORIGINAL');
    const photo = hdPhoto();
    photo._data = { Message: { imageMessage: {} } };
    await expect(handler.handle(photo)).resolves.toMatchObject({
      content: 'Caption',
    });
  });

  it.each([HD.PRIVATE_NOTE, HD.MESSAGE])(
    'respects %s for a mapped original',
    async (mode) => {
      const handler = createHandler('ORIGINAL');
      handler.highDefinitionMediaMode = mode;
      await expect(handler.handle(hdPhoto())).resolves.toMatchObject({
        private: mode === HD.PRIVATE_NOTE,
        content: expect.stringContaining('HD quality'),
        content_attributes: { in_reply_to: 42 },
      });
    },
  );

  it('keeps the existing skip behavior for WEBJS copies', async () => {
    const handler = createHandler('UNRELATED');
    const photo = hdPhoto();
    photo._data = {
      associationType: 'HD_IMAGE_DUAL_UPLOAD',
      parentMsgKey: { id: 'ORIGINAL' },
    };
    await expect(handler.handle(photo)).resolves.toBeNull();
  });

  it('still skips HD video copies', async () => {
    const handler = createHandler('UNRELATED');
    const photo = hdPhoto();
    photo._data.Message.messageContextInfo.messageAssociation.associationType = 5;
    photo._data.Message.associatedChildMessage.message = { videoMessage: {} };
    await expect(handler.handle(photo)).resolves.toBeNull();
  });

  it('still skips a repeated message ID', async () => {
    const handler = createHandler('HD');
    await expect(handler.handle(hdPhoto())).resolves.toBeNull();
  });
});
