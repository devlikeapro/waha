import { ILogger } from '@waha/apps/app_sdk/ILogger';
import { ChatWootMessagePartial } from '@waha/apps/chatwoot/consumers/waha/base';
import { Locale } from '@waha/apps/chatwoot/i18n/locale';
import {
  PixChargeTemplatePayload,
  TKey,
} from '@waha/apps/chatwoot/i18n/templates';
import { MessageToChatWootConverter } from '@waha/apps/chatwoot/messages/to/chatwoot';
import { isEmptyString } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/text';
import { WhatsappToMarkdown } from '@waha/apps/chatwoot/messages/to/chatwoot/utils/markdown';
import {
  nativeFlowButtonParams,
  resolveInteractiveMessage,
} from '@waha/apps/chatwoot/messages/to/chatwoot/utils/nativeflow';
import type { proto } from '@adiwajshing/baileys';
import { WAMessage } from '@waha/structures/responses.dto';

/**
 * PIX charge card - "review_and_pay" native flow button with the amount, the items
 * and the bank code (pix_dynamic_code) when there is one
 */
export class PixChargeMessage implements MessageToChatWootConverter {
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
      'review_and_pay',
      this.logger,
    );
    // GOWS keeps the body on the outer message, next to the nested native flow
    const description =
      protoMessage.interactiveMessage?.body?.text ?? interactive?.body?.text;
    const pixData = this.extractPixData(params, description);
    if (!pixData) {
      return null;
    }

    const content = this.l.key(TKey.WA_TO_CW_MESSAGE_PIX_CHARGE).r({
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

  private extractPixData(
    params: any,
    description: string | null | undefined,
  ): PixChargeTemplatePayload | null {
    const setting = params?.payment_settings?.find(
      (item: any) =>
        item?.type === 'pix_static_code' || item?.type === 'pix_dynamic_code',
    );
    const pix = setting?.pix_dynamic_code ?? setting?.pix_static_code;
    if (!pix) {
      return null;
    }
    const currency = params?.currency;
    const items = (params?.order?.items ?? []).map((item: any) => ({
      name: item?.name,
      quantity: item?.quantity,
      amountFormatted: this.l.FormatCurrency(
        currency,
        item?.amount?.value,
        item?.amount?.offset,
      ),
    }));
    return {
      merchantName: pix.merchant_name,
      key: pix.key,
      keyType: pix.key_type,
      code: setting?.pix_dynamic_code?.code,
      currency: currency,
      totalAmountFormatted: this.l.FormatCurrency(
        currency,
        params?.total_amount?.value,
        params?.total_amount?.offset,
      ),
      referenceId: params?.reference_id,
      description: description || undefined,
      items: items,
    };
  }
}
