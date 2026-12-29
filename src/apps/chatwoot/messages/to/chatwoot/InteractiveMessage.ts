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
      this.extractInteractiveResponse(message) ||
      this.extractGenericInteractive(message);
    if (!interactive) {
      return null;
    }

    const plainBodyOnly =
      interactive.body &&
      !interactive.title &&
      !interactive.subtitle &&
      !interactive.footer &&
      (!interactive.options || interactive.options.length === 0);
    const content = plainBodyOnly
      ? interactive.body
      : this.locale.key(TKey.WA_TO_CW_MESSAGE_INTERACTIVE).r(interactive);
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

  private extractGenericInteractive(
    message: AnyRecord,
  ): InteractiveTemplatePayload | null {
    if (!this.hasInteractiveMarker(message)) {
      return null;
    }

    const bodies: string[] = [];
    const options: InteractiveMessageOption[] = [];
    const seenBodies = new Set<string>();
    const seenOptions = new Set<string>();

    const addBody = (value: unknown) => {
      const text = this.text(value);
      if (!text || seenBodies.has(text)) {
        return;
      }
      seenBodies.add(text);
      bodies.push(text);
    };
    const addOption = (value: unknown, description?: unknown) => {
      const text = this.text(value);
      if (!text || seenOptions.has(text)) {
        return;
      }
      seenOptions.add(text);
      options.push({
        text: text,
        description: this.text(description),
      });
    };

    const optionArrayKeys = new Set([
      'buttons',
      'options',
      'suggestions',
      'suggested',
      'suggestedprompts',
      'promptsuggestions',
      'quickreplies',
      'rows',
      'actions',
    ]);
    const optionTextKeys = new Set([
      'displaytext',
      'display_text',
      'label',
      'prompttext',
      'suggestiontext',
    ]);
    const bodyKeys = new Set([
      'text',
      'body',
      'content',
      'contenttext',
      'messagetext',
      'submessagetext',
      'caption',
      'description',
    ]);
    const skipKeys = new Set([
      'contextinfo',
      'messagecontextinfo',
      'devicelistmetadata',
      'messagesecret',
      'senderkeyhash',
      'recipientkeyhash',
      'mediakey',
      'fileencsha256',
      'filesha256',
      'directpath',
      'url',
      'thumbnailurl',
      'imageurl',
      'videourl',
    ]);

    const visit = (
      value: unknown,
      key: string,
      inOptions: boolean,
      depth: number,
    ) => {
      if (depth > 14 || value == null) {
        return;
      }
      const normalizedKey = key.toLowerCase();

      if (normalizedKey === 'data' || normalizedKey === 'unifiedresponse') {
        const decoded = this.decodeUnifiedData(value);
        if (decoded) {
          visit(decoded, '', inOptions, depth + 1);
          return;
        }
      }

      if (Array.isArray(value)) {
        const arrayInOptions = inOptions || optionArrayKeys.has(normalizedKey);
        for (const item of value) {
          if (arrayInOptions && typeof item === 'string') {
            addOption(item);
          } else {
            visit(item, '', arrayInOptions, depth + 1);
          }
        }
        return;
      }

      if (typeof value !== 'object') {
        return;
      }

      const record = value as AnyRecord;
      if (record.name === 'payment_info') {
        return;
      }
      if (inOptions) {
        addOption(
          record.display_text ||
            record.displayText ||
            record.title ||
            record.text ||
            record.label ||
            record.name ||
            record.prompt,
          record.description || record.subtitle,
        );
      }

      for (const [childKey, childValue] of Object.entries(record)) {
        const normalizedChildKey = childKey.toLowerCase();
        if (skipKeys.has(normalizedChildKey)) {
          continue;
        }
        if (
          normalizedChildKey === 'buttonparamsjson' ||
          normalizedChildKey === 'paramsjson'
        ) {
          const parsed = this.parseJson(childValue);
          if (parsed) {
            visit(parsed, childKey, inOptions, depth + 1);
          }
          continue;
        }
        if (optionTextKeys.has(normalizedChildKey)) {
          addOption(childValue, record.description || record.subtitle);
          continue;
        }
        if (!inOptions && bodyKeys.has(normalizedChildKey)) {
          if (typeof childValue === 'string') {
            addBody(childValue);
            continue;
          }
        }
        visit(childValue, childKey, inOptions, depth + 1);
      }
    };

    visit(message, '', false, 0);

    const optionTexts = new Set(options.map((option) => option.text));
    const body = bodies
      .filter((text) => !optionTexts.has(text))
      .join('\n\n')
      .slice(0, 8000);
    return this.payload({
      body: body || undefined,
      options: options.slice(0, 20),
    });
  }

  private hasInteractiveMarker(value: unknown, depth: number = 0): boolean {
    if (depth > 10 || !value || typeof value !== 'object') {
      return false;
    }
    if (Array.isArray(value)) {
      return value.some((item) => this.hasInteractiveMarker(item, depth + 1));
    }
    const marker =
      /interactive|richresponse|botforwarded|suggested|promptsuggestion|buttons|template/i;
    return Object.entries(value as AnyRecord).some(([key, child]) => {
      if (marker.test(key)) {
        return true;
      }
      if (
        key.toLowerCase() === 'data' ||
        key.toLowerCase() === 'unifiedresponse'
      ) {
        const decoded = this.decodeUnifiedData(child);
        if (decoded && this.hasInteractiveMarker(decoded, depth + 1)) {
          return true;
        }
      }
      return this.hasInteractiveMarker(child, depth + 1);
    });
  }

  private decodeUnifiedData(value: unknown): unknown | null {
    const candidate =
      value && typeof value === 'object' && 'data' in (value as AnyRecord)
        ? (value as AnyRecord).data
        : value;
    if (!candidate) {
      return null;
    }
    if (typeof candidate === 'object' && !Array.isArray(candidate)) {
      const record = candidate as AnyRecord;
      if (Array.isArray(record.data)) {
        return this.decodeUnifiedData(record.data);
      }
      return candidate;
    }

    let text: string | null = null;
    if (Array.isArray(candidate)) {
      text = Buffer.from(candidate as number[]).toString('utf8');
    } else if (typeof candidate === 'string') {
      text = candidate.trim();
      if (!text.startsWith('{') && !text.startsWith('[')) {
        try {
          text = Buffer.from(text, 'base64').toString('utf8').trim();
        } catch {
          return null;
        }
      }
    }
    if (!text) {
      return null;
    }
    try {
      const parsed = JSON.parse(text);
      return typeof parsed === 'string'
        ? this.decodeUnifiedData(parsed)
        : parsed;
    } catch {
      return null;
    }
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
