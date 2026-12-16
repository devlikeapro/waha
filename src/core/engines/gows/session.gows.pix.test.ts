import { requireModule } from '@waha/__tests__/esm';
import * as grpc from '@grpc/grpc-js';
import { UnprocessableEntityException } from '@nestjs/common';
import { messages } from '@waha/core/engines/gows/grpc/gows';
import { WhatsappSessionGoWSCore } from '@waha/core/engines/gows/session.gows.core';
import {
  PixChargeRequest,
  PixKeyRequest,
} from '@waha/structures/chatting.pix.dto';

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

const CHAT_ID = '111111111111111@lid';

function buildSession(sendMessage: jest.Mock) {
  const session: any = Object.create(WhatsappSessionGoWSCore.prototype);
  session.session = new messages.Session({ id: 'test' });
  session.hooks = {
    activity: { promise: jest.fn(async () => undefined) },
    wid: { chat: { promise: jest.fn(async (id) => id) } },
  };
  session.client = { SendMessage: sendMessage };
  session.messageResponse = jest.fn((jid, data) => ({ jid: jid, data: data }));
  return session;
}

function sendOk() {
  return jest.fn((message, callback) =>
    callback(null, { toObject: () => ({ id: 'ID' }) }),
  );
}

function keyRequest(overrides: Partial<PixKeyRequest> = {}): PixKeyRequest {
  return {
    session: 'test',
    chatId: CHAT_ID,
    merchantName: 'My Store',
    key: 'pix@example.com',
    keyType: 'EMAIL',
    ...overrides,
  } as PixKeyRequest;
}

function chargeRequest(
  overrides: Partial<PixChargeRequest> = {},
): PixChargeRequest {
  return { ...keyRequest(), amount: 250, ...overrides } as PixChargeRequest;
}

describe('GOWS sendPixKey', () => {
  it('sends pixKey with the key fields and the reply id', async () => {
    const send = sendOk();
    const session = buildSession(send);

    await session.sendPixKey(
      keyRequest({
        referenceId: 'REF123',
        reply_to: `false_${CHAT_ID}_AAAAAAAAAAAAAAAAAAAA`,
      }),
    );

    const message = send.mock.calls[0][0];
    expect(message.jid).toBe(CHAT_ID);
    expect(message.replyTo).toBe('AAAAAAAAAAAAAAAAAAAA');
    expect(message.has_pixCharge).toBe(false);
    expect(message.pixKey.merchantName).toBe('My Store');
    expect(message.pixKey.key).toBe('pix@example.com');
    expect(message.pixKey.keyType).toBe('EMAIL');
    expect(message.pixKey.referenceId).toBe('REF123');
  });
});

describe('GOWS sendPixCharge', () => {
  it('sends pixCharge with amounts in cents as given', async () => {
    const send = sendOk();
    const session = buildSession(send);

    await session.sendPixCharge(
      chargeRequest({
        amount: 1998,
        code: '000201...',
        description: 'Pay by Friday',
        items: [{ name: 'Fee', amount: 999, quantity: 2 }],
      }),
    );

    const message = send.mock.calls[0][0];
    expect(message.has_pixKey).toBe(false);
    const pix = message.pixCharge;
    expect(pix.merchantName).toBe('My Store');
    expect(pix.key).toBe('pix@example.com');
    expect(pix.amount).toBe(1998);
    expect(pix.code).toBe('000201...');
    expect(pix.description).toBe('Pay by Friday');
    expect(pix.items).toHaveLength(1);
    expect(pix.items[0].name).toBe('Fee');
    expect(pix.items[0].amount).toBe(999);
    expect(pix.items[0].quantity).toBe(2);
  });
});

describe('GOWS sendPix* errors', () => {
  it.each([
    ['sendPixKey', keyRequest],
    ['sendPixCharge', chargeRequest],
  ])(
    '%s refuses groups, broadcasts and channels with 422',
    async (method, request) => {
      for (const chatId of ['123@g.us', 'status@broadcast', '123@newsletter']) {
        const send = jest.fn();
        const session = buildSession(send);

        await expect(
          session[method](request({ chatId: chatId })),
        ).rejects.toThrow(UnprocessableEntityException);
        expect(send).not.toHaveBeenCalled();
      }
    },
  );

  it('answers 422 when the engine rejects the PIX fields', async () => {
    const send = jest.fn((message, callback) =>
      callback({
        code: grpc.status.INVALID_ARGUMENT,
        details: 'invalid pix message: items add up to 100, amount is 250',
      }),
    );
    const session = buildSession(send);

    await expect(session.sendPixCharge(chargeRequest())).rejects.toThrow(
      new UnprocessableEntityException(
        'invalid pix message: items add up to 100, amount is 250',
      ),
    );
  });

  it('keeps other engine errors as they are', async () => {
    const error = { code: grpc.status.UNAVAILABLE, details: 'down' };
    const send = jest.fn((message, callback) => callback(error));
    const session = buildSession(send);

    await expect(session.sendPixKey(keyRequest())).rejects.toBe(error);
  });
});
