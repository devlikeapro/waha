import { WAHASessionAPI } from '@waha/apps/app_sdk/waha/WAHASelf';
import { isLidUser, toCusFormat } from '@waha/core/utils/jids';
import { E164Parser } from '@waha/core/utils/PhoneJidNormalizer';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

export interface ParticipantInfo {
  jid: string | null;
  lid: string | null;
  phoneNumberE164: string | null;
  phoneNumberFormatted: string | null;
  name: string | null;
  pushName: string | null;
}

/**
 * Formats E.164 phone number for humans - "+34 600 00 00 00"
 */
function FormatPhoneNumber(e164: string | null): string | null {
  if (!e164) {
    return null;
  }
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed?.isValid()) {
    return e164;
  }
  return parsed.formatInternational();
}

/**
 * Fetches everything we know about a group participant - ids, phone number and names
 */
export async function FetchParticipantInfo(
  session: WAHASessionAPI,
  participant: string,
): Promise<ParticipantInfo> {
  let lid: string | null = null;
  let jid: string | null = participant;
  if (isLidUser(participant)) {
    lid = participant;
    jid = await session.findPNByLid(participant).catch(() => null);
  }
  if (jid) {
    jid = toCusFormat(jid);
  }
  // Saved contact names are stored under the phone number, not under @lid
  const contact: any = await session.getContact(jid || lid).catch(() => null);
  let pushName = contact?.pushName || contact?.pushname || null;
  if (!pushName && jid && lid) {
    // Push name may exist only on the @lid contact
    const lidContact: any = await session.getContact(lid).catch(() => null);
    pushName = lidContact?.pushName || lidContact?.pushname || null;
  }
  const phoneNumberE164 = E164Parser.fromJid(jid);
  return {
    jid: jid,
    lid: lid,
    phoneNumberE164: phoneNumberE164,
    phoneNumberFormatted: FormatPhoneNumber(phoneNumberE164),
    name: contact?.name || null,
    pushName: pushName,
  };
}
