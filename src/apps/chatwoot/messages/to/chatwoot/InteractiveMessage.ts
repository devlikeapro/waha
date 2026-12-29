import { ChatWootMessagePartial } from '@waha/apps/chatwoot/consumers/waha/base';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import {
  InteractiveMessageOption,
  InteractiveTemplatePayload,
  TKey,
} from '@waha/apps/chatwoot/i18n/templates';
import { MessageToChatWootConverter } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { isEmptyString } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/text';
import { WhatsappToMarkdown } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/markdown';
import * as lodash from 'lodash';
import type { proto } from '@adiwajshing/baileys';
import { WAMessage } from '@waha/structures/responses.dto';

type AnyRecord = Record<string, any>;

export class InteractiveMessage implements MessageToChatWootConverter {
  constructor(private readonly locale: Locale) {}

  convert(
    payload: WAMessage,
    protoMessage: proto.Message | null,
  ): ChatWootMessagePartial | null {
    void payload;
    const message = this.unwrapMessage(protoMessage);
    if (!message) {
      return null;
    }

    const interactive =
      this.extractInteractiveMessage(message) ||
      this.extractButtonsMessage(message) ||
      this.extractTemplateMessage(message) ||
      this.extractInteractiveResponse(message);
    if (!interactive) {
      return null;
    }

    const content = this.locale
      .key(TKey.WA_TO_CW_MESSAGE_INTERACTIVE)
      .r(interactive);
    if (isEmptyString(content)) {
      return null;
    }

    return {
      content: WhatsappToMarkdown(content),
      attachments: [],
      private: undefined,
    };
  }

  private unwrapMessage(message: AnyRecord | null): AnyRecord | null {
    let current = message;
    for (let depth = 0; depth < 8 && current; depth++) {
      const wrappers = [
        'ephemeralMessage',
        'viewOnceMessage',
        'viewOnceMessageV2',
        'viewOnceMessageV2Extension',
        'documentWithCaptionMessage',
        'botForwardedMessage',
      ];
      const wrapper = wrappers
        .map((key) => this.get(current, key))
        .find((value) => !lodash.isEmpty(value));
      if (!wrapper) {
        return current;
      }
      current = this.get(wrapper, 'message') || wrapper;
    }
    return current;
  }

  private extractInteractiveMessage(
    message: AnyRecord,
  ): InteractiveTemplatePayload | null {
    let interactive = this.get(message, 'interactiveMessage');
    if (lodash.isEmpty(interactive)) {
      return null;
    }
    // GOWS may expose the oneof value nested under the same field name.
    const nested = this.get(interactive, 'interactiveMessage');
    if (!lodash.isEmpty(nested)) {
      interactive = nested;
    }

    const header = this.get(interactive, 'header');
    const body = this.get(interactive, 'body');
    const footer = this.get(interactive, 'footer');
    const nativeFlow = this.get(interactive, 'nativeFlowMessage');
    const buttons = this.get(nativeFlow, 'buttons') || [];
    const options = buttons.flatMap((button: AnyRecord) =>
      this.optionsFromNativeFlowButton(button),
    );

    // PixMessage owns payment_info buttons and renders the Pix details.
    if (
      options.length === 0 &&
      buttons.length > 0 &&
      buttons.every((button: AnyRecord) => button?.name === 'payment_info')
    ) {
      return null;
    }

    return this.payload({
      title: this.text(this.get(header, 'title')),
      subtitle: this.text(this.get(header, 'subtitle')),
      body: this.text(this.get(body, 'text')) || this.text(body),
      footer: this.text(this.get(footer, 'text')) || this.text(footer),
      options: options,
    });
  }

  private extractButtonsMessage(
    message: AnyRecord,
  ): InteractiveTemplatePayload | null {
    const buttonsMessage = this.get(message, 'buttonsMessage');
    if (lodash.isEmpty(buttonsMessage)) {
      return null;
    }
    const buttons = this.get(buttonsMessage, 'buttons') || [];
    const options = buttons
      .map((button: AnyRecord) => {
        const buttonText = this.get(button, 'buttonText');
        const nativeFlowInfo = this.get(button, 'nativeFlowInfo');
        const params = this.parseJson(this.get(nativeFlowInfo, 'paramsJson'));
        return this.option({
          text:
            this.text(this.get(buttonText, 'displayText')) ||
            this.text(params?.display_text) ||
            this.text(params?.displayText) ||
            this.text(params?.title),
          url: this.text(params?.url),
        });
      })
      .filter(Boolean) as InteractiveMessageOption[];

    return this.payload({
      title: this.text(this.get(buttonsMessage, 'headerText')),
      body:
        this.text(this.get(buttonsMessage, 'contentText')) ||
        this.text(this.get(buttonsMessage, 'text')),
      footer: this.text(this.get(buttonsMessage, 'footerText')),
      options: options,
    });
  }

  private extractTemplateMessage(
    message: AnyRecord,
  ): InteractiveTemplatePayload | null {
    const templateMessage = this.get(message, 'templateMessage');
    if (lodash.isEmpty(templateMessage)) {
      return null;
    }
    const template =
      this.get(templateMessage, 'hydratedTemplate') || templateMessage;
    const buttons = this.get(template, 'hydratedButtons') || [];
    const options = buttons
      .map((button: AnyRecord) => {
        const quickReply = this.get(button, 'quickReplyButton');
        const urlButton = this.get(button, 'urlButton');
        const callButton = this.get(button, 'callButton');
        return this.option({
          text:
            this.text(this.get(quickReply, 'displayText')) ||
            this.text(this.get(urlButton, 'displayText')) ||
            this.text(this.get(callButton, 'displayText')),
          url: this.text(this.get(urlButton, 'url')),
          description: this.text(this.get(callButton, 'phoneNumber')),
        });
      })
      .filter(Boolean) as InteractiveMessageOption[];

    return this.payload({
      title: this.text(this.get(template, 'hydratedTitleText')),
      body: this.text(this.get(template, 'hydratedContentText')),
      footer: this.text(this.get(template, 'hydratedFooterText')),
      options: options,
    });
  }

  private extractInteractiveResponse(
    message: AnyRecord,
  ): InteractiveTemplatePayload | null {
    const buttonsResponse = this.get(message, 'buttonsResponseMessage');
    if (!lodash.isEmpty(buttonsResponse)) {
      return this.payload({
        body: this.text(this.get(buttonsResponse, 'selectedDisplayText')),
        options: [],
      });
    }

    const listResponse = this.get(message, 'listResponseMessage');
    if (!lodash.isEmpty(listResponse)) {
      const singleSelectReply = this.get(listResponse, 'singleSelectReply');
      return this.payload({
        title: this.text(this.get(listResponse, 'title')),
        body:
          this.text(this.get(listResponse, 'description')) ||
          this.text(this.get(singleSelectReply, 'selectedRowId')),
        options: [],
      });
    }

    const interactiveResponse = this.get(message, 'interactiveResponseMessage');
    if (lodash.isEmpty(interactiveResponse)) {
      return null;
    }
    const body = this.get(interactiveResponse, 'body');
    const nativeFlowResponse = this.get(
      interactiveResponse,
      'nativeFlowResponseMessage',
    );
    const params = this.parseJson(this.get(nativeFlowResponse, 'paramsJson'));
    return this.payload({
      body:
        this.text(this.get(body, 'text')) ||
        this.text(params?.display_text) ||
        this.text(params?.displayText) ||
        this.text(params?.title) ||
        this.text(params?.id),
      options: [],
    });
  }

  private optionsFromNativeFlowButton(
    button: AnyRecord,
  ): InteractiveMessageOption[] {
    if (!button || button.name === 'payment_info') {
      return [];
    }
    const params = this.parseJson(
      this.get(button, 'buttonParamsJson') ||
        this.get(button, 'buttonParamsJSON'),
    );
    if (!params) {
      return [];
    }

    const sections = params.sections || params?.single_select?.sections;
    if (Array.isArray(sections)) {
      return sections.flatMap((section: AnyRecord) => {
        const rows = section.rows || [];
        return rows
          .map((row: AnyRecord) =>
            this.option({
              text: this.text(row.title) || this.text(row.display_text),
              description:
                this.text(row.description) || this.text(section.title),
            }),
          )
          .filter(Boolean) as InteractiveMessageOption[];
      });
    }

    const option = this.option({
      text:
        this.text(params.display_text) ||
        this.text(params.displayText) ||
        this.text(params.title) ||
        this.text(params.flow_cta) ||
        this.text(params.cta),
      url: this.text(params.url),
      description:
        this.text(params.description) ||
        this.text(params.phone_number) ||
        this.text(params.copy_code),
    });
    return option ? [option] : [];
  }

  private payload(
    payload: InteractiveTemplatePayload,
  ): InteractiveTemplatePayload | null {
    const hasText = [
      payload.title,
      payload.subtitle,
      payload.body,
      payload.footer,
    ].some((value) => !isEmptyString(value || ''));
    if (!hasText && payload.options.length === 0) {
      return null;
    }
    return payload;
  }

  private option(
    option: InteractiveMessageOption,
  ): InteractiveMessageOption | null {
    if (isEmptyString(option.text || '')) {
      return null;
    }
    return {
      text: option.text,
      description: option.description || undefined,
      url: option.url || undefined,
    };
  }

  private parseJson(value: unknown): AnyRecord | null {
    if (!value) {
      return null;
    }
    if (typeof value === 'object') {
      return value as AnyRecord;
    }
    if (typeof value !== 'string') {
      return null;
    }
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  private text(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }

  private get(object: AnyRecord | null | undefined, key: string): any {
    if (!object || typeof object !== 'object') {
      return undefined;
    }
    if (key in object) {
      return object[key];
    }
    const normalized = key.toLowerCase();
    const actualKey = Object.keys(object).find(
      (candidate) => candidate.toLowerCase() === normalized,
    );
    return actualKey ? object[actualKey] : undefined;
  }
}
