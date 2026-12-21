# Timesheet: time tracking and invoices

A phone app (installable web app) for Creative Carpentry: log work hours each day and turn them into PDF invoices that match the existing invoice layout. It works offline, and all data stays on the phone.

## Using it

- **Today**: type the job or site, tap **Start**, tap **Stop** when done. The entry opens so you can add a break or drive hours. Use **+ Add entry manually** for past days. Worked at more than one job? In the entry, tap **Split the hours** and enter each job with its hours (leave one blank and it gets the rest).
- **Entries**: every entry grouped by week, with weekly totals. Invoiced entries show "Invoiced 00148". Tap an entry to edit it.
- **Invoices**: **New invoice** picks up everything not yet invoiced. Untick days you don't want, choose whether to bill drive time, review or edit the lines (you can add materials or a credit as a negative rate), then **Create invoice**. From the invoice: **Share PDF** (Mail, Messages, AirDrop, Files), mark it Sent or Paid, Edit (it keeps its number), Duplicate or Delete.
- **Past invoices**: 00142–00147 are added automatically the first time the app opens after this update. They start as Sent; tap Paid on any that are paid.
- **Expenses**: tap **Snap a receipt** to photograph a receipt, then enter the store, category and total. GST paid is worked out automatically (5% included), or enter it yourself or choose No GST. Photos are shrunk to save space and included in backups.
- **GST report** (Invoices › Quarterly GST report): GST charged, GST paid on expenses, and net GST for a quarter. Share it as a PDF or spreadsheet, and send that quarter's receipt photos.
- **Settings**: business details, **GST number** (blank until you enter it), logo, signature, payment info, rate, tax, next invoice number (starts at 00148), clients, and **Backup**.

**Back up regularly.** There is no cloud copy. Settings › Export backup saves a JSON file you can keep in Files, iCloud Drive or email. Restore it on a new phone with Settings › Restore. The app reminds you every two weeks.

## Install on iPhone

1. Open the app's web address in **Safari**.
2. Tap the Share button, then **Add to Home Screen**.
3. Open it from the home screen icon. It runs full screen and works without signal.

Always use the home-screen icon: Safari and the home-screen app keep separate data.

## Rules it follows

- Hours = (end − start − break) ÷ 60, rounded half up to 2 decimals (8:00–2:23 PM = 6.38). The rounded number is what's billed.
- If you type a total that doesn't match the times, it asks which one is right.
- One invoice line per day; several entries on the same day are combined. When a day has more than one job, each job shows on its own line with its hours ("Eagle Ridge Unit 50 – 4.5 hrs").
- GST = subtotal × 5%, rounded half up to the cent. All money is calculated in whole cents.
- Invoice numbers are 5 digits (00148), with an optional prefix such as INV.

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests, including the six real invoices 00142–00147
npm run build    # production build in dist/
```

`RENDER_SAMPLES=1 npm test` writes sample PDFs to `out/` for comparing with `reference/`.

Code map: `src/lib/` holds the pure logic (`hours.ts`, `money.ts`, `invoice.ts`, `pdf.ts`), with storage in `db.ts` (IndexedDB via Dexie). Screens are in `src/screens/`.

Hosting: any static host works. `.github/workflows/deploy.yml` publishes to GitHub Pages on every push to `main` (turn on Settings › Pages › Source: GitHub Actions).
