import { ILogger } from '@waha/apps/app_sdk/ILogger';
import { ChatWootMessagePartial } from '@waha/apps/chatwoot/consumers/waha/base';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import { PixTemplatePayload, TKey } from '@waha/apps/chatwoot/i18n/templates';
import { MessageToChatWootConverter } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { isEmptyString } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/text';
import { WhatsappToMarkdown } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/markdown';
import {
  nativeFlowButtonParams,
  resolveInteractiveMessage,
} from '@waha/apps/chatwoot/messages/to/chatwoot/utils/nativeflow';
import * as lodash from 'lodash';
import type { proto } from '@adiwajshing/baileys';
import { WAMessage } from '@waha/structures/responses.dto';

/**
 * PIX key card - "payment_info" native flow button with a static PIX key
 */
export class PixKeyMessage implements MessageToChatWootConverter {
  constructor(
    private readonly l: Locale,
    private readonly logger: ILogger,
  ) {}

  convert(
    payload: WAMessage,
    protoMessage: proto.Message | null,
  ): ChatWootMessagePartial | null {
    if (!protoMessage) {
      return null;
    }
    const interactive = resolveInteractiveMessage(protoMessage);
    const params = nativeFlowButtonParams(
      interactive,
      'payment_info',
      this.logger,
    );
    const pixData = this.extractPixData(params);
    if (!pixData) {
      return null;
    }

    const content = this.l.key(TKey.WA_TO_CW_MESSAGE_PIX).r({
      payload: payload,
      message: protoMessage,
      pixData: pixData,
    });

    if (isEmptyString(content)) {
      return null;
    }

    return {
      content: WhatsappToMarkdown(content),
      attachments: [],
      private: undefined,
    };
  }

  private extractPixData(params: any): PixTemplatePayload | null {
    const pixSettings = params?.payment_settings?.find(
      (setting: any) => setting?.type === 'pix_static_code',
    );
    const pixCode = pixSettings?.pix_static_code;
    if (!pixCode) {
      return null;
    }

    const totalAmountFormatted = this.l.FormatCurrency(
      params?.currency,
      params?.total_amount?.value,
      params?.total_amount?.offset,
    );
    const data: PixTemplatePayload = {
      merchantName: pixCode.merchant_name,
      key: pixCode.key,
      keyType: pixCode.key_type,
      currency: params?.currency,
      totalAmount: params?.total_amount?.value,
      totalAmountFormatted: totalAmountFormatted,
      referenceId: params?.reference_id,
    };

    if (lodash.isEmpty(data)) {
      return null;
    }
    return data;
  }
}
