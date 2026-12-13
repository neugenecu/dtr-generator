# Grade Distribution Form Generator

An offline web app that turns CCN **grade matrix** Excel files into the
**FACULTY GRADE DISTRIBUTION SEMESTRAL REPORT** (.xlsx). It makes one form per faculty,
listing every subject and section that faculty prepared.

Everything runs in the browser on your computer. No internet is needed, and no file is uploaded.

## Opening it

Keep this whole `grade-distribution` folder together, then double-click **`index.html`**.
It opens in Chrome, Edge or Firefox straight from the disk, with no install or server.
(You can also put the folder on any web host.)

## Using it

1. **Grade matrix files**: select every matrix (one file per section) at once, or drag them in.
   The table shows what was read from each file. Untick **Use** to leave a file out; files showing
   a red message cannot be used.
   If the same faculty, course and section is loaded twice, the second copy is left out.
2. **Form settings**:
   * *Institute / Department* defaults to “Nursing/ Department of Undergraduate Studies”.
   * *TNDF counts D+, D and F*. Untick it to count D and F only.
   Both are remembered on this computer.
3. **Grade distribution forms**: one card per faculty, with a preview of the form.
   The semester and date can be changed here. Click **Download .xlsx**, or **Download all forms**.
   (When downloading all, the browser may ask once to allow several downloads.)

To merge two spellings of the same name (e.g. “Neugene Rowan S. Cu” / “Neugene Rowan S Cu”),
nothing is needed, because names that differ only in case, periods, commas or spaces are grouped
together. For any other difference, retype the name in the *Faculty* column.

## Where each value comes from

| Form field | Source in the grade matrix |
|---|---|
| Name of Faculty | `LECTURE` sheet: the name under **Prepared by:** |
| Semester and Academic Year | `LECTURE` sheet, e.g. `1st Sem / SY: 2026 - 2027` → `1st Semester SY 2026 - 2027` |
| Date of Completion | `LECTURE` sheet: the date under the Prepared-by name (latest one among the faculty's files) |
| Course Code | `LECTURE` sheet: first code in brackets: `(NUR1219/NCM118) …` → `NUR1219` |
| Course Title | the title in capitals plus the class section: `CARE OF CLIENTS WITH LIFE THREATENING CONDITIONS - BSN 414` |
| A … F | number of students with that GPE in the `FG` sheet (checked against the `Summary` sheet) |
| TNS, TNAB+, TNAB/TNS*100, TNDF, TNDF/TNS*100 | Excel formulas, as in the template |

* **AW** and blank or error grades are **not counted**. Any student with a grade other than A–F or AW is
  listed in the Notes column.
* Rows are sorted by course code, then section. When a faculty has more than 10 sections, rows are added
  and the Date / Signature lines move down.
* Grades are read from the values Excel last calculated. If a matrix was changed but not saved in Excel,
  open it, let it recalculate, save it, and load it again. The app warns when the FG and Summary sheets disagree.
* The date under “Prepared by” is a `=TODAY()` formula in the matrix, so it holds the date the matrix was
  last saved.

## The template

The uploaded `GRADE-DISTRIBUTION-FORM.xlsx` is built into `js/template-data.js`. The app keeps its layout,
logo, fonts, borders and page setup. It makes these small changes:

* corrects “Insitute” to “Institute”
* widens the Course Title column a little and wraps long titles
* shows percentages with two decimals
* lets the header values shrink to fit their cell
* scales printing to one page wide

To change the template, replace the base64 text in `js/template-data.js` with the new file
(`base64 -w0 NEW.xlsx`). Labels are found by their text (“Name of Faculty”, “COURSE CODE”,
“Date of Completion”, …), so they must stay the same.

## Files

```
index.html            the page
css/styles.css
js/matrix-parser.js   reads one grade matrix
js/form-writer.js     fills the template (edits the .xlsx XML so formatting is kept)
js/app.js             page logic
js/template-data.js   the built-in template
vendor/               SheetJS (reading .xlsx) and JSZip, both open source
```
