import { VCard, VCardParameter, VCardProperty } from '@waha/core/vcard';
import { Contact, VCardContact } from '@waha/structures/chatting.dto';

export function toVcardV3(data: Contact | VCardContact): string {
  if (data.vcard) {
    return data.vcard;
  }
  const contact: Contact = data as any;
  const vcard = new VCard('3.0');
  vcard.add(VCardProperty.text('FN', contact.fullName ?? ''));
  if (contact.organization) {
    vcard.add(VCardProperty.components('ORG', [contact.organization, '']));
  }
  const params: VCardParameter[] = [
    { name: 'type', value: 'CELL' },
    { name: 'type', value: 'VOICE' },
  ];
  if (contact.whatsappId) {
    params.push({ name: 'waid', value: contact.whatsappId });
  }
  vcard.add(new VCardProperty('TEL', contact.phoneNumber ?? '', params));
  return vcard.toString();
}

export function normalizePN(phoneNumber: string): string {
  return phoneNumber.replace(/[^0-9]/g, '');
}

export interface SimpleVCardInfo {
  fullName: string;
  phoneNumbers: string[];
  whatsappId: string | null;
}

/** "N:family;given;additional;prefix;suffix" as a display name */
function nameFromN(n: VCardProperty): string {
  const [family, given, additional, prefix, suffix] = n.components();
  return [prefix, given, additional, family, suffix]
    .filter(Boolean)
    .join(' ')
    .trim();
}

/** Never throws, a text that is not a vCard gives empty info */
export function parseVCardV3(text: string): SimpleVCardInfo {
  const vcard = VCard.parse(text ?? '');
  if (!vcard) {
    return { fullName: '', phoneNumbers: [], whatsappId: null };
  }

  // FN preferred, fallback to N
  let fullName = vcard.get('FN')?.text().trim() ?? '';
  const n = vcard.get('N');
  if (!fullName && n) {
    fullName = nameFromN(n);
  }

  // Collect all TEL values and waid parameter
  let waid: string | null = null;
  const phoneNumbers: string[] = [];
  for (const tel of vcard.getAll('TEL')) {
    waid = waid ?? tel.param('waid');
    // vCard 4.0 writes phones as "tel:" URIs
    const phoneNumber = tel.value.trim().replace(/^tel:/i, '');
    if (phoneNumber) {
      phoneNumbers.push(phoneNumber);
    }
  }

  return {
    fullName: fullName,
    phoneNumbers: phoneNumbers,
    whatsappId: waid,
  };
}
