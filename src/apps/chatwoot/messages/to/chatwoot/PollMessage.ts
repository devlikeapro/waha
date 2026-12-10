import { ChatWootMessagePartial } from '@waha/apps/chatwoot/consumers/waha/base';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import { PollCreationMessage, TKey } from '@waha/apps/chatwoot/i18n/templates';
import { MessageToChatWootConverter } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { isEmptyString } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/text';
import { WhatsappToMarkdown } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/markdown';
import type { proto } from '@adiwajshing/baileys';
import { WAMessage } from '@waha/structures/responses.dto';
import * as lodash from 'lodash';

export class PollMessage implements MessageToChatWootConverter {
  constructor(private readonly locale: Locale) {}

  convert(
    payload: WAMessage,
    protoMessage: proto.Message | null,
  ): ChatWootMessagePartial | null {
    // v4 is a wrapper around another poll version
    const message =
      protoMessage?.pollCreationMessageV4?.message ?? protoMessage;
    let poll: PollCreationMessage = null;
    if (!lodash.isEmpty(message?.pollCreationMessage)) {
      poll = message.pollCreationMessage;
    }
    if (!lodash.isEmpty(message?.pollCreationMessageV2)) {
      poll = message.pollCreationMessageV2;
    }
    if (!lodash.isEmpty(message?.pollCreationMessageV3)) {
      poll = message.pollCreationMessageV3;
    }
    if (!lodash.isEmpty(message?.pollCreationMessageV5)) {
      poll = message.pollCreationMessageV5;
    }
    if (!lodash.isEmpty(message?.pollCreationMessageV6)) {
      poll = message.pollCreationMessageV6;
    }
    if (!poll) {
      return null;
    }

    const content = this.locale
      .key(TKey.WA_TO_CW_MESSAGE_POLL)
      .r({ payload: payload, poll: poll, message: protoMessage });

    if (isEmptyString(content)) {
      return null;
    }

    return {
      content: WhatsappToMarkdown(content),
      attachments: [],
      private: undefined,
    };
  }
}
