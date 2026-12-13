/*
 * Reads one CCN grade matrix workbook (one section of one subject) and returns
 * what the grade distribution form needs: course code / title, class section,
 * faculty ("Prepared by"), semester, date, and the number of students per grade.
 *
 * Grades are taken from the values Excel last calculated (FG sheet, GPE column),
 * so each subject's own weights are respected. The Summary sheet is used as a
 * cross-check, and as a fallback when the FG sheet cannot be read.
 */
(function (global) {
  'use strict';

  var GRADES = ['A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F'];

  function norm(s) {
    return String(s == null ? '' : s).replace(/[\s ]+/g, ' ').trim();
  }

  function cellAt(ws, r, c) {
    return ws[XLSX.utils.encode_cell({ r: r, c: c })];
  }

  function textAt(ws, r, c) {
    var x = cellAt(ws, r, c);
    if (!x || x.t === 'e' || x.v == null) return '';
    return norm(x.v);
  }

  function sheetRange(ws) {
    if (!ws || !ws['!ref']) return null;
    return XLSX.utils.decode_range(ws['!ref']);
  }

  function findSheet(wb, names) {
    var lower = wb.SheetNames.map(function (n) { return n.toLowerCase().trim(); });
    for (var i = 0; i < names.length; i++) {
      var k = lower.indexOf(names[i].toLowerCase());
      if (k >= 0) return wb.Sheets[wb.SheetNames[k]];
    }
    return null;
  }

  // First cell (row-major) whose text satisfies pred, limited to maxRow rows.
  function findCell(ws, pred, maxRow) {
    var rg = sheetRange(ws);
    if (!rg) return null;
    var last = Math.min(rg.e.r, maxRow == null ? rg.e.r : maxRow);
    for (var r = rg.s.r; r <= last; r++) {
      for (var c = rg.s.c; c <= rg.e.c; c++) {
        var t = textAt(ws, r, c);
        if (t && pred(t, r, c)) return { r: r, c: c, text: t };
      }
    }
    return null;
  }

  function todaySerial() {
    var d = new Date();
    return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);
  }

  function serialFromCell(x) {
    if (!x) return null;
    if (x.t === 'n' && x.v > 20000 && x.v < 80000) return Math.floor(x.v);
    if (x.t === 'd' && x.v instanceof Date) {
      return Math.round((Date.UTC(x.v.getFullYear(), x.v.getMonth(), x.v.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);
    }
    if (x.t === 's') {
      var p = Date.parse(x.v);
      if (!isNaN(p)) {
        var d = new Date(p);
        return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);
      }
    }
    return null;
  }

  // "(NUR1219/NCM118) Care of Clients ..." -> codes, first code, upper-case title
  function parseCourse(raw) {
    var s = norm(raw);
    var m = s.match(/^\(\s*([^)]+?)\s*\)\s*[-–:]?\s*(.+)$/);
    if (m) {
      var codes = norm(m[1]);
      return { codes: codes, code: norm(codes.split(/[\/,;|]/)[0]), title: norm(m[2]).toUpperCase() };
    }
    m = s.match(/^([A-Za-z]{2,6}\s?\d{3,5}[A-Za-z]?)\s*[-–:]?\s*(.+)$/);
    if (m) return { codes: norm(m[1]), code: norm(m[1]), title: norm(m[2]).toUpperCase() };
    return { codes: '', code: '', title: s.toUpperCase() };
  }

  // "1st Sem / SY: 2026 - 2027" -> "1st Semester SY 2026 - 2027"
  function formatTerm(raw) {
    var s = norm(raw);
    if (!s) return '';
    var parts = [];
    var m = s.match(/(\d)\s*(st|nd|rd|th)?\s*sem/i);
    if (m) {
      var n = m[1];
      var suf = m[2] ? m[2].toLowerCase() : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n] || 'th');
      parts.push(n + suf + ' Semester');
    } else if (/summer/i.test(s)) {
      parts.push('Summer');
    } else if (/mid\s*-?\s*year/i.test(s)) {
      parts.push('Midyear Term');
    }
    var y = s.match(/(\d{4})\s*[-–]\s*(\d{4})/);
    if (y) parts.push('SY ' + y[1] + ' - ' + y[2]);
    return parts.length ? parts.join(' ') : s;
  }

  // Name and date written under a "Prepared by" label.
  function preparedBy(ws) {
    if (!ws) return null;
    var lab = findCell(ws, function (t) { return /^prepared\s*by\b/i.test(t); });
    if (!lab) return null;
    for (var r = lab.r + 1; r <= lab.r + 4; r++) {
      var t = textAt(ws, r, lab.c);
      if (t && /[A-Za-z]/.test(t) && !/^grade encoder$/i.test(t)) {
        var date = null;
        for (var k = r + 1; k <= r + 2 && date == null; k++) date = serialFromCell(cellAt(ws, k, lab.c));
        return { name: t, dateSerial: date };
      }
    }
    return null;
  }

  function countFromFG(ws) {
    var hdr = findCell(ws, function (t) { return /^GPE$/i.test(t); }, 20);
    if (!hdr) return null;
    var rg = sheetRange(ws);
    var counts = {}; GRADES.forEach(function (g) { counts[g] = 0; });
    var res = { counts: counts, aw: 0, other: [], students: 0 };
    for (var r = hdr.r + 1; r <= rg.e.r; r++) {
      var no = cellAt(ws, r, rg.s.c);
      if (!no || no.t !== 'n') continue; // student rows start with their number
      var name = '';
      for (var c = rg.s.c + 1; c < hdr.c && !name; c++) {
        var x = cellAt(ws, r, c);
        if (x && x.t === 's' && /[A-Za-z]/.test(x.v)) name = norm(x.v);
      }
      if (!name) continue; // empty slot in the matrix
      res.students++;
      var g = cellAt(ws, r, hdr.c);
      var gv = g && g.t !== 'e' ? norm(g.v).toUpperCase() : '';
      if (GRADES.indexOf(gv) >= 0) counts[gv]++;
      else if (gv === 'AW') res.aw++;
      else res.other.push({ row: r + 1, name: name, value: g ? (g.t === 'e' ? (g.w || '#ERROR') : (gv || 'blank')) : 'blank' });
    }
    return res;
  }

  function countFromSummary(ws) {
    var hdr = findCell(ws, function (t) { return /^GPE$/i.test(t); });
    if (!hdr) return null;
    var nCol = -1;
    var rg = sheetRange(ws);
    for (var c = hdr.c + 1; c <= rg.e.c; c++) {
      if (/no\.? of students/i.test(textAt(ws, hdr.r, c))) { nCol = c; break; }
    }
    if (nCol < 0) return null;
    var counts = {}; GRADES.forEach(function (g) { counts[g] = 0; });
    var found = 0, aw = 0;
    for (var r = hdr.r + 1; r <= Math.min(rg.e.r, hdr.r + 15); r++) {
      var g = textAt(ws, r, hdr.c).toUpperCase();
      var x = cellAt(ws, r, nCol);
      var n = x && x.t === 'n' ? x.v : null;
      if (GRADES.indexOf(g) >= 0 && n != null) { counts[g] = n; found++; }
      else if (g === 'AW' && n != null) aw = n;
    }
    return found ? { counts: counts, aw: aw } : null;
  }

  function parseMatrix(buf, fileName) {
    var out = {
      fileName: fileName, warnings: [], error: null,
      courseRaw: '', codes: '', code: '', title: '', section: '', termRaw: '', term: '',
      faculty: '', dateSerial: null, counts: null, aw: 0, total: 0
    };
    var wb;
    try {
      wb = XLSX.read(buf, { type: 'array' });
    } catch (e) {
      out.error = 'Could not read this file as an Excel workbook.';
      return out;
    }
    var lec = findSheet(wb, ['LECTURE']) || wb.Sheets[wb.SheetNames[0]];
    var fg = findSheet(wb, ['FG', 'FINAL GRADE', 'FINAL GRADES']);
    var sum = findSheet(wb, ['Summary', 'SUMMARY OF GRADES']);
    if (!findSheet(wb, ['LECTURE']) && !fg && !sum) {
      out.error = 'This does not look like a grade matrix (no LECTURE, FG or Summary sheet).';
      return out;
    }

    // Course: "(CODE/CODE) Title", near the top of LECTURE
    var course = findCell(lec, function (t) { return /^\(\s*[A-Za-z]{2,}[\s-]?\d/.test(t); }, 15);
    if (course) {
      out.courseRaw = course.text;
      var pc = parseCourse(course.text);
      out.codes = pc.codes; out.code = pc.code; out.title = pc.title;
      // Section: text to the left of the course cell, on the same row
      for (var c = course.c - 1; c >= 0 && !out.section; c--) {
        var t = textAt(lec, course.r, c);
        if (t) out.section = t;
      }
    }
    if (!out.section) {
      var sec = findCell(lec, function (t) { return /^[A-Za-z]{2,6}[\s-]*\d{2,4}[A-Za-z]?$/.test(t); }, 15);
      if (sec) out.section = sec.text;
    }
    if (!course) out.warnings.push('Course code / title not found (expected e.g. "(NUR1219/NCM118) Care of …" near the top of the LECTURE sheet).');
    else if (!out.code) out.warnings.push('Course code not recognised in "' + out.courseRaw + '".');
    if (!out.section) out.warnings.push('Class section not found (expected e.g. "BSN 414" near the top of the LECTURE sheet).');

    var term = findCell(lec, function (t) { return /(sem|summer|mid\s*-?\s*year)/i.test(t) && /\d{4}/.test(t); }, 15);
    if (term) { out.termRaw = term.text; out.term = formatTerm(term.text); }
    else out.warnings.push('Semester / school year not found on the LECTURE sheet.');

    var pb = preparedBy(lec) || preparedBy(sum);
    if (pb) { out.faculty = pb.name; out.dateSerial = pb.dateSerial; }
    if (!out.faculty) out.warnings.push('"Prepared by" name not found. Type the faculty name for this file.');
    if (out.dateSerial == null) out.warnings.push('No date found under the "Prepared by" name; today\'s date is used.');

    var fgRes = fg ? countFromFG(fg) : null;
    var sumRes = sum ? countFromSummary(sum) : null;
    if (fgRes && (fgRes.students > 0)) {
      out.counts = fgRes.counts; out.aw = fgRes.aw;
      fgRes.other.forEach(function (o) {
        out.warnings.push('Row ' + o.row + ' (' + o.name + '): grade is "' + o.value + '" — not counted.');
      });
      if (sumRes) {
        var diff = GRADES.filter(function (g) { return sumRes.counts[g] !== fgRes.counts[g]; });
        if (diff.length) {
          out.warnings.push('The Summary sheet shows different counts for ' + diff.join(', ') +
            '. Counts were taken from the FG sheet. Open the file in Excel, save it, and load it again if this looks wrong.');
        }
      }
    } else if (sumRes) {
      out.counts = sumRes.counts; out.aw = sumRes.aw;
      out.warnings.push('Student grades not found on the FG sheet; counts were taken from the Summary sheet.');
    } else {
      out.error = 'No calculated grades found. Open the matrix in Excel, let it calculate, save it, then load it again.';
    }
    if (out.counts) {
      out.total = GRADES.reduce(function (s, g) { return s + out.counts[g]; }, 0);
      if (out.total === 0 && !out.error) out.error = 'No student has a grade from A to F in this file.';
    }
    return out;
  }

  global.GDF = global.GDF || {};
  global.GDF.GRADES = GRADES;
  global.GDF.parseMatrix = parseMatrix;
  global.GDF.formatTerm = formatTerm;
  global.GDF.parseCourse = parseCourse;
  global.GDF.todaySerial = todaySerial;
})(window);
