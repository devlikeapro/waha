import { MessageSource, WAMessage } from '@waha/structures/responses.dto';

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
