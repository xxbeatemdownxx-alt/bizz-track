import { invoiceDate } from './dates';
import { renderInvoicePdf } from './pdf';
import type { Invoice, Settings } from './types';

export function dataUrlToBytes(dataUrl: string | undefined): Uint8Array | undefined {
  if (!dataUrl) return undefined;
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return undefined;
  const bin = atob(dataUrl.slice(comma + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function invoicePdfBytes(inv: Invoice, s: Settings): Promise<Uint8Array> {
  return renderInvoicePdf({
    business: s.business,
    payment: s.payment,
    number: inv.number,
    date: invoiceDate(inv.date),
    due: inv.dueText,
    billTo: inv.billTo.name,
    billToLines: inv.billTo.lines,
    taxName: inv.taxName,
    taxRate: inv.taxRate,
    lines: inv.lines,
    signedDate: inv.showSignature ? invoiceDate(inv.signedDate || inv.date) : undefined,
    logo: dataUrlToBytes(s.business.logoPngDataUrl),
    signature: dataUrlToBytes(s.business.signaturePngDataUrl),
  });
}

export function invoiceFileName(inv: Invoice): string {
  return `INV_${inv.number.replace(/[^\w-]/g, '')}.pdf`;
}

/** Share through the phone's share sheet (Mail, Messages, AirDrop, Files). Falls back to a download. */
export async function shareFile(bytes: Uint8Array | string, name: string, type: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = new Blob([bytes as BlobPart], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, name);
  return 'downloaded';
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
