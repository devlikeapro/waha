import { toCusFormat } from '@waha/core/utils/jids';
import { StatusPrivacy, StatusPrivacyType } from '@waha/structures/status.dto';

function parseJidEntry(entry: any): string | null {
  if (typeof entry === 'string') {
    return entry;
  }
  if (entry?.User && entry?.Server) {
    return `${entry.User}@${entry.Server}`;
  }
  return null;
}

function parseStatusPrivacyEntry(entry: any): StatusPrivacy {
  const type = (entry?.Type ?? StatusPrivacyType.CONTACTS) as StatusPrivacyType;
  const jids = Array.isArray(entry?.List) ? entry.List : [];
  const contacts: string[] = [];
  for (const jid of jids) {
    const parsed = parseJidEntry(jid);
    if (parsed) {
      contacts.push(toCusFormat(parsed));
    }
  }
  return {
    type: type,
    contacts: contacts,
    isDefault: entry?.IsDefault !== false,
  };
}

/**
 * Pick the default list from the GOWS "GetStatusPrivacy" payload - a list of
 * whatsmeow's types.StatusPrivacy: { Type, List: [jid...], IsDefault }.
 * The default list is the first one; the others are not what the account uses.
 */
export function parseGowsStatusPrivacy(entries: any): StatusPrivacy {
  const list = Array.isArray(entries) ? entries : [];
  const selected = list.find((entry) => entry?.IsDefault === true) ?? list[0];
  return parseStatusPrivacyEntry(selected);
}
