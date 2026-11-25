import { requireModule } from '@waha/__tests__/esm';
import * as grpc from '@grpc/grpc-js';
import { UnprocessableEntityException } from '@nestjs/common';
import { messages } from '@waha/core/engines/gows/grpc/gows';
import { WhatsappSessionGoWSCore } from '@waha/core/engines/gows/session.gows.core';
import { SendPixRequest } from '@waha/structures/chatting.pix.dto';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
// session.gows.core pulls the NOWEB engine in, with ESM-only baileys paths
jest.mock('@adiwajshing/baileys/lib/Types', () =>
  requireModule('@adiwajshing/baileys/lib/Types'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Call', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Call'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Contact', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Contact'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Events', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Events'),
);
jest.mock('@adiwajshing/baileys/lib/Types/GroupMetadata', () =>
  requireModule('@adiwajshing/baileys/lib/Types/GroupMetadata'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Label', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Label'),
);
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/Types/Message', () =>
  requireModule('@adiwajshing/baileys/lib/Types/Message'),
);
jest.mock('@adiwajshing/baileys/lib/Utils/logger', () =>
  requireModule('@adiwajshing/baileys/lib/Utils/logger'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);

function buildSession(sendMessage: jest.Mock) {
  const session: any = Object.create(WhatsappSessionGoWSCore.prototype);
  session.session = new messages.Session({ id: 'test' });
  session.hooks = {
    activity: { promise: jest.fn(async () => undefined) },
    wid: { chat: { promise: jest.fn(async (id) => id) } },
  };
  session.client = { SendMessage: sendMessage };
  session.messageResponse = jest.fn((jid, data) => ({ jid, data }));
  return session;
}

const request = (overrides: Partial<SendPixRequest> = {}): SendPixRequest =>
  ({
    session: 'test',
    chatId: '5511999999999@c.us',
    merchantName: 'My Store',
    key: '12345678901',
    keyType: 'CPF',
    ...overrides,
  } as SendPixRequest);

describe('GOWS sendPix', () => {
  it('builds the gRPC request with the PIX fields and the reply id', async () => {
    const send = jest.fn((message, callback) =>
      callback(null, { toObject: () => ({ id: 'ID' }) }),
    );
    const session = buildSession(send);

    await session.sendPix(
      request({
        referenceId: 'REF123',
        reply_to: 'false_5511999999999@c.us_AAA',
      }),
    );

    const message = send.mock.calls[0][0];
    expect(message.jid).toBe('5511999999999@c.us');
    expect(message.replyTo).toBe('AAA');
    expect(message.pix.merchantName).toBe('My Store');
    expect(message.pix.key).toBe('12345678901');
    expect(message.pix.keyType).toBe('CPF');
    expect(message.pix.referenceId).toBe('REF123');
  });

  it.each(['status@broadcast', '123@newsletter'])(
    'refuses %s with 422',
    async (chatId) => {
      const send = jest.fn();
      const session = buildSession(send);

      await expect(session.sendPix(request({ chatId }))).rejects.toThrow(
        UnprocessableEntityException,
      );
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('answers 422 when the engine rejects the PIX fields', async () => {
    const send = jest.fn((message, callback) =>
      callback({
        code: grpc.status.INVALID_ARGUMENT,
        details: 'invalid pix message: key is required',
      }),
    );
    const session = buildSession(send);

    await expect(session.sendPix(request())).rejects.toThrow(
      new UnprocessableEntityException('invalid pix message: key is required'),
    );
  });

  it('keeps other engine errors as they are', async () => {
    const error = { code: grpc.status.UNAVAILABLE, details: 'down' };
    const send = jest.fn((message, callback) => callback(error));
    const session = buildSession(send);

    await expect(session.sendPix(request())).rejects.toBe(error);
  });
});
