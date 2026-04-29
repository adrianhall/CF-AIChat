import { ulid as _ulid, isValid as _isValid } from "ulidx";

export function generateUlid(): string {
  return _ulid();
}

export function isValidUlid(value: string): boolean {
  return _isValid(value);
}
