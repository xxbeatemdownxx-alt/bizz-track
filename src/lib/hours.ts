import { divRoundHalfUp, toHundredths } from './money';
import type { TimeEntry } from './types';

/** Minutes worked. End before start is treated as an overnight shift. */
export function workedMinutes(startMinutes: number, endMinutes: number, breakMinutes = 0): number {
  let span = endMinutes - startMinutes;
  if (span < 0) span += 24 * 60;
  return Math.max(0, span - breakMinutes);
}

/** Minutes to hours in hundredths, half up: 383 min -> 638 (6.38 h). */
export function minutesToHundredths(minutes: number): number {
  return divRoundHalfUp(minutes * 100, 60);
}

export function minutesToHours(minutes: number): number {
  return minutesToHundredths(minutes) / 100;
}

/** The hours billed for an entry (rounded displayed number), excluding drive time unless asked. */
export function entryHours(e: TimeEntry, includeDrive = true): number {
  const base =
    e.durationOverrideHours != null
      ? toHundredths(e.durationOverrideHours)
      : minutesToHundredths(workedMinutes(e.startMinutes, e.endMinutes, e.breakMinutes));
  const drive = includeDrive && e.driveHours ? toHundredths(e.driveHours) : 0;
  return (base + drive) / 100;
}

/** Does a typed duration disagree with end minus start? */
export function durationMismatch(e: Pick<TimeEntry, 'startMinutes' | 'endMinutes' | 'breakMinutes'>, typedHours: number): boolean {
  return toHundredths(typedHours) !== minutesToHundredths(workedMinutes(e.startMinutes, e.endMinutes, e.breakMinutes));
}

/** 6.75 -> "6.75", 6 -> "6", 6.5 -> "6.5" */
export function formatHours(hours: number): string {
  const h = toHundredths(hours);
  const whole = Math.trunc(h / 100);
  const frac = Math.abs(h % 100);
  const sign = h < 0 && whole === 0 ? '-' : '';
  if (frac === 0) return `${sign}${whole}`;
  return `${sign}${whole}.${frac.toString().padStart(2, '0').replace(/0$/, '')}`;
}

/** For the entries list, always 2 decimals: 6 -> "6.00" */
export function formatHours2(hours: number): string {
  const h = toHundredths(hours);
  const whole = Math.trunc(h / 100);
  return `${h < 0 && whole === 0 ? '-' : ''}${whole}.${Math.abs(h % 100).toString().padStart(2, '0')}`;
}

/** 495 -> "8:15 AM" */
export function formatClock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm.toString().padStart(2, '0')} ${ampm}`;
}

/** "08:15" (input type=time) -> 495 */
export function parseTimeInput(v: string): number {
  const [h, m] = v.split(':').map((x) => parseInt(x, 10));
  return h * 60 + m;
}

/** 495 -> "08:15" */
export function toTimeInput(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60).toString().padStart(2, '0')}:${(m % 60).toString().padStart(2, '0')}`;
}

/**
 * The moment someone punched in, from a clock time picked on the phone.
 * A time later than now means yesterday (e.g. picking 10:00 PM at 1:00 AM).
 */
export function punchInDate(minutes: number, now: Date): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0);
  if (d.getTime() > now.getTime()) d.setDate(d.getDate() - 1);
  return d;
}

/** Punch-in moment from a date (YYYY-MM-DD) and minutes since midnight, in local time. */
export function localDateTime(ymd: string, minutes: number): Date {
  const [y, m, d] = ymd.split('-').map((x) => parseInt(x, 10));
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0);
}
