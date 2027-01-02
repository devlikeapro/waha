import { TrimString } from '@waha/nestjs/validation/TrimString';

/**
 * Trim and upper-case a string, leave other values as is
 * @param value
 * @constructor
 */
export function TrimUpperCase({ value }: { value: any }) {
  const trimmed = TrimString({ value: value });
  if (typeof trimmed === 'string') {
    return trimmed.toUpperCase();
  }
  return trimmed;
}
