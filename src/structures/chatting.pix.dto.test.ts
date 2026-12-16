import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import {
  PixChargeRequest,
  PixKeyRequest,
} from '@waha/structures/chatting.pix.dto';

// Fake BR Code with a valid CRC: fake CPF key, 2.50 BRL, txid PED123
const CODE =
  '00020126330014br.gov.bcb.pix01111234567890952040000530398654042.505802BR5910Loja Teste6001*62100506PED1236304E6C4';

function validate(metatype: any, body: any): Promise<any> {
  return new WAHAValidationPipe().transform(body, {
    type: 'body',
    metatype: metatype,
  });
}

const base = {
  session: 'default',
  chatId: '111111111111111@lid',
  merchantName: 'My Store',
  key: 'pix@example.com',
  keyType: 'EMAIL',
};

describe('PixKeyRequest', () => {
  it('accepts a valid request and keeps all fields', async () => {
    const request: PixKeyRequest = await validate(PixKeyRequest, {
      ...base,
      referenceId: 'REF123',
      reply_to: 'false_111111111111111@lid_AAAAAAAAAAAAAAAAAAAA',
    });
    expect(request.chatId).toBe('111111111111111@lid');
    expect(request.merchantName).toBe('My Store');
    expect(request.key).toBe('pix@example.com');
    expect(request.keyType).toBe('EMAIL');
    expect(request.referenceId).toBe('REF123');
    expect(request.reply_to).toBe(
      'false_111111111111111@lid_AAAAAAAAAAAAAAAAAAAA',
    );
  });

  it('normalizes keyType case', async () => {
    const request = await validate(PixKeyRequest, {
      ...base,
      keyType: ' evp ',
    });
    expect(request.keyType).toBe('EVP');
  });

  it('rejects an unknown keyType', async () => {
    await expect(
      validate(PixKeyRequest, { ...base, keyType: 'IBAN' }),
    ).rejects.toThrow();
  });

  it.each(['merchantName', 'key'])('trims %s', async (field) => {
    const request = await validate(PixKeyRequest, {
      ...base,
      [field]: '  value  ',
    });
    expect(request[field]).toBe('value');
  });

  it.each(['merchantName', 'key'])(
    'rejects a whitespace-only %s',
    async (field) => {
      await expect(
        validate(PixKeyRequest, { ...base, [field]: '   ' }),
      ).rejects.toThrow();
    },
  );

  it.each(['pedido-123/x', 'REF 1', 'A'.repeat(26), ''])(
    'rejects referenceId %p',
    async (referenceId) => {
      await expect(
        validate(PixKeyRequest, { ...base, referenceId: referenceId }),
      ).rejects.toThrow();
    },
  );
});

describe('PixChargeRequest', () => {
  it('accepts amount, code, description and items', async () => {
    const request: PixChargeRequest = await validate(PixChargeRequest, {
      ...base,
      amount: 250,
      code: ` ${CODE} `,
      description: ' Pay by Friday ',
      items: [{ name: ' Fee ', amount: 125, quantity: 2 }],
    });
    expect(request.merchantName).toBe('My Store');
    expect(request.amount).toBe(250);
    expect(request.code).toBe(CODE);
    expect(request.description).toBe('Pay by Friday');
    expect(request.items[0].name).toBe('Fee');
    expect(request.items[0].amount).toBe(125);
    expect(request.items[0].quantity).toBe(2);
  });

  it('defaults the item quantity to 1', async () => {
    const request = await validate(PixChargeRequest, {
      ...base,
      items: [{ name: 'Fee', amount: 250 }],
    });
    expect(request.items[0].quantity).toBe(1);
  });

  it.each([
    ['zero amount', { amount: 0 }],
    ['negative amount', { amount: -1 }],
    ['amount with decimals', { amount: 2.5 }],
    ['not a pix code', { amount: 100, code: 'hello' }],
    ['item without name', { items: [{ name: ' ', amount: 100 }] }],
    ['item with decimals', { items: [{ name: 'a', amount: 1.5 }] }],
    [
      'item zero quantity',
      { items: [{ name: 'a', amount: 100, quantity: 0 }] },
    ],
  ])('rejects %s', async (name, fields) => {
    await expect(
      validate(PixChargeRequest, { ...base, ...fields }),
    ).rejects.toThrow();
  });
});
