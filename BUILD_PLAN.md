# Build Plan: Time Tracker + Invoice App (phone)

Owner: Jesse Bosnjak, Creative Carpentry (Squamish, BC, Canada)
Goal: one phone app that (1) tracks my work time per day with a job/site note and (2) turns those entries into a polished PDF invoice that looks exactly like the reference invoices in `reference/`.

Read this whole file first, then open `reference/make_invoice.py` (working Python version of the invoice renderer) and the two sample PDFs. The sample PDFs are the visual source of truth. Port the renderer to the app's stack; do not redesign it.

---

## 1. What I do today (the workflow to replace)

1. I log hours in a time-tracking app. Each day has a start time, end time, a note (job or site), and a decimal duration (e.g. 6:15 AM to 1:00 PM = 6.75).
2. At the end of a week I send screenshots of those days to Claude, plus any notes.
3. Claude builds one PDF invoice per week for my client, one line per day, with that day's note, hours at my hourly rate, GST, and total.
4. I email or hand over the PDF. Payment is by cash, cheque, or e-transfer.

The app should do steps 1 to 3 inside one app, with no screenshots.

---

## 2. Recommended stack

Build a **PWA** (installable web app, works offline, lives on the phone home screen). It avoids app stores and works on iPhone and Android.

- React + TypeScript + Vite, Tailwind for styling
- Data: IndexedDB (via Dexie). No backend and no login for v1. Everything stays on the phone.
- PDF: generate client-side with `pdf-lib` or `jsPDF` (pick whichever reproduces the reference layout most cleanly). Output a US Letter PDF (612 x 792 pt).
- Money math: use integer cents, or a decimal library. Never floating point (see rounding rules below).
- Backup/restore: export and import all data as one JSON file (v1 safety net, since there is no cloud).
- Share: use the Web Share API to send the PDF (email, text, AirDrop) and fall back to download.

If a native app is preferred later, the data model and PDF rules below carry over unchanged (e.g. Expo/React Native).

---

## 3. Data model (TypeScript)

```ts
type Settings = {
  business: {
    name: string;            // "Creative Carpentry"
    owner: string;           // "Jesse Bosnjak"
    phone: string;           // "+14167326934"
    email: string;           // "creativecarpentryontario@gmail.com"
    gstNumber: string;       // entered by me in Settings, printed in invoice header
    logoPngDataUrl: string;  // reference/logo.png
    signaturePngDataUrl?: string; // reference/sig.png (optional)
  };
  payment: {
    instructions: string;    // "Cash is accepted"
    chequePayableTo: string; // "Jesse Bosnjak"
    etransferEmail: string;  // "creativecarpentryontario@gmail.com"
  };
  defaults: {
    hourlyRateCents: number; // 4500
    taxName: string;         // "GST"
    taxRate: number;         // 0.05
    dueText: string;         // "On Receipt"
    nextInvoiceNumber: number; // 148 (shown zero-padded to 5 digits: "00148")
  };
};

type Client = {
  id: string;
  name: string;              // "St-Yves Tiling"
  addressLines: string[];    // ["P.O. Box 2373, Squamish, BC V8B 0B6"]
  email: string;             // "Styvesa@gmail.com"
  hourlyRateCents?: number;  // overrides default
};

type TimeEntry = {
  id: string;
  clientId: string;
  date: string;              // "2026-12-15" (local date)
  startMinutes: number;      // minutes since midnight, e.g. 495 = 8:15 AM
  endMinutes: number;
  breakMinutes: number;      // default 0
  note: string;              // job/site, e.g. "Eagle Ridge Unit 50"
  durationOverrideHours?: number; // only if I manually correct a total
  invoiceId?: string;        // set once billed
};

type Invoice = {
  id: string;
  number: string;            // "00147"
  clientId: string;
  date: string;              // issue date
  dueText: string;
  lines: InvoiceLine[];      // snapshot, editable
  taxName: string; taxRate: number;
  status: 'draft' | 'sent' | 'paid';
  pdfBlob?: Blob;
};

type InvoiceLine = {
  title: string;             // "Tue, Dec 15, 2026"
  noteLines: string[];       // one or more note lines under the title
  rateCents: number;
  qty: number;               // hours, 2 decimals
  unit: 'Hrs';
};
```

---

## 4. Screens

1. **Today / Timer**: big Start and Stop buttons. Start records the current time and asks for a client and a note (autocomplete from past notes). Stop saves the entry. Also allow adding or editing a past entry manually (date, start, end, break, note).
2. **Entries list**: grouped by week, newest first, like my current tracker: date block on the left, start to end time and the note in the middle, decimal hours on the right. Entries already invoiced show a small "Invoiced 00147" tag. Weekly totals.
3. **New Invoice**: pick client, pick date range (default: the last un-invoiced entries), see a preview of the invoice, edit any line, then Generate PDF. Optionally also add a manual extra line (flat or per-unit, can be negative).
4. **Invoices list**: number, client, date, total, status (draft/sent/paid). Tap to view PDF, share, duplicate, mark sent or paid. Regenerating an edited invoice keeps its number.
5. **Settings**: business details, GST number, logo, signature, payment info, default rate, tax, next invoice number, clients, backup/restore.

Mobile first. Large tap targets. Works fully offline.

---

## 5. Business rules (these all came from real invoices; keep them exact)

**Hours**
- Duration minutes = end minus start minus break.
- Hours shown and billed = minutes / 60 rounded to 2 decimals, half up. Examples: 6 h 23 min = 6.38, 7 h 50 min = 7.83, 8:15 AM to 4:30 PM = 8.25.
- The billed hours are the rounded displayed number. Line amount = rate x displayed hours (7.83 h x $45 = $352.35).
- Validation: if I type or import a duration that does not match end minus start, warn me and ask which to use (this happened once: 6:15 AM to 12:29 PM was logged as 7.75; the correct entry turned out to be 6:15 AM to 1:00 PM = 6.75).
- Drive time: billed only if I include it in the entry. Sometimes my notes say "1 hr drive" and it is part of the billed hours; other weeks I say not to bill drive time. Make this a per-entry choice: an optional "drive hours" field that is shown in the note ("1 hr drive") and either included in or excluded from the billed hours (a toggle per invoice, default include). Ask me when generating if any entry has drive hours.

**Money**
- Rate default $45.00 per hour.
- Subtotal = sum of line amounts (cents).
- GST = subtotal x 5%, rounded to the cent, **half up** (e.g. $1,732.50 x 5% = $86.625 becomes $86.63). Total = subtotal + GST. Currency is CAD.
- Negative lines are allowed (e.g. a materials credit of -$350.00).

**Invoice lines**
- One line per day (not one line for the whole week).
- Line title: `Tue, Dec 15, 2026`. Under it, the day's note (one or more lines). Notes are title-cased when I type them lowercase ("eagle ridge unit 50" becomes "Eagle Ridge Unit 50") but let me override.
- Qty column: hours plus unit, `6 Hrs`, `5.75 Hrs`, `8.25 Hrs`; use `1 Hr` for exactly one hour. Whole numbers show without decimals.
- Several entries on the same date for the same client combine into one line (notes stacked).

**Numbering and dates**
- Invoice numbers are zero-padded to 5 digits and increment: 00142, 00143, ... 00147, next is 00148. (Older style was INV0041; the "INV" prefix is optional in Settings.)
- Issue date format on the invoice: `MM/DD/YYYY` (e.g. 12/19/2026). Default to today.
- Due text: `On Receipt`.

**Client (current)**
- St-Yves Tiling, P.O. Box 2373, Squamish, BC V8B 0B6, Styvesa@gmail.com. All current invoices go to this client, but support multiple clients.

---

## 6. Invoice PDF layout (match `reference/sample_INV_00147.pdf`)

US Letter portrait. Design grid is 1179 x 1650 units mapped to the page (scale 792/1650, centered horizontally). `reference/make_invoice.py` has every coordinate; port it directly. Summary:

- **Top bar**: full-width red strip (#B8362F).
- **Header block** (very light pink background #FEF8F7): logo at left in a white square; to its right the business name (bold, larger), then owner, phone, email, and `GST #: <number>`.
- **Header right column** (right-aligned labels in small bold caps, values below): INVOICE (number), DATE, DUE, BALANCE DUE (`CAD $1,175.58`).
- **Bill To**: small bold label, client name (bold, larger), then address line(s) and email in normal text. The table is pushed down to make room for these lines.
- **Line table**: red header bar (white bold caps: DESCRIPTION, RATE, QTY, AMOUNT). Rows alternate white and pale pink (#F5E8E6). Each row: bold title, note lines beneath, right-aligned rate, qty, and amount. Row height grows with the number of note lines.
- **Footer** (below a thin pink rule; moves down if the table is long): left column "Payment Info" with PAYMENT INSTRUCTIONS, BY CHEQUE, BY E-TRANSFER blocks. Right column: SUBTOTAL, tax line labelled `GST (5%)`, TOTAL, then a highlighted BALANCE DUE row with the amount in larger bold `CAD $x,xxx.xx`.
- **Signature** (optional toggle): signature image above DATE SIGNED and a date. Off by default for the St-Yves invoices.
- Text color #404040, font Helvetica (or an equivalent clean sans).
- If the table is too long for one page, continue onto a second page with the header repeated and the totals only on the last page. The reference script does not handle this yet; add it.

Colors: red #B8362F, pink rows #F5E8E6, header tint #FEF8F7, rule #EBC4C0, balance row #FBEFEE.

---

## 7. Milestones (build in this order; commit after each)

**M0 Scaffold**: Vite + React + TS + Tailwind, PWA manifest and service worker, Dexie set up, basic navigation shell. Add Vitest.

**M1 Settings and data**: Settings screen, client CRUD, seed with the defaults above. Export/import JSON backup.

**M2 Time tracker**: timer, manual entry, entries list, weekly totals, rounding and validation rules. Unit tests for the hour math (6:15 to 13:00 = 6.75, 8:00 to 14:23 = 6.38, 8:30 to 16:20 = 7.83).

**M3 Invoice engine (pure functions + tests)**: build invoice lines from entries; subtotal, GST, total with half-up rounding; numbering. Write tests from the real invoices in section 9 and make them pass before touching the UI.

**M4 PDF renderer**: port the layout. Visual check against the sample PDFs (render both to PNG and compare). Handle multi-page.

**M5 Invoice UI**: New Invoice flow, preview, edit lines, generate, invoice list, share/download, mark sent/paid, duplicate.

**M6 PWA polish**: installable, offline, icons, safe-area padding for iPhone, back-up reminders.

**Later ideas**: import a timesheet screenshot or photo and extract entries with the Claude API (vision); cloud sync; client history and unpaid totals; expenses and receipts; quarterly GST summary for my accountant; reminders to invoice every Friday.

---

## 8. Constraints and notes for Claude Code

- Keep it simple: single-user, offline-first, no accounts.
- All money in cents. Round half up with explicit helper functions, not `toFixed`.
- Keep the invoice renderer deterministic so the same input always yields the same PDF.
- Do not hard-code my business details in the renderer; read them from Settings (defaults seeded from section 3).
- The GST number is entered by me in Settings; leave it blank in the seed data.
- Ask me before adding any dependency that needs a server.

---

## 9. Test cases from real invoices (must match exactly)

| Invoice | Lines (date, hours) | Subtotal | GST 5% | Total |
|---|---|---|---|---|
| 00142 | Nov 9 7.75, Nov 10 8.00, Nov 11 7.50, Nov 12 7.75, Nov 13 7.75 (38.75 h) | $1,743.75 | $87.19 | $1,830.94 |
| 00143 | Nov 16 7.50, Nov 17 8.75, Nov 18 6.75, Nov 19 7.50, Nov 20 9.00 (39.5 h) | $1,777.50 | $88.88 | $1,866.38 |
| 00144 | Nov 23 9.00, Nov 24 7.00, Nov 25 5.50, Nov 26 7.83, Nov 27 9.50 (38.83 h) | $1,747.35 | $87.37 | $1,834.72 |
| 00145 | Nov 30 8.50, Dec 1 8.50, Dec 2 7.25, Dec 3 8.50, Dec 4 6.25, Dec 5 1.00 (40 h) | $1,800.00 | $90.00 | $1,890.00 |
| 00146 | Dec 7 7.75, Dec 8 7.50, Dec 9 7.00, Dec 10 7.00, Dec 11 7.00, Dec 14 8.25 (44.5 h) | $2,002.50 | $100.13 | $2,102.63 |
| 00147 | Dec 15 6.00, Dec 16 5.75, Dec 17 6.38, Dec 18 6.75 (24.88 h) | $1,119.60 | $55.98 | $1,175.58 |

All at $45.00 per hour. The 00147 per-line amounts are $270.00, $258.75, $287.10, $303.75.

Reference files in `reference/`:
- `make_invoice.py`: working Python/reportlab renderer (needs `logo.png` and `sig.png` beside it)
- `sample_invoice_00147.json`: the input format that script takes
- `sample_INV_00147.pdf` and `sample_INV_00146_6_lines.pdf`: target output to match
- `logo.png`, `sig.png`: logo and signature images (the logo is low resolution; I will supply a better one)
