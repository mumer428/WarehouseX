import { EPS, LocationType, RobotType } from './types';

function isDigitChar(c: string): boolean {
  return c >= '0' && c <= '9';
}

export function trimStr(s: string): string {
  return s.trim();
}

export function toUpper(s: string): string {
  return s.toUpperCase();
}

export function splitLine(line: string, sep: string, maxParts = 8): string[] {
  const parts: string[] = [];
  let start = 0;
  while (parts.length < maxParts) {
    const pos = line.indexOf(sep, start);
    if (pos === -1) {
      parts.push(line.slice(start).trim());
      break;
    }
    parts.push(line.slice(start, pos).trim());
    start = pos + 1;
    if (start === line.length && parts.length < maxParts) {
      parts.push('');
      break;
    }
  }
  return parts;
}

export function isPositiveInteger(s: string): boolean {
  if (!s) return false;
  for (let i = 0; i < s.length; i++) {
    if (!isDigitChar(s[i])) return false;
  }
  return true;
}

export function isValidId(id: string, prefix: string): boolean {
  if (!prefix || id.length <= prefix.length) return false;
  if (!id.startsWith(prefix)) return false;
  return isPositiveInteger(id.slice(prefix.length));
}

export function parseIntStrict(s: string): { ok: boolean; value: number } {
  const t = s.trim();
  if (!t) return { ok: false, value: 0 };
  let idx = 0;
  if (t[0] === '+' || t[0] === '-') {
    if (t.length === 1) return { ok: false, value: 0 };
    idx = 1;
  }
  for (let i = idx; i < t.length; i++) {
    if (!isDigitChar(t[i])) return { ok: false, value: 0 };
  }
  const n = Number.parseInt(t, 10);
  if (!Number.isSafeInteger(n)) return { ok: false, value: 0 };
  return { ok: true, value: n };
}

export function parseDoubleStrict(s: string): { ok: boolean; value: number } {
  const t = s.trim();
  if (!t) return { ok: false, value: 0 };
  let hasDigit = false;
  let hasDot = false;
  let idx = 0;
  if (t[0] === '+' || t[0] === '-') {
    if (t.length === 1) return { ok: false, value: 0 };
    idx = 1;
  }
  for (let i = idx; i < t.length; i++) {
    if (isDigitChar(t[i])) {
      hasDigit = true;
    } else if (t[i] === '.' && !hasDot) {
      hasDot = true;
    } else {
      return { ok: false, value: 0 };
    }
  }
  if (!hasDigit) return { ok: false, value: 0 };
  const val = Number.parseFloat(t);
  if (!Number.isFinite(val)) return { ok: false, value: 0 };
  return { ok: true, value: val };
}

// Deterministic ID comparison: prefix first, then numeric part (so L9 < L10, P200 < P1000)
export function compareIds(a: string, b: string): number {
  let i = 0;
  while (i < a.length && !isDigitChar(a[i])) i++;
  let j = 0;
  while (j < b.length && !isDigitChar(b[j])) j++;

  const prefixA = a.slice(0, i);
  const prefixB = b.slice(0, j);
  if (prefixA !== prefixB) return prefixA < prefixB ? -1 : 1;

  let numA = a.slice(i);
  let numB = b.slice(j);
  if (!numA && !numB) return 0;
  if (!numA) return -1;
  if (!numB) return 1;

  numA = numA.replace(/^0+/, '') || '0';
  numB = numB.replace(/^0+/, '') || '0';

  if (numA.length !== numB.length) return numA.length < numB.length ? -1 : 1;
  if (numA !== numB) return numA < numB ? -1 : 1;
  return 0;
}

export function parseLocationType(s: string): LocationType | null {
  const up = s.trim().toUpperCase();
  if (up === 'RACK') return LocationType.RACK;
  if (up === 'PACKING') return LocationType.PACKING;
  if (up === 'CHARGING') return LocationType.CHARGING;
  return null;
}

export function parseRobotType(s: string): RobotType | null {
  const up = s.trim().toUpperCase();
  if (up === 'PICKER') return RobotType.PICKER;
  if (up === 'CARRIER') return RobotType.CARRIER;
  if (up === 'HEAVY' || up === 'HEAVYDUTY') return RobotType.HEAVY;
  return null;
}

export function legConsumption(
  distance: number,
  rate: number,
  carriedKg: number,
  maxCapacityKg: number
): number {
  let loadFactor = 1.0;
  if (maxCapacityKg > EPS && carriedKg > 0.0) {
    loadFactor += 0.5 * (carriedKg / maxCapacityKg);
  }
  return distance * rate * loadFactor;
}

export function oneDecimal(v: number): string {
  return v.toFixed(1);
}
