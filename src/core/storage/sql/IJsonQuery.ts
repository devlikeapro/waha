export interface IJsonQuery {
  filter(
    field: string,
    key: string,
    value: any,
    defaultValue?: any,
  ): [string, string];
  sortBy(field: string, sortBy: string, direction: string): string;
}
