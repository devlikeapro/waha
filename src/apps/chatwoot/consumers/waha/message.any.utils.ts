import { proto } from '@adiwajshing/baileys';
import { MessageSource, WAMessage } from '@waha/structures/responses.dto';

export function GetHDImageParentId(data: any): string | undefined {
  const message = data?.Message ?? data?.message;
  const association = message?.messageContextInfo?.messageAssociation;
  if (
    association?.associationType !==
      proto.MessageAssociation.AssociationType.HD_IMAGE_DUAL_UPLOAD ||
    !message.associatedChildMessage?.message?.imageMessage
  ) {
    return undefined;
  }
  // GOWS uses ID, NOWEB uses id.
  const key = association.parentMessageKey;
  const id = key?.ID ?? key?.id;
  return typeof id === 'string' ? id : undefined;
}

/**
 * Mark ChatWoot conversation as seen by the agent when we reply from the phone (or another linked device).
 * Not for messages sent via API (ChatWoot, bots).
 */
export function ShouldMarkAsReadOnPhoneReply(
  payload: Partial<Pick<WAMessage, 'fromMe' | 'source'>>,
): boolean {
  if (!payload.fromMe) {
    return false;
  }
  return payload.source === MessageSource.APP;
}
