export const PIN_RULE_MSG = 'PIN must be exactly 4 digits.';
export const PASSWORD_RULE_MSG =
  'Password must be at least 8 alphanumeric characters (letters & numbers only).';

/** Strictly 4 numeric digits (0-9) matching the 4-dot PIN keypad. */
export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/** At least 8 characters, strictly alphanumeric, containing letters and numbers. */
export function isValidPassword(password: string): boolean {
  return /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,}$/.test(password);
}
