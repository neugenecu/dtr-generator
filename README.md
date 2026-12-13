# DTR Generator

An offline mobile web app (PWA) that turns the **In-house Review Schedule** Excel file
into FEU **TIME RECORD (DTR)** PDFs, one per reviewer per month.

Everything runs on the phone: the Excel file is read and the PDF is drawn in the browser.
Nothing is uploaded anywhere.

> **Also in this repository:** [`grade-distribution/`](grade-distribution/README.md), an installable offline
> Grade Distribution Form Generator (grade matrices → one .xlsx form per faculty), at
> <https://neugenecu.github.io/dtr-generator/grade-distribution/>. It has its own service worker and cache;
> the DTR service worker leaves that folder alone.

## Using it

1. **Schedule file** – pick the `In-house Review Schedule` `.xlsx`.
   The app reads every sheet that has a row of dates and rows labelled with a time range
   (e.g. `7:30 - 1:30`, `1:30 - 7:30`), plus that sheet's *Subject / Reviewers* table.
   Other sheets (e.g. *Subjects*, *UST-UP Group*) are skipped.
2. **Generate DTR** – choose a reviewer and a month, check the preview, then
   **Download PDF** (or **Share / Save…** on phones).
   *Generate all DTRs at once* downloads a ZIP with every reviewer × month.
3. **Session codes → Reviewers** – codes such as `MCN1`, `CHN2`, `Pedia1`, `MAD2` are matched
   automatically to the subject table. Fix any wrong match here; the fix is saved on the device.
4. **Names printed on the DTR** – set each reviewer's full name (e.g. *Neugene Rowan S. Cu*).
5. **Form settings** – “Institute of …” (default *Health Sciences and Nursing*), the Dean's name
   (defaults to the Excel “Approved by” name), and whether the faculty name is printed above “Signature”.

### How the DTR is filled

| Form field | Source |
|---|---|
| Institute of | Settings (default “Health Sciences and Nursing”) |
| Month / 20__ | Selected month |
| Name | Reviewer's full name (step 4) |
| FROM / TO pairs | One pair per session that day, in time order (AM 7:30 AM–1:30 PM, PM 1:30 PM–7:30 PM). Max 4 pairs. |
| No. of Hours | Sum of that day's sessions (6 per session; 12 for a full day) |
| Total Number of Hours | Sum for the month |
| Above “Signature” | Reviewer's name |
| Above “Dean” | Dean's name |

### Checks done when loading a file

* **Out-of-sequence dates** – a date earlier than the one before it is moved to the next year
  if the weekday row agrees (e.g. *Apr 14, 2026* on the 2nd-sem sheet → *Apr 14, 2027*). A note lists every correction.
* **Weekday mismatches** between the date row and the day-name row.
* **Unmatched codes**, overlapping sessions, and days with more than 4 sessions.

Time labels without AM/PM are read as follows: a start hour of 1–6 is afternoon, and the end is
the first matching clock time after the start (`7:30 - 1:30` → 7:30 AM–1:30 PM, `1:30 - 7:30` → 1:30 PM–7:30 PM).

## Installing on a phone

The app must be served over **HTTPS** once, then it works with no connection.

1. Host this folder on any static HTTPS host (GitHub Pages, Netlify, Cloudflare Pages…).
   GitHub Pages: *Settings → Pages → Deploy from branch → `main` / root*.
   (Pages on a **private** repository needs a paid GitHub plan; otherwise make the repo public
   or use another static host. The app contains no schedule data — that stays on the phone.)
2. Open the URL on the phone:
   * **Android (Chrome):** menu ⋮ → *Install app* / *Add to Home screen*.
   * **iPhone (Safari):** Share → *Add to Home Screen*.
3. Open it once while online; after that it runs fully offline.

Data saved on the device (in the browser's local storage): the last loaded schedule, full names,
code corrections and settings. *Form settings → Erase all saved data* clears it.

## Development

Plain HTML/CSS/JS, no build step. Run locally with any static server:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

When you change files, bump `CACHE` in `sw.js` (and `APP_VERSION` in `js/app.js`) so installed
copies pick up the update the next time they are opened online.

| File | Purpose |
|---|---|
| `js/parser.js` | Reads the workbook: date row, time-slot rows, subject/reviewer table, Dean, date fixes, code matching |
| `js/dtr-pdf.js` | Draws the DTR form (A4, coordinates measured from the Word template) |
| `js/app.js` | UI, saved settings, PDF / ZIP download |
| `js/logo.js` | University logo from the DTR template |
| `sw.js`, `manifest.webmanifest` | Offline cache and install metadata |
| `vendor/` | SheetJS (xlsx 0.18.5), jsPDF 2.5.2, JSZip 3.10 — bundled so no CDN is needed |
