import { ulid as _ulid, isValid as _isValid } from "ulidx";

export function generateUlid(): string {
  return _ulid();
}

export function isValidUlid(value: string): boolean {
  return _isValid(value);
}

/** The anonymous user ID (26 zeros — a valid ULID). */
export const ANONYMOUS_USER_ID = "00000000000000000000000000";
