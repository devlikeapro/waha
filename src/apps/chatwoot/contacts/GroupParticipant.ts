import { WAHASessionAPI } from '@waha/apps/app_sdk/waha/WAHASelf';
import { isLidUser, isPnUser, toCusFormat } from '@waha/core/utils/jids';
import { E164Parser } from '@waha/core/utils/PhoneJidNormalizer';

export interface GroupParticipantInfo {
  // The id to show to agents: the phone number when a @lid participant can be resolved
  id: string;
  name: string | null;
  // E.164 phone number (+11111111111) when known
  phone: string | null;
}

function savedName(contact: any): string | null {
  return contact?.name || null;
}

function pushName(contact: any): string | null {
  return contact?.pushName || contact?.pushname || null;
}

/**
 * Resolves who wrote a group message, for the sender label.
 *
 * WhatsApp sends group participants as hidden @lid ids, but saved address book
 * names are stored under the phone number (@c.us), so for a @lid participant
 * we look up the phone number first and prefer the contact saved under it.
 */
export async function ResolveGroupParticipant(
  session: WAHASessionAPI,
  participant: string,
): Promise<GroupParticipantInfo> {
  const contact = await session.getContact(participant).catch(() => null);
  if (!isLidUser(participant)) {
    let phone: string | null = null;
    if (isPnUser(participant)) {
      phone = E164Parser.fromJid(participant);
    }
    return {
      id: participant,
      name: savedName(contact) || pushName(contact),
      phone: phone,
    };
  }

  const pn = await session.findPNByLid(participant).catch(() => null);
  if (!pn) {
    return {
      id: participant,
      name: savedName(contact) || pushName(contact),
      phone: null,
    };
  }

  const phone = toCusFormat(pn);
  const byPhone = await session.getContact(phone).catch(() => null);
  return {
    id: phone,
    name:
      savedName(byPhone) ||
      savedName(contact) ||
      pushName(contact) ||
      pushName(byPhone),
    phone: E164Parser.fromJid(phone),
  };
}
