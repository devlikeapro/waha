import { normalizeVCardParameters, parseVCardV3 } from './vcard';

describe('parseVCardV3', () => {
  it('parses vcard with waid', () => {
    const vcard =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nORG:Company Name;\nTEL;type=CELL;type=VOICE;waid=911111111111:+91 11111 11111\nEND:VCARD';
    const result = parseVCardV3(vcard);
    expect(result.fullName).toBe('Jane Doe');
    expect(result.phoneNumbers).toEqual(['+91 11111 11111']);
    expect(result.whatsappId).toBe('911111111111');
  });

  it('parses vcard without waid', () => {
    const vcard =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nTEL;type=CELL;type=VOICE:+91 11111 11111\nEND:VCARD';
    const result = parseVCardV3(vcard);
    expect(result.fullName).toBe('Jane Doe');
    expect(result.phoneNumbers).toEqual(['+91 11111 11111']);
    expect(result.whatsappId).toBeNull();
  });

  it('parses WhatsApp vcard with a PHOTO;BASE64 line', () => {
    // Shape WhatsApp sends when the shared contact has a profile photo
    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:;;;;',
      'FN:John Example',
      'TEL;type=Mobile;waid=15550100000:+1 555 010 0000',
      'PHOTO;BASE64:/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwc=',
      'END:VCARD',
    ].join('\n');
    const result = parseVCardV3(vcard);
    expect(result.fullName).toBe('John Example');
    expect(result.phoneNumbers).toEqual(['+1 555 010 0000']);
    expect(result.whatsappId).toBe('15550100000');
  });

  it('parses vcard 2.1 style bare TYPE parameters and CRLF', () => {
    const vcard =
      'BEGIN:VCARD\r\nVERSION:2.1\r\nFN:Jane Doe\r\nTEL;CELL;PREF:+91 11111 11111\r\nEND:VCARD';
    const result = parseVCardV3(vcard);
    expect(result.fullName).toBe('Jane Doe');
    expect(result.phoneNumbers).toEqual(['+91 11111 11111']);
  });
});

describe('normalizeVCardParameters', () => {
  it('names bare encoding and type parameters', () => {
    expect(normalizeVCardParameters('PHOTO;BASE64:abc')).toBe(
      'PHOTO;ENCODING=BASE64:abc',
    );
    expect(normalizeVCardParameters('PHOTO;JPEG;ENCODING=b:abc')).toBe(
      'PHOTO;TYPE=JPEG;ENCODING=b:abc',
    );
    expect(normalizeVCardParameters('NOTE;QUOTED-PRINTABLE:a=3Db')).toBe(
      'NOTE;ENCODING=QUOTED-PRINTABLE:a=3Db',
    );
  });

  it('leaves valid lines, values and folded lines untouched', () => {
    const vcard = [
      'BEGIN:VCARD',
      'FN:Jane;Doe',
      'TEL;type=CELL;waid=911111111111:+91 11111 11111',
      'X-LABEL;LABEL="a:b";CELL:value;with:colons',
      'NOTE:first part',
      ' continued;CELL:part',
      'END:VCARD',
    ].join('\n');
    expect(normalizeVCardParameters(vcard)).toBe(
      [
        'BEGIN:VCARD',
        'FN:Jane;Doe',
        'TEL;type=CELL;waid=911111111111:+91 11111 11111',
        'X-LABEL;LABEL="a:b";TYPE=CELL:value;with:colons',
        'NOTE:first part',
        ' continued;CELL:part',
        'END:VCARD',
      ].join('\n'),
    );
  });
});
