import { parseGowsStatusPrivacy } from '@waha/core/engines/gows/statusprivacy';
import { StatusPrivacyType } from '@waha/structures/status.dto';

describe('parseGowsStatusPrivacy', () => {
  it('parses "My contacts except..." with the excluded list', () => {
    const privacy = parseGowsStatusPrivacy([
      {
        Type: 'blacklist',
        List: ['5511999999999@s.whatsapp.net', '123123123123@lid'],
        IsDefault: true,
      },
      { Type: 'contacts', List: null, IsDefault: false },
    ]);
    expect(privacy).toEqual({
      type: StatusPrivacyType.BLACKLIST,
      contacts: ['5511999999999@c.us', '123123123123@lid'],
      isDefault: true,
    });
  });

  it('parses "Only share with..." (whitelist)', () => {
    const privacy = parseGowsStatusPrivacy([
      {
        Type: 'whitelist',
        List: ['5511999999999@s.whatsapp.net'],
        IsDefault: true,
      },
    ]);
    expect(privacy.type).toBe(StatusPrivacyType.WHITELIST);
    expect(privacy.contacts).toEqual(['5511999999999@c.us']);
  });

  it('picks the default list even when it is not the first one', () => {
    const privacy = parseGowsStatusPrivacy([
      { Type: 'contacts', List: [], IsDefault: false },
      {
        Type: 'blacklist',
        List: ['5511999999999@s.whatsapp.net'],
        IsDefault: true,
      },
    ]);
    expect(privacy.type).toBe(StatusPrivacyType.BLACKLIST);
  });

  it('falls back to all contacts when there is no list', () => {
    const expected = {
      type: StatusPrivacyType.CONTACTS,
      contacts: [],
      isDefault: true,
    };
    expect(parseGowsStatusPrivacy([])).toEqual(expected);
    expect(parseGowsStatusPrivacy(null)).toEqual(expected);
  });

  it('accepts JIDs serialized as { User, Server } and skips garbage entries', () => {
    const privacy = parseGowsStatusPrivacy([
      {
        Type: 'blacklist',
        List: [
          { User: '5511999999999', Server: 's.whatsapp.net' },
          null,
          42,
          {},
        ],
        IsDefault: true,
      },
    ]);
    expect(privacy.contacts).toEqual(['5511999999999@c.us']);
  });

  it('keeps unknown types as they are (open set)', () => {
    expect(
      parseGowsStatusPrivacy([{ Type: 'something_new', IsDefault: true }]).type,
    ).toBe('something_new');
  });
});
