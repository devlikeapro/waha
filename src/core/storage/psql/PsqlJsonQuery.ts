import { IJsonQuery } from '@waha/core/storage/sql/IJsonQuery';

export class PsqlJsonQuery implements IJsonQuery {
  filter(
    field: string,
    key: string,
    value: any,
    defaultValue?: any,
  ): [string, string] {
    const paths = key.split('.');
    key = paths.pop();
    const jsonPath = paths.map((k) => `'${k}'`).join('->');
    let expression = jsonPath
      ? `${field}::json->${jsonPath}->>'${key}'`
      : `${field}::json->>'${key}'`;
    if (defaultValue !== undefined) {
      const fallback = JSON.stringify(defaultValue).replace(/'/g, "''");
      expression = `COALESCE(${expression}, '${fallback}')`;
    }
    return [`${expression} = ? `, value];
  }

  sortBy(field: string, sortBy: string, direction: string): string {
    const paths = sortBy.split('.');
    sortBy = paths.pop();
    const jsonPath = paths.map((k) => `'${k}'`).join('->');
    if (jsonPath) {
      return `${field}::json->${jsonPath}->>'${sortBy}' ${direction}`;
    }
    return `${field}::json->>'${sortBy}' ${direction}`;
  }
}
