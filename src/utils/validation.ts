export function normalizeText(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function timestampNow() {
  return new Date().toISOString();
}
