import { divRoundHalfUp, toBasisPoints } from './money';
import type { Expense } from './types';

export const EXPENSE_CATEGORIES = [
  'Materials',
  'Tools & equipment',
  'Fuel',
  'Vehicle repairs',
  'Safety gear & clothing',
  'Phone & internet',
  'Meals',
  'Office & software',
  'Other',
];

/** GST included in a total: total × rate ÷ (1 + rate), rounded half up. $105.00 at 5% -> $5.00 */
export function gstIncluded(totalCents: number, taxRate: number): number {
  const bp = toBasisPoints(taxRate);
  return divRoundHalfUp(totalCents * bp, 10000 + bp);
}

export type ExpenseSums = { count: number; totalCents: number; gstCents: number; beforeGstCents: number };

export function sumExpenses(list: Pick<Expense, 'totalCents' | 'gstCents'>[]): ExpenseSums {
  const s = { count: 0, totalCents: 0, gstCents: 0, beforeGstCents: 0 };
  for (const e of list) {
    s.count++;
    s.totalCents += e.totalCents;
    s.gstCents += e.gstCents;
  }
  s.beforeGstCents = s.totalCents - s.gstCents;
  return s;
}

/** "receipt_2026-12-15_Home-Depot.jpg" */
export function receiptFileName(e: Pick<Expense, 'date' | 'vendor'>, n?: number): string {
  const v = e.vendor.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'expense';
  return `receipt_${e.date}_${v}${n ? `_${n}` : ''}.jpg`;
}

/** Shrinks a photo to at most `max` px on its longest side and re-encodes it as JPEG. Browser only. */
export async function compressImage(file: Blob, max = 1600, quality = 0.72): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not a photo this phone can read.'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
