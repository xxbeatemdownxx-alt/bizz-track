// Renders sample invoices to out/ so they can be compared with reference/*.pdf.
// Runs with the unit tests; writes files only when RENDER_SAMPLES=1.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderInvoicePdf, type InvoiceDoc } from '../src/lib/pdf';

const ref = JSON.parse(readFileSync('reference/sample_invoice_00147.json', 'utf8'));
const base: InvoiceDoc = {
  business: { name: ref.business.name, owner: ref.business.owner, phone: ref.business.phone, email: ref.business.email, gstNumber: ref.business.gst_number },
  payment: { instructions: ref.payment_instructions, chequePayableTo: ref.cheque_to, etransferEmail: ref.etransfer },
  number: ref.number,
  date: ref.date,
  due: ref.due,
  billTo: ref.bill_to,
  billToLines: ref.bill_to_lines,
  taxName: ref.tax_name,
  taxRate: ref.tax_rate,
  lines: ref.items.map((i: { title: string; desc: string[]; rate: number; qty: number; unit: 'Hrs' }) => ({
    title: i.title, noteLines: i.desc, rateCents: Math.round(i.rate * 100), qty: i.qty, unit: i.unit,
  })),
  logo: new Uint8Array(readFileSync('public/logo.png')),
  signature: new Uint8Array(readFileSync('public/sig.png')),
};

describe('pdf renderer', () => {
  it('renders 00147 deterministically', async () => {
    const a = await renderInvoicePdf(base);
    const b = await renderInvoicePdf(base);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    if (process.env.RENDER_SAMPLES) {
      mkdirSync('out', { recursive: true });
      writeFileSync('out/00147.pdf', a);
      const many = { ...base, number: '00999', signedDate: '12/19/2026', lines: Array.from({ length: 22 }, (_, k) => ({ ...base.lines[k % 4], noteLines: k % 5 === 0 ? ['Eagle Ridge Unit 50', '1 hr drive'] : base.lines[k % 4].noteLines })) };
      writeFileSync('out/multipage.pdf', await renderInvoicePdf(many));
      writeFileSync('out/credit.pdf', await renderInvoicePdf({ ...base, lines: [...base.lines, { title: 'Materials credit', noteLines: [], rateCents: -35000, qty: 1, unit: '' }] }));
      writeFileSync('out/split.pdf', await renderInvoicePdf({ ...base, lines: [{ title: 'Mon, Dec 21, 2026', noteLines: ['Eagle Ridge Unit 50 – 4.5 hrs', '1828 Willow Cres – 4 hrs', '1 hr drive'], rateCents: 4500, qty: 9.5, unit: 'Hrs' }, ...base.lines.slice(1)] }));
    }
  });
});
