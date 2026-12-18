import { Contact, VCardContact } from '@waha/structures/chatting.dto';
import * as ICAL from 'ical.js';

export function toVcardV3(data: Contact | VCardContact): string {
  if (data.vcard) {
    return data.vcard;
  }
  const contact: Contact = data as any;
  const parts = [];
  parts.push('BEGIN:VCARD');
  parts.push('VERSION:3.0');
  parts.push(`FN:${contact.fullName}`);
  if (contact.organization) {
    parts.push(`ORG:${contact.organization};`);
  }
  if (contact.whatsappId) {
    parts.push(
      `TEL;type=CELL;type=VOICE;waid=${contact.whatsappId}:${contact.phoneNumber}`,
    );
  } else {
    parts.push(`TEL;type=CELL;type=VOICE:${contact.phoneNumber}`);
  }
  parts.push('END:VCARD');
  return parts.join('\n');
}

export function normalizePN(phoneNumber: string): string {
  return phoneNumber.replace(/[^0-9]/g, '');
}

export interface SimpleVCardInfo {
  fullName: string;
  phoneNumbers: string[];
  whatsappId: string | null;
}

const VCARD_ENCODINGS = ['BASE64', 'B', 'QUOTED-PRINTABLE', '8BIT', '7BIT'];

// Index of the first ':' outside double quotes, or -1
function findValueSeparator(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      quoted = !quoted;
    } else if (char === ':' && !quoted) {
      return i;
    }
  }
  return -1;
}

function normalizeParameter(param: string): string {
  if (param.includes('=')) {
    return param;
  }
  const upper = param.toUpperCase();
  if (VCARD_ENCODINGS.includes(upper)) {
    return `ENCODING=${param}`;
  }
  return `TYPE=${param}`;
}

/**
 * vCard 2.1 allows parameters without a name (e.g. "PHOTO;BASE64:..." or
 * "TEL;CELL:..."), and WhatsApp still sends them inside 3.0 cards.
 * ical.js rejects such parameters, so give them their implied names:
 * encodings become ENCODING=..., everything else TYPE=...
 */
export function normalizeVCardParameters(vcardText: string): string {
  return vcardText
    .split(/\r?\n/)
    .map((line) => {
      // Folded continuation lines belong to the previous property
      if (line.startsWith(' ') || line.startsWith('\t')) {
        return line;
      }
      const separator = findValueSeparator(line);
      if (separator === -1) {
        return line;
      }
      const head = line.slice(0, separator);
      if (!head.includes(';')) {
        return line;
      }
      const [name, ...params] = head.split(';');
      const normalized = params
        .filter((param) => param.length > 0)
        .map(normalizeParameter);
      return [name, ...normalized].join(';') + line.slice(separator);
    })
    .join('\n');
}

export function parseVCardV3(vcardText: string): SimpleVCardInfo {
  const parsed = (ICAL as any).parse(normalizeVCardParameters(vcardText));
  const comp = new (ICAL as any).Component(parsed);

  // FN preferred, fallback to N
  let fullName = comp.getFirstPropertyValue('fn') as string | undefined;
  if (!fullName) {
    const n = comp.getFirstPropertyValue('n') as string | undefined;
    if (n) {
      const [family, given, additional, prefix, suffix] = ('' + n).split(';');
      fullName = [prefix, given, additional, family, suffix]
        .filter(Boolean)
        .join(' ')
        .trim();
    }
  }

  // Collect all TEL values and waid parameter
  let waid: string | null = null;
  const phoneNumbers = comp
    .getAllProperties('tel')
    .map((p) => {
      const w = p.getParameter('waid');
      if (w && !waid) {
        waid = String(w);
      }
      return String(p.getFirstValue() ?? '');
    })
    .filter((n) => n.length > 0);

  return {
    fullName: fullName || '',
    phoneNumbers: phoneNumbers,
    whatsappId: waid,
  };
}
