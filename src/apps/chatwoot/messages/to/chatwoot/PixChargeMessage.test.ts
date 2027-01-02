import { requireModule } from '@waha/__tests__/esm';
import { PixChargeMessage } from '@waha/apps/chatwoot/messages/to/chatwoot/PixChargeMessage';
import { PixKeyMessage } from '@waha/apps/chatwoot/messages/to/chatwoot/PixKeyMessage';
import { resolveProtoMessage } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { WAMessage } from '@waha/structures/responses.dto';
import { JestLogger } from '@waha/apps/app_sdk/jest/JestLogger';
import { i18n } from '@waha/apps/chatwoot/i18n';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });

function gowsChargePayload(params: any, body?: string): WAMessage {
  return {
    id: 'false_559900000001@c.us_FAKEPIXCHARGE1',
    timestamp: 1899003201,
    from: '559900000001@c.us',
    fromMe: true,
    source: 'api',
    to: null,
    participant: null,
    hasMedia: false,
    ack: 2,
    ackName: 'DEVICE',
    body: '',
    _data: {
      Message: {
        interactiveMessage: {
          body: body ? { text: body } : undefined,
          InteractiveMessage: {
            NativeFlowMessage: {
              buttons: [
                {
                  name: 'review_and_pay',
                  buttonParamsJSON: JSON.stringify(params),
                },
              ],
              messageParamsJSON: '{"from":"api","templateId":"fake"}',
            },
          },
        },
      },
    },
  } as unknown as WAMessage;
}

function chargeParams(setting: any, items: any[], total: number) {
  return {
    reference_id: 'PED123',
    type: 'digital-goods',
    payment_type: 'br',
    payment_settings: [setting],
    currency: 'BRL',
    total_amount: { value: total, offset: 100 },
    order: {
      status: 'pending',
      tax: { value: 0, offset: 100 },
      items: items,
      subtotal: { value: total, offset: 100 },
    },
  };
}

const STATIC_SETTING = {
  type: 'pix_static_code',
  pix_static_code: {
    merchant_name: 'Loja Teste',
    key: 'pix@example.com',
    key_type: 'EMAIL',
  },
};

describe('PixChargeMessage', () => {
  it('GOWS - pt-BR - items and description, WhatsApp builds the code', () => {
    const params = chargeParams(
      STATIC_SETTING,
      [
        {
          retailer_id: '1',
          name: 'Mensalidade',
          amount: { value: 1250, offset: 100 },
          quantity: 2,
        },
        {
          retailer_id: '2',
          name: 'Taxa',
          amount: { value: 250, offset: 100 },
          quantity: 1,
        },
      ],
      2750,
    );
    const payload = gowsChargePayload(params, 'Pague até sexta');

    const logger = JestLogger();
    const protoMessage = resolveProtoMessage(payload._data);
    const converter = new PixChargeMessage(i18n.locale('pt-BR'), logger);
    const result = converter.convert(payload, protoMessage);

    const expected = `💳 **PIX - Cobrança**

**Loja Teste**

2 × Mensalidade: R$ 12,50
1 × Taxa: R$ 2,50
**Total:** R$ 27,50

Pague até sexta

**Chave PIX:** pix@example.com
**Tipo:** EMAIL
**Referência:** PED123`;
    expect(result.content).toEqual(expected);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('GOWS - en-US - bank code (pix_dynamic_code)', () => {
    const code = '00020126330014br.gov.bcb.pix0111FAKE6304ABCD';
    const params = chargeParams(
      {
        type: 'pix_dynamic_code',
        pix_dynamic_code: {
          code: code,
          merchant_name: 'Loja Teste',
          key: 'pix@example.com',
          key_type: 'EMAIL',
        },
      },
      [
        {
          retailer_id: '1',
          name: 'Pagamento',
          amount: { value: 250, offset: 100 },
          quantity: 1,
        },
      ],
      250,
    );
    const payload = gowsChargePayload(params);

    const logger = JestLogger();
    const protoMessage = resolveProtoMessage(payload._data);
    const converter = new PixChargeMessage(i18n.locale('en-US'), logger);
    const result = converter.convert(payload, protoMessage);

    const expected = `💳 **PIX - Charge**

**Loja Teste**

1 × Pagamento: R$2.50
**Total:** R$2.50

**PIX Key:** pix@example.com
**Type:** EMAIL
**Reference:** PED123
**PIX Copy and Paste:** ${code}`;
    expect(result.content).toEqual(expected);
  });

  it('is skipped by PixKeyMessage', () => {
    const params = chargeParams(STATIC_SETTING, [], 250);
    const payload = gowsChargePayload(params);

    const protoMessage = resolveProtoMessage(payload._data);
    const converter = new PixKeyMessage(i18n.locale('en-US'), JestLogger());
    expect(converter.convert(payload, protoMessage)).toBeNull();
  });

  it('skips a charge without a PIX payment setting', () => {
    const params = chargeParams({ type: 'boleto', boleto: {} }, [], 250);
    const payload = gowsChargePayload(params);

    const protoMessage = resolveProtoMessage(payload._data);
    const converter = new PixChargeMessage(i18n.locale('en-US'), JestLogger());
    expect(converter.convert(payload, protoMessage)).toBeNull();
  });
});
