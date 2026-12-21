/** The trainer-name rule, shared by the forms and the API (api/_lib/auth.ts imports it): 3–20 letters, digits or _. */
export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export const USERNAME_RULE = 'Trainer name: 3–20 letters, numbers or _';

/** Why a typed trainer name cannot be used yet (null = well-formed). */
export function usernameProblem(name: string): string | null {
  if (name.length < 3) return 'At least 3 characters';
  if (name.length > 20) return 'At most 20 characters';
  if (!USERNAME_RE.test(name)) return 'Letters, numbers and _ only';
  return null;
}
