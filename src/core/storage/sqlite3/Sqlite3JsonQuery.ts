import { IJsonQuery } from '@waha/core/storage/sql/IJsonQuery';

export class Sqlite3JsonQuery implements IJsonQuery {
  filter(
    field: string,
    key: string,
    value: any,
    defaultValue?: any,
  ): [string, string] {
    const jsonPath = `$.${key}`;
    let expression = `${field}->'${jsonPath}'`;
    if (defaultValue !== undefined) {
      const fallback = JSON.stringify(defaultValue).replace(/'/g, "''");
      expression = `COALESCE(${expression}, '${fallback}')`;
    }
    return [`${expression} = ?`, `${value}`];
  }

  sortBy(field: string, sortBy: string, direction: string): string {
    const jsonPath = `$.${sortBy}`;
    return `${field}->'${jsonPath}' ${direction}`;
  }
}
