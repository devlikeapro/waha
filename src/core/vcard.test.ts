import { VCard, VCardProperty } from './vcard';

describe('VCard.parse', () => {
  it('reads version apart from properties', () => {
    const vcard = VCard.parse(
      'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nEND:VCARD',
    );
    expect(vcard.version).toBe('3.0');
    expect(vcard.properties.map((property) => property.name)).toEqual(['FN']);
  });

  it('parses a card without version', () => {
    const vcard = VCard.parse('BEGIN:VCARD\nFN:Jane Doe\nEND:VCARD');
    expect(vcard.version).toBeNull();
    expect(vcard.get('FN').text()).toBe('Jane Doe');
  });

  it('returns null for text without a card', () => {
    expect(VCard.parse('')).toBeNull();
    expect(VCard.parse('FN:Jane Doe')).toBeNull();
  });

  it('reads only the first card, between BEGIN and END', () => {
    const vcard = VCard.parse(
      'FN:Outside\nbegin:vcard\nFN:Jane Doe\nend:vcard\nTEL:+1 555 010 0000\nBEGIN:VCARD\nEND:VCARD',
    );
    expect(vcard.properties.map((property) => property.name)).toEqual(['FN']);
    expect(vcard.get('FN').text()).toBe('Jane Doe');
  });

  it('skips lines it cannot parse', () => {
    const vcard = VCard.parse(
      'BEGIN:VCARD\nFN:Jane Doe\nthis line has no colon\n;type=CELL:+1\nTEL:+1 555 010 0000\nEND:VCARD',
    );
    expect(vcard.properties.map((property) => property.name)).toEqual([
      'FN',
      'TEL',
    ]);
  });

  it('joins folded lines, also inside parameters', () => {
    const vcard = VCard.parse(
      [
        'BEGIN:VCARD',
        'FN:Jane',
        '  Doe',
        'PHOTO;BASE64:/9j/4AAQ',
        '\tSkZJRg==',
        'TEL;type=CELL;',
        ' waid=15550100000:+1 555 010 0000',
        'END:VCARD',
      ].join('\r\n'),
    );
    expect(vcard.get('FN').text()).toBe('Jane Doe');
    expect(vcard.get('PHOTO').value).toBe('/9j/4AAQSkZJRg==');
    expect(vcard.get('TEL').param('waid')).toBe('15550100000');
  });

  it('reads groups, bare and named parameters', () => {
    const vcard = VCard.parse(
      'BEGIN:VCARD\nitem1.TEL;CELL;type=VOICE;X-LABEL="Main":+1 555 010 0000\nEND:VCARD',
    );
    const tel = vcard.get('tel');
    expect(tel.group).toBe('item1');
    expect(tel.name).toBe('TEL');
    expect(tel.params).toEqual([
      { name: null, value: 'CELL' },
      { name: 'type', value: 'VOICE' },
      { name: 'X-LABEL', value: '"Main"' },
    ]);
    expect(tel.param('TYPE')).toBe('VOICE');
    expect(tel.param('x-label')).toBe('Main');
    expect(tel.param('CELL')).toBeNull();
  });

  it('keeps values escaped, unescapes on text() and components()', () => {
    const vcard = VCard.parse(
      'BEGIN:VCARD\nN:Doe\\, Jr.;Jane;;;\nNOTE:a\\;b\\\\c:d\nEND:VCARD',
    );
    expect(vcard.get('N').value).toBe('Doe\\, Jr.;Jane;;;');
    expect(vcard.get('N').components()).toEqual([
      'Doe, Jr.',
      'Jane',
      '',
      '',
      '',
    ]);
    expect(vcard.get('NOTE').text()).toBe('a;b\\c:d');
  });

  it('finds all properties by name, case-insensitive', () => {
    const vcard = VCard.parse(
      'BEGIN:VCARD\ntel:+1 555 010 0000\nTEL:+1 555 010 0001\nEND:VCARD',
    );
    expect(vcard.getAll('TEL').map((property) => property.value)).toEqual([
      '+1 555 010 0000',
      '+1 555 010 0001',
    ]);
    expect(vcard.get('EMAIL')).toBeNull();
  });
});

describe('VCard.toString', () => {
  it('writes back what was parsed', () => {
    const text = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Doe\\, Jr.;Jane;;;',
      'FN:Jane Doe',
      'item1.TEL;CELL;type=VOICE;waid=15550100000:+1 555 010 0000',
      'item1.X-ABLabel:Mobile',
      'PHOTO;BASE64:/9j/4AAQSkZJRg==',
      'END:VCARD',
    ].join('\n');
    expect(VCard.parse(text).toString()).toBe(text);
  });

  it('builds escaped properties without line breaks', () => {
    const vcard = new VCard('3.0');
    vcard.add(VCardProperty.text('FN', 'Doe, Jane\\\nJr.'));
    vcard.add(VCardProperty.components('N', ['Doe; Jr.', 'Jane', '', '', '']));
    vcard.add(
      new VCardProperty('TEL', '+1 555 010 0000', [
        { name: 'type', value: 'CELL' },
      ]),
    );
    expect(vcard.toString()).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Doe\\, Jane\\\\ Jr.',
        'N:Doe\\; Jr.;Jane;;;',
        'TEL;type=CELL:+1 555 010 0000',
        'END:VCARD',
      ].join('\n'),
    );
    expect(VCard.parse(vcard.toString()).get('FN').text()).toBe(
      'Doe, Jane\\ Jr.',
    );
  });

  it('skips the version line when there is none', () => {
    const vcard = new VCard();
    vcard.add(VCardProperty.text('FN', 'Jane Doe'));
    expect(vcard.toString()).toBe('BEGIN:VCARD\nFN:Jane Doe\nEND:VCARD');
  });

  it('converts with String() and template literals', () => {
    const vcard = new VCard('3.0');
    vcard.add(VCardProperty.text('FN', 'Jane Doe'));
    expect(String(vcard)).toBe(
      'BEGIN:VCARD\nVERSION:3.0\nFN:Jane Doe\nEND:VCARD',
    );
    expect(`${vcard}`).toBe(vcard.toString());
  });
});
