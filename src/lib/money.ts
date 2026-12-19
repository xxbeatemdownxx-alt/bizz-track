// All money is integer cents. All rounding is explicit half-up (away from zero for negatives).

/** Divide integer a by positive integer b, rounding half away from zero. */
export function divRoundHalfUp(a: number, b: number): number {
  if (!Number.isInteger(a) || !Number.isInteger(b) || b <= 0) {
    throw new Error(`divRoundHalfUp needs integers and b > 0 (got ${a}, ${b})`);
  }
  const sign = a < 0 ? -1 : 1;
  const abs = Math.abs(a);
  return sign * Math.floor((abs * 2 + b) / (2 * b));
}

/** Hours (2 decimals) to integer hundredths, without float error: 6.38 -> 638. */
export function toHundredths(hours: number): number {
  return Math.round(hours * 100);
}

/** rateCents x qty(2 decimals), rounded half up to the cent. 4500 x 6.38 = 28710. */
export function lineAmountCents(rateCents: number, qty: number): number {
  return divRoundHalfUp(rateCents * toHundredths(qty), 100);
}

/** Tax rate like 0.05 -> basis points 500. */
export function toBasisPoints(rate: number): number {
  return Math.round(rate * 10000);
}

export function taxCents(subtotalCents: number, taxRate: number): number {
  return divRoundHalfUp(subtotalCents * toBasisPoints(taxRate), 10000);
}

/** 111960 -> "$1,119.60"; -35000 -> "-$350.00" */
export function formatMoney(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const c = abs % 100;
  const s = '$' + dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + c.toString().padStart(2, '0');
  return cents < 0 ? '-' + s : s;
}

/** "45", "45.5", "$1,200.00" -> cents. Returns NaN when not a number. */
export function parseMoney(input: string): number {
  const cleaned = input.replace(/[$,\s]/g, '');
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === '' || cleaned === '-' || cleaned === '.') return NaN;
  const neg = cleaned.startsWith('-');
  const [whole, frac = ''] = cleaned.replace('-', '').split('.');
  const cents = parseInt(whole || '0', 10) * 100 + parseInt((frac + '00').slice(0, 2), 10);
  return neg ? -cents : cents;
}

/** Tax rate label: 0.05 -> "5", 0.0725 -> "7.25" */
export function formatRatePercent(rate: number): string {
  const bp = toBasisPoints(rate);
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${frac.toString().padStart(2, '0').replace(/0$/, '')}`;
}
