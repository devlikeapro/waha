/**
 * vCard parser and writer for vCard 2.1, 3.0 (RFC 2425/2426) and 4.0 (RFC 6350).
 * Tolerant: skips lines it can't read instead of failing.
 * Takes 2.1 bare parameters ("PHOTO;BASE64:") in any version,
 * doesn't require VERSION and doesn't validate values.
 */

/** Parameter of a property; name is null for vCard 2.1 bare ones like BASE64 or CELL */
export interface VCardParameter {
  name: string | null;
  value: string;
}

function escapeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function unescapeValue(value: string): string {
  return value.replace(/\\([\\,;])/g, '$1');
}

function removeLineBreaks(value: string): string {
  return value.replace(/\r\n|\r|\n/g, ' ');
}

function parseParameter(param: string): VCardParameter {
  const separator = param.indexOf('=');
  if (separator === -1) {
    return { name: null, value: param.trim() };
  }
  return {
    name: param.slice(0, separator).trim(),
    value: param.slice(separator + 1).trim(),
  };
}

function stringifyParameter(param: VCardParameter): string {
  if (param.name === null) {
    return removeLineBreaks(param.value);
  }
  return `${removeLineBreaks(param.name)}=${removeLineBreaks(param.value)}`;
}

/** Lines with folded ones (starting with a space or tab) joined back */
function unfoldLines(text: string): string[] {
  const lines: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (lines.length > 0 && /^[ \t]/.test(line)) {
      lines[lines.length - 1] += line.slice(1);
      continue;
    }
    lines.push(line);
  }
  return lines;
}

function isLine(line: string, expected: string): boolean {
  return line.trim().toUpperCase() === expected;
}

/** vCard property; value is kept escaped, as it is in the text */
export class VCardProperty {
  constructor(
    public name: string,
    public value: string,
    public params: VCardParameter[] = [],
    public group: string | null = null,
  ) {}

  /** Property with a text value, escaped */
  static text(
    name: string,
    value: string,
    params: VCardParameter[] = [],
  ): VCardProperty {
    return new VCardProperty(name, escapeValue(value), params);
  }

  /** Property with a compound value (N, ADR, ORG), each component escaped */
  static components(
    name: string,
    values: string[],
    params: VCardParameter[] = [],
  ): VCardProperty {
    return new VCardProperty(name, values.map(escapeValue).join(';'), params);
  }

  /** Property from an unfolded line, null if the line has no value */
  static parse(line: string): VCardProperty | null {
    const separator = line.indexOf(':');
    if (separator === -1) {
      return null;
    }
    const [fullName, ...params] = line.slice(0, separator).split(';');
    const dot = fullName.indexOf('.');
    const name = fullName.slice(dot + 1).trim();
    if (!name) {
      return null;
    }
    const group = dot === -1 ? null : fullName.slice(0, dot).trim();
    return new VCardProperty(
      name,
      line.slice(separator + 1),
      params.filter((param) => param.trim().length > 0).map(parseParameter),
      group,
    );
  }

  is(name: string): boolean {
    return this.name.toUpperCase() === name.toUpperCase();
  }

  /** Value of the first name=value parameter, quotes removed */
  param(name: string): string | null {
    const param = this.params.find(
      (item) => item.name?.toLowerCase() === name.toLowerCase(),
    );
    if (!param) {
      return null;
    }
    return param.value.replace(/^"(.*)"$/, '$1');
  }

  text(): string {
    return unescapeValue(this.value);
  }

  components(): string[] {
    return this.value.split(/(?<!\\);/).map(unescapeValue);
  }

  toString(): string {
    const name = this.group ? `${this.group}.${this.name}` : this.name;
    const head = [name, ...this.params.map(stringifyParameter)].join(';');
    return `${removeLineBreaks(head)}:${removeLineBreaks(this.value)}`;
  }
}

export class VCard {
  public properties: VCardProperty[] = [];

  constructor(public version: string | null = null) {}

  /** First vCard in the text, null if there is none; lines that don't parse are skipped */
  static parse(text: string): VCard | null {
    const lines = unfoldLines(text);
    const begin = lines.findIndex((line) => isLine(line, 'BEGIN:VCARD'));
    if (begin === -1) {
      return null;
    }
    const vcard = new VCard();
    for (const line of lines.slice(begin + 1)) {
      if (isLine(line, 'END:VCARD')) {
        break;
      }
      const property = VCardProperty.parse(line);
      if (!property) {
        continue;
      }
      if (property.is('VERSION')) {
        vcard.version = vcard.version ?? property.value.trim();
        continue;
      }
      vcard.add(property);
    }
    return vcard;
  }

  add(property: VCardProperty): void {
    this.properties.push(property);
  }

  get(name: string): VCardProperty | null {
    return this.properties.find((property) => property.is(name)) ?? null;
  }

  getAll(name: string): VCardProperty[] {
    return this.properties.filter((property) => property.is(name));
  }

  toString(): string {
    const lines = ['BEGIN:VCARD'];
    if (this.version) {
      lines.push(`VERSION:${this.version}`);
    }
    lines.push(...this.properties.map(String));
    lines.push('END:VCARD');
    return lines.join('\n');
  }
}
