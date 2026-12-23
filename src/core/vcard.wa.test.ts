import { parseVCardV3, toVcardV3 } from './vcard.wa';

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
    expect(result.whatsappId).toBeNull();
  });

  it('reads grouped item phones, first waid wins', () => {
    const vcard = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Jane Doe',
      'item1.TEL;waid=15550100000:+1 555 010 0000',
      'item1.X-ABLabel:Mobile',
      'item2.TEL;waid=15550100001:+1 555 010 0001',
      'item2.X-ABLabel:Work',
      'END:VCARD',
    ].join('\n');
    const result = parseVCardV3(vcard);
    expect(result.phoneNumbers).toEqual(['+1 555 010 0000', '+1 555 010 0001']);
    expect(result.whatsappId).toBe('15550100000');
  });

  it('strips the tel: prefix of vCard 4.0 phones', () => {
    const vcard =
      'BEGIN:VCARD\nVERSION:4.0\nFN:Jane Doe\nTEL;VALUE=uri;TYPE=cell:tel:+1-555-010-0000\nEND:VCARD';
    expect(parseVCardV3(vcard).phoneNumbers).toEqual(['+1-555-010-0000']);
  });

  it('unescapes the name', () => {
    const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:Doe\\, Jane\nEND:VCARD';
    expect(parseVCardV3(vcard).fullName).toBe('Doe, Jane');
  });

  it('builds the name from N when FN is missing', () => {
    const vcard =
      'BEGIN:VCARD\nVERSION:3.0\nN:Doe;Jane;;Dr.;\nTEL:+1 555 010 0000\nEND:VCARD';
    expect(parseVCardV3(vcard).fullName).toBe('Dr. Jane Doe');
  });

  it('returns empty info for text that is not a vcard', () => {
    const empty = { fullName: '', phoneNumbers: [], whatsappId: null };
    expect(parseVCardV3('')).toEqual(empty);
    expect(parseVCardV3('FN:Jane Doe')).toEqual(empty);
  });
});

describe('toVcardV3', () => {
  it('builds vcard with waid and organization', () => {
    const vcard = toVcardV3({
      fullName: 'Jane Doe',
      organization: 'Company Name',
      phoneNumber: '+1 555 010 0000',
      whatsappId: '15550100000',
    } as any);
    expect(vcard).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'ORG:Company Name;',
        'TEL;type=CELL;type=VOICE;waid=15550100000:+1 555 010 0000',
        'END:VCARD',
      ].join('\n'),
    );
  });

  it('builds vcard without waid and organization', () => {
    const vcard = toVcardV3({
      fullName: 'Jane Doe',
      phoneNumber: '+1 555 010 0000',
    } as any);
    expect(vcard).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Jane Doe',
        'TEL;type=CELL;type=VOICE:+1 555 010 0000',
        'END:VCARD',
      ].join('\n'),
    );
  });

  it('escapes name and organization, drops line breaks', () => {
    const vcard = toVcardV3({
      fullName: 'Doe, Jane\nTEL:+1 555 010 0001',
      organization: 'Shop; Co',
      phoneNumber: '+1 555 010 0000',
    } as any);
    expect(vcard).toContain('FN:Doe\\, Jane TEL:+1 555 010 0001\n');
    expect(vcard).toContain('ORG:Shop\\; Co;\n');
    expect(parseVCardV3(vcard)).toEqual({
      fullName: 'Doe, Jane TEL:+1 555 010 0001',
      phoneNumbers: ['+1 555 010 0000'],
      whatsappId: null,
    });
  });

  it('returns a given vcard as-is', () => {
    const raw =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nPHOTO;BASE64:abc\nEND:VCARD';
    expect(toVcardV3({ vcard: raw })).toBe(raw);
  });
});
