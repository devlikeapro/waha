import { ILogger } from '@waha/apps/app_sdk/ILogger';
import { SendAttachment } from '@waha/apps/chatwoot/client/types';
import { ChatWootMessagePartial } from '@waha/apps/chatwoot/consumers/waha/base';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import { TKey } from '@waha/apps/chatwoot/i18n/templates';
import { parseVCardV3, SimpleVCardInfo } from '@waha/core/vcard.wa';
import * as lodash from 'lodash';
import type { proto } from '@adiwajshing/baileys';
import { WAMessage } from '@waha/structures/responses.dto';
import { MessageToChatWootConverter } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { getEngineName } from '@waha/config';
import { WAHAEngine } from '@waha/structures/enums.dto';

export class ShareContactMessage implements MessageToChatWootConverter {
  constructor(
    private readonly locale: Locale,
    private readonly logger: ILogger,
  ) {}

  convert(
    payload: WAMessage,
    protoMessage: proto.Message | null,
  ): ChatWootMessagePartial | null {
    let messages: proto.Message.IContactMessage[];
    if (getEngineName() === WAHAEngine.WEBJS) {
      messages = collectWebjsContactMessages(payload._data);
    } else {
      messages = collectContactMessages(protoMessage);
    }
    if (messages.length === 0) {
      return null;
    }

    const attachments: SendAttachment[] = messages.map((message, index) => ({
      content: Buffer.from(message.vcard, 'utf8').toString('base64'),
      encoding: 'base64',
      filename: `vcard-${index + 1}.vcf`,
    }));

    const contacts: SimpleVCardInfo[] = [];
    for (const message of messages) {
      try {
        const contact = parseVCardV3(message.vcard);
        contact.fullName = contact.fullName || message.displayName || '';
        contacts.push(contact);
      } catch (err) {
        this.logger.error(
          `Error parsing vcard: vcard=${message.vcard}, err=${err}`,
        );
      }
    }

    if (contacts.length === 0 && attachments.length === 0) {
      return null;
    }

    const content = this.locale
      .key(TKey.WA_TO_CW_MESSAGE_CONTACTS)
      .r({ contacts });

    return {
      content,
      attachments,
      private: undefined,
    };
  }
}

function collectContactMessages(
  message: proto.Message | null,
): proto.Message.IContactMessage[] {
  if (lodash.isEmpty(message?.contactsArrayMessage?.contacts)) {
    if (!lodash.isEmpty(message?.contactMessage?.vcard)) {
      return [message!.contactMessage!];
    }
    return [];
  }

  return message!.contactsArrayMessage!.contacts;
}

function collectWebjsContactMessages(
  data: any,
): proto.Message.IContactMessage[] {
  let messages: proto.Message.IContactMessage[] = [];
  if (data?.type === 'vcard') {
    messages = [{ vcard: data.body, displayName: data.vcardFormattedName }];
  }
  if (data?.type === 'multi_vcard') {
    messages = (data.vcardList ?? []).map((contact) => ({
      vcard: contact.vcard,
      displayName: contact.displayName,
    }));
  }
  return messages.filter((message) => !lodash.isEmpty(message.vcard));
}
