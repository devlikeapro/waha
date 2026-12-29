import { InteractiveMessage } from '@waha/apps/chatwoot/messages/to/chatwoot/InteractiveMessage';
import { resolveProtoMessage } from '@waha/core/engines/gows/waproto';
import { WAMessage } from '@waha/structures/responses.dto';
import { i18n } from '@waha/apps/chatwoot/i18n';

describe('InteractiveMessage - pt-BR', () => {
  const locale = i18n.locale('pt-BR');
  const converter = new InteractiveMessage(locale);

  it('renders GOWS native-flow quick replies', () => {
    const payload = {
      body: '',
      _data: {
        Message: {
          interactiveMessage: {
            InteractiveMessage: {
              Header: {
                title: 'Escolha uma opção',
              },
              Body: {
                text: 'Como você quer continuar?',
              },
              Footer: {
                text: 'Toque em uma opção no WhatsApp',
              },
              NativeFlowMessage: {
                buttons: [
                  {
                    name: 'quick_reply',
                    buttonParamsJSON: JSON.stringify({
                      display_text: 'Continuar',
                      id: 'continue',
                    }),
                  },
                  {
                    name: 'quick_reply',
                    buttonParamsJSON: JSON.stringify({
                      display_text: 'Cancelar',
                      id: 'cancel',
                    }),
                  },
                ],
              },
            },
          },
        },
      },
    } as unknown as WAMessage;

    const result = converter.convert(
      payload,
      resolveProtoMessage(payload._data),
    );

    expect(result).not.toBeNull();
    expect(result.content).toContain('Mensagem interativa');
    expect(result.content).toContain('Escolha uma opção');
    expect(result.content).toContain('Como você quer continuar?');
    expect(result.content).toContain('- Continuar');
    expect(result.content).toContain('- Cancelar');
  });

  it('renders single-select rows', () => {
    const payload = {
      body: '',
      _data: {
        Message: {
          interactiveMessage: {
            body: {
              text: 'Selecione um horário',
            },
            nativeFlowMessage: {
              buttons: [
                {
                  name: 'single_select',
                  buttonParamsJson: JSON.stringify({
                    title: 'Horários',
                    sections: [
                      {
                        title: 'Manhã',
                        rows: [
                          {
                            id: '09',
                            title: '09:00',
                            description: 'Disponível',
                          },
                          {
                            id: '10',
                            title: '10:00',
                          },
                        ],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        },
      },
    } as unknown as WAMessage;

    const result = converter.convert(
      payload,
      resolveProtoMessage(payload._data),
    );

    expect(result).not.toBeNull();
    expect(result.content).toContain('- 09:00 — Disponível');
    expect(result.content).toContain('- 10:00 — Manhã');
  });

  it('renders legacy buttons messages', () => {
    const result = converter.convert(
      {} as WAMessage,
      {
        buttonsMessage: {
          headerText: 'Confirmação',
          contentText: 'Você confirma?',
          footerText: 'Escolha abaixo',
          buttons: [
            {
              buttonId: 'yes',
              buttonText: {
                displayText: 'Sim',
              },
            },
            {
              buttonId: 'no',
              buttonText: {
                displayText: 'Não',
              },
            },
          ],
        },
      } as any,
    );

    expect(result).not.toBeNull();
    expect(result.content).toContain('Você confirma?');
    expect(result.content).toContain('- Sim');
    expect(result.content).toContain('- Não');
  });

  it('leaves Pix payment buttons to PixMessage', () => {
    const result = converter.convert(
      {} as WAMessage,
      {
        interactiveMessage: {
          nativeFlowMessage: {
            buttons: [
              {
                name: 'payment_info',
                buttonParamsJson: JSON.stringify({
                  payment_settings: [],
                }),
              },
            ],
          },
        },
      } as any,
    );

    expect(result).toBeNull();
  });
});
