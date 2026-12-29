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

  it('renders AI rich-response unified data with suggested options', () => {
    const unified = {
      response_id: 'test-response',
      sections: [
        {
          view_model: {
            primitives: [
              {
                __typename: 'GenAIMarkdownTextPrimitive',
                text: 'Teste do conversor de mensagens interativas',
              },
              {
                __typename: 'GenAISuggestedPromptsPrimitive',
                suggested_prompts: [
                  { display_text: 'Opção 1 de teste' },
                  { display_text: 'Opção 2 de teste' },
                  { display_text: 'Opção 3 de teste' },
                ],
              },
            ],
          },
        },
      ],
    };
    const result = converter.convert(
      {} as WAMessage,
      {
        botForwardedMessage: {
          message: {
            richResponseMessage: {
              messageType: 1,
              submessages: [],
              unifiedResponse: {
                data: Buffer.from(JSON.stringify(unified)).toString('base64'),
              },
            },
          },
        },
      } as any,
    );

    expect(result).not.toBeNull();
    expect(result.content).toContain(
      'Teste do conversor de mensagens interativas',
    );
    expect(result.content).toContain('- Opção 1 de teste');
    expect(result.content).toContain('- Opção 2 de teste');
    expect(result.content).toContain('- Opção 3 de teste');
  });

  it('renders unknown nested interactive options as a fallback', () => {
    const result = converter.convert(
      {} as WAMessage,
      {
        someFutureInteractiveMessage: {
          content: {
            text: 'Escolha uma alternativa',
            promptSuggestions: [
              { label: 'Primeira' },
              { label: 'Segunda' },
              { label: 'Terceira' },
            ],
          },
        },
      } as any,
    );

    expect(result).not.toBeNull();
    expect(result.content).toContain('Escolha uma alternativa');
    expect(result.content).toContain('- Primeira');
    expect(result.content).toContain('- Segunda');
    expect(result.content).toContain('- Terceira');
  });

  it('renders plain AI rich-response text without the interactive header', () => {
    const unified = {
      sections: [
        {
          view_model: {
            primitives: [
              {
                __typename: 'GenAIMarkdownTextPrimitive',
                text: 'De nada, Bruno.',
              },
            ],
          },
        },
      ],
    };
    const result = converter.convert(
      {} as WAMessage,
      {
        richResponseMessage: {
          unifiedResponse: {
            data: Buffer.from(JSON.stringify(unified)).toString('base64'),
          },
        },
      } as any,
    );

    expect(result).not.toBeNull();
    expect(result.content).toBe('De nada, Bruno.');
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
