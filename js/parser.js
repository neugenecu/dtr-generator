/*
 * Reads the "In-house Review Schedule" workbook and turns it into a flat list
 * of sessions (date + time range + session code) plus the Subject/Reviewer
 * tables found on each schedule sheet.
 *
 * A sheet counts as a schedule sheet when it has
 *   - a row of real Excel dates (one per column), and
 *   - one or more rows whose label is a time range such as "7:30 - 1:30".
 * Every other sheet (e.g. "Subjects", "UST-UP Group") is skipped.
 */
(function (global) {
  'use strict';

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  function text(cell) {
    if (!cell || cell.v == null) return '';
    if (cell.t === 's' || cell.t === 'str') return String(cell.v).trim();
    if (cell.w != null) return String(cell.w).trim();
    return String(cell.v).trim();
  }

  function isDateCell(cell) {
    if (!cell) return false;
    if (cell.t === 'd') return true;
    return cell.t === 'n' && cell.z != null && XLSX.SSF.is_date(cell.z) && cell.v > 20000 && cell.v < 80000;
  }

  function dateOf(cell) {
    if (cell.t === 'd') {
      var d = cell.v instanceof Date ? cell.v : new Date(cell.v);
      return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
    }
    var p = XLSX.SSF.parse_date_code(cell.v);
    return { y: p.y, m: p.m, d: p.d };
  }

  function ymd(o) { return o.y + '-' + pad(o.m) + '-' + pad(o.d); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function serialDay(o) { return Date.UTC(o.y, o.m - 1, o.d) / 86400000; }
  function weekday(o) { return new Date(Date.UTC(o.y, o.m - 1, o.d)).getUTCDay(); }
  function prettyDate(o) { return MONTHS[o.m - 1].slice(0, 3) + ' ' + o.d + ', ' + o.y; }

  function dayIndex(label) {
    var s = String(label || '').trim().toLowerCase().slice(0, 3);
    if (s === 'thr') s = 'thu';
    var i = DAY_NAMES.indexOf(s);
    return i;
  }

  // "7:30 - 1:30", "7:30AM-1:30PM", "1:30 to 7:30" -> minutes from midnight
  var RANGE_RE = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i;

  function parseRange(label) {
    var m = RANGE_RE.exec(label);
    if (!m) return null;
    var sh = +m[1], sm = +(m[2] || 0), sap = (m[3] || '').toLowerCase().charAt(0);
    var eh = +m[4], em = +(m[5] || 0), eap = (m[6] || '').toLowerCase().charAt(0);
    if (sh > 23 || eh > 23 || sm > 59 || em > 59) return null;
    var start = to24(sh, sm, sap, null);
    var end = to24(eh, em, eap, start);
    if (end <= start) return null;
    return { start: start, end: end };
  }

  function to24(h, m, ap, after) {
    if (ap === 'a') return (h % 12) * 60 + m;
    if (ap === 'p') return (h % 12 + 12) * 60 + m;
    if (h > 12) return h * 60 + m;
    var v = h * 60 + m;
    if (after == null) {
      // Start time without AM/PM: 1:00-6:59 is read as afternoon, 12 as noon.
      if (h >= 1 && h <= 6) v += 12 * 60;
      return v;
    }
    // End time without AM/PM: the first clock reading after the start.
    while (v <= after && v + 12 * 60 <= 24 * 60) v += 12 * 60;
    return v;
  }

  function normCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function reviewerKey(name) {
    return String(name || '').toLowerCase()
      .replace(/\b(dr|prof|mr|ms|mrs|engr|atty)\.?\s+/g, '')
      .replace(/,.*$/, '')
      .replace(/[^a-z0-9ñ ]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function sheetGrid(ws) {
    var rows = {};
    Object.keys(ws).forEach(function (k) {
      if (k.charAt(0) === '!') return;
      var a = XLSX.utils.decode_cell(k);
      (rows[a.r] = rows[a.r] || {})[a.c] = ws[k];
    });
    // Merged cells: let the top-left value represent the whole range.
    (ws['!merges'] || []).forEach(function (mg) {
      var src = rows[mg.s.r] && rows[mg.s.r][mg.s.c];
      if (!src) return;
      for (var r = mg.s.r; r <= mg.e.r; r++) {
        for (var c = mg.s.c; c <= mg.e.c; c++) {
          if (r === mg.s.r && c === mg.s.c) continue;
          rows[r] = rows[r] || {};
          if (!rows[r][c]) rows[r][c] = { t: src.t, v: src.v, w: src.w, z: src.z, merged: true };
        }
      }
    });
    return rows;
  }

  function rowNums(grid) { return Object.keys(grid).map(Number).sort(function (a, b) { return a - b; }); }
  function colNums(row) { return Object.keys(row || {}).map(Number).sort(function (a, b) { return a - b; }); }

  function parseSheet(name, ws) {
    var grid = sheetGrid(ws);
    var rs = rowNums(grid);
    var warnings = [];

    // 1. Date row: the row with the most date cells.
    var dateRow = -1, best = 1;
    rs.forEach(function (r) {
      var n = colNums(grid[r]).filter(function (c) { return isDateCell(grid[r][c]) && !grid[r][c].merged; }).length;
      if (n > best) { best = n; dateRow = r; }
    });
    if (dateRow < 0) return null;

    var dateCols = colNums(grid[dateRow]).filter(function (c) { return isDateCell(grid[dateRow][c]) && !grid[dateRow][c].merged; });

    // Optional day-name row (Mon, Tues, Sat, ...) within 2 rows of the date row.
    var dayRow = -1;
    [dateRow - 1, dateRow + 1, dateRow - 2, dateRow + 2].some(function (r) {
      if (!grid[r]) return false;
      var hits = dateCols.filter(function (c) { return dayIndex(text(grid[r][c])) >= 0; }).length;
      if (hits >= Math.max(2, dateCols.length / 2)) { dayRow = r; return true; }
      return false;
    });

    // 2. Dates (with year auto-correction).
    var dates = {};
    var prev = null;
    dateCols.forEach(function (c) {
      var d = dateOf(grid[dateRow][c]);
      var label = dayRow >= 0 ? text(grid[dayRow][c]) : '';
      var wantDay = dayIndex(label);
      var fixed = null;
      if (prev && serialDay(d) < serialDay(prev)) {
        var next = { y: d.y + 1, m: d.m, d: d.d };
        var gap = serialDay(next) - serialDay(prev);
        if (gap >= 0 && gap < 240 && (wantDay < 0 || weekday(next) === wantDay)) fixed = next;
      }
      if (fixed) {
        warnings.push({
          type: 'date-fixed', sheet: name,
          message: 'Date ' + prettyDate(d) + ' (column ' + XLSX.utils.encode_col(c) + ') is out of sequence; treated as ' +
            prettyDate(fixed) + (wantDay >= 0 ? ' (' + label + ')' : '') + '.'
        });
        d = fixed;
      } else if (wantDay >= 0 && weekday(d) !== wantDay) {
        warnings.push({
          type: 'weekday', sheet: name,
          message: prettyDate(d) + ' (column ' + XLSX.utils.encode_col(c) + ') is a ' +
            ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday(d)] +
            ', but the sheet labels it "' + label + '". Please double-check the Excel file.'
        });
      }
      dates[c] = d;
      prev = d;
    });

    // 3. Time-range rows.
    var firstDateCol = dateCols[0];
    var sessions = [];
    rs.forEach(function (r) {
      if (r === dateRow || r === dayRow) return;
      var row = grid[r];
      var range = null, label = '';
      colNums(row).some(function (c) {
        if (c >= firstDateCol) return true;
        var t = text(row[c]);
        var p = t && parseRange(t);
        if (p) { range = p; label = t; return true; }
        return false;
      });
      if (!range) return;
      dateCols.forEach(function (c) {
        var cell = row[c];
        var code = text(cell);
        if (!code || (cell && cell.t === 'n')) return;
        sessions.push({
          sheet: name, date: ymd(dates[c]), start: range.start, end: range.end,
          slot: label, code: code, cell: XLSX.utils.encode_cell({ r: r, c: c })
        });
      });
    });
    if (!sessions.length) return null;

    // 4. Subject / Reviewer table.
    var subjects = [];
    var hdr = null;
    rs.some(function (r) {
      var row = grid[r];
      var sc = -1, rc = -1;
      colNums(row).forEach(function (c) {
        var t = text(row[c]).toLowerCase();
        if (sc < 0 && /^subjects?$/.test(t)) sc = c;
        if (rc < 0 && /^reviewers?$/.test(t)) rc = c;
      });
      if (sc >= 0 && rc >= 0) { hdr = { r: r, sc: sc, rc: rc }; return true; }
      return false;
    });
    if (hdr) {
      for (var i = rs.indexOf(hdr.r) + 1; i < rs.length; i++) {
        var row = grid[rs[i]];
        var subj = text(row[hdr.sc]);
        var rev = text(row[hdr.rc]);
        if (!subj && !rev) {
          if (rs[i] - hdr.r > 1 && subjects.length) break;
          continue;
        }
        if (/^(prepared|noted|concurred|approved)\b/i.test(subj)) break;
        if (!subj || !rev) continue;
        subjects.push({ subject: subj, reviewer: rev, key: reviewerKey(rev) });
      }
    } else {
      warnings.push({ type: 'no-reviewers', sheet: name, message: 'No "Subject / Reviewers" table found on this sheet.' });
    }

    // 5. Dean (name above the "Dean of ..." title, not "Associate Dean").
    var dean = '';
    rs.some(function (r) {
      return colNums(grid[r]).some(function (c) {
        if (!/^dean\b/i.test(text(grid[r][c]))) return false;
        for (var up = 1; up <= 3; up++) {
          var t = grid[r - up] && text(grid[r - up][c]);
          if (t) { dean = t; return true; }
        }
        return false;
      });
    });

    return { name: name, sessions: sessions, subjects: subjects, dean: dean, warnings: warnings };
  }

  function parseWorkbook(arrayBuffer) {
    var wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false, cellNF: true });
    var sheets = [], warnings = [], skipped = [];
    wb.SheetNames.forEach(function (n) {
      var res = null;
      try { res = parseSheet(n, wb.Sheets[n]); } catch (e) {
        warnings.push({ type: 'error', sheet: n, message: 'Could not read sheet: ' + e.message });
      }
      if (res) { sheets.push(res); warnings = warnings.concat(res.warnings); } else skipped.push(n);
    });
    return {
      sheets: sheets.map(function (s) { return { name: s.name, subjects: s.subjects, dean: s.dean }; }),
      sessions: [].concat.apply([], sheets.map(function (s) { return s.sessions; })),
      warnings: warnings,
      skipped: skipped,
      dean: (sheets.filter(function (s) { return s.dean; })[0] || {}).dean || ''
    };
  }

  /*
   * Matches a session code (MCN1, CHN2, MS1-A, FUNDA, Pedia1, MAD2, ...) to a
   * row of the sheet's Subject table. Returns the row index or -1.
   */
  function subjectKeys(subject) {
    var keys = [normCode(subject)];
    var paren = subject.match(/\(([^)]+)\)/g) || [];
    paren.forEach(function (p) { keys.push(normCode(p)); });
    var bare = subject.replace(/\([^)]*\)/g, ' ');
    var head = bare.split(/\s[-–—]\s|-(?=\s)/)[0];
    keys.push(normCode(head));
    keys.push(normCode(bare));
    bare.split(/\s+/).forEach(function (w) { if (w.length >= 3) keys.push(normCode(w)); });
    return keys.filter(function (k, i, a) { return k && a.indexOf(k) === i; });
  }

  function matchSubject(code, subjects) {
    var c = normCode(code);
    if (!c) return -1;
    var lists = subjects.map(function (s) { return subjectKeys(s.subject); });
    function unique(test) {
      var hits = [];
      lists.forEach(function (keys, i) { if (keys.some(test)) hits.push(i); });
      return hits.length === 1 ? hits[0] : (hits.length > 1 ? -2 : -1);
    }
    var stripped = c.replace(/\d+$/, '');
    var tries = [
      function (k) { return k === c; },
      function (k) { return k.indexOf(c) === 0; },
      function (k) { return stripped.length >= 2 && k === stripped; },
      function (k) { return stripped.length >= 3 && k.indexOf(stripped) === 0; }
    ];
    for (var i = 0; i < tries.length; i++) {
      var r = unique(tries[i]);
      if (r >= 0) return r;
    }
    return -1;
  }

  global.DTRParser = {
    parseWorkbook: parseWorkbook,
    matchSubject: matchSubject,
    reviewerKey: reviewerKey,
    normCode: normCode,
    MONTHS: MONTHS
  };
})(window);
