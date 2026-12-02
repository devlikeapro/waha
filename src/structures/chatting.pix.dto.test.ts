import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import { SendPixRequest, toCents } from '@waha/structures/chatting.pix.dto';

const metadata = { type: 'body' as const, metatype: SendPixRequest };

function validate(body: any): Promise<SendPixRequest> {
  return new WAHAValidationPipe().transform(body, metadata);
}

describe('SendPixRequest', () => {
  const base = {
    session: 'default',
    chatId: '5511999999999@c.us',
    merchantName: 'My Store',
    key: '12345678901',
    keyType: 'CPF',
  };

  it('accepts a valid request and keeps all fields', async () => {
    const request = await validate({
      ...base,
      referenceId: 'REF123',
      reply_to: 'false_111@c.us_AAA',
    });
    expect(request.merchantName).toBe('My Store');
    expect(request.key).toBe('12345678901');
    expect(request.keyType).toBe('CPF');
    expect(request.referenceId).toBe('REF123');
    expect(request.reply_to).toBe('false_111@c.us_AAA');
  });

  it('normalizes keyType case', async () => {
    const request = await validate({ ...base, keyType: ' evp ' });
    expect(request.keyType).toBe('EVP');
  });

  it('rejects unknown keyType', async () => {
    await expect(validate({ ...base, keyType: 'IBAN' })).rejects.toThrow();
  });

  it('rejects missing key', async () => {
    await expect(validate({ ...base, key: '' })).rejects.toThrow();
  });

  it.each(['merchantName', 'key'])('trims %s', async (field) => {
    const request = await validate({ ...base, [field]: '  value  ' });
    expect(request[field]).toBe('value');
  });

  it.each(['merchantName', 'key'])(
    'rejects whitespace-only %s',
    async (field) => {
      await expect(validate({ ...base, [field]: '   ' })).rejects.toThrow();
    },
  );

  it.each(['pedido-123/x', 'REF 1', 'A'.repeat(26), ''])(
    'rejects referenceId %p',
    async (referenceId) => {
      await expect(validate({ ...base, referenceId })).rejects.toThrow();
    },
  );

  describe('charge', () => {
    const code =
      '00020126330014br.gov.bcb.pix0111060402621845204000053039865802BR5912Nathan Arend6001*54042.5062140510R06OSTATIC63046217';

    it('accepts amount, code, items and description', async () => {
      const request = await validate({
        ...base,
        amount: 2.5,
        code: ` ${code} `,
        items: [{ name: ' Fee ', amount: 1.25, quantity: 2 }],
        description: ' Pay by Friday ',
      });
      expect(request.amount).toBe(2.5);
      expect(request.code).toBe(code);
      expect(request.items[0].name).toBe('Fee');
      expect(request.items[0].quantity).toBe(2);
      expect(request.description).toBe('Pay by Friday');
    });

    it('defaults the item quantity to 1', async () => {
      const request = await validate({
        ...base,
        items: [{ name: 'Fee', amount: 2.5 }],
      });
      expect(request.items[0].quantity).toBe(1);
    });

    it.each([
      ['zero amount', { amount: 0 }],
      ['negative amount', { amount: -1 }],
      ['3 decimals', { amount: 1.234 }],
      ['not a pix code', { amount: 1, code: 'hello' }],
      ['item without name', { items: [{ name: ' ', amount: 1 }] }],
      [
        'item zero quantity',
        { items: [{ name: 'a', amount: 1, quantity: 0 }] },
      ],
      ['item no amount', { items: [{ name: 'a' }] }],
    ])('rejects %s', async (_, extra) => {
      await expect(validate({ ...base, ...extra })).rejects.toThrow();
    });
  });
});

describe('toCents', () => {
  it.each([
    [2.5, 250],
    [0.1 + 0.2, 30],
    [19.99, 1999],
    [undefined, undefined],
  ])('%p -> %p', (amount, cents) => {
    expect(toCents(amount)).toBe(cents);
  });
});
