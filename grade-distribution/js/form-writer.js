/*
 * Fills the FACULTY GRADE DISTRIBUTION SEMESTRAL REPORT template (.xlsx) for one faculty.
 *
 * The template's own XML is edited in place (not rebuilt), so its fonts, borders,
 * merged cells, logo, page setup and column widths are kept. Cells are found by
 * their labels ("Name of Faculty :", "COURSE CODE", "Date of Completion :", …),
 * not by fixed addresses. When a faculty has more sections than the table has
 * rows, rows are added and everything below is moved down.
 */
(function (global) {
  'use strict';

  var NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function unesc(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }

  function colToNum(col) {
    var n = 0;
    for (var i = 0; i < col.length; i++) n = n * 26 + (col.charCodeAt(i) - 64);
    return n;
  }
  function numToCol(n) {
    var s = '';
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function splitRef(ref) {
    var m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref);
    return { col: colToNum(m[1]), row: +m[2] };
  }

  function getAttr(tag, name) {
    var m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag);
    return m ? m[1] : null;
  }
  function setAttr(tag, name, value) {
    var re = new RegExp('(\\s' + name + '=")[^"]*(")');
    if (re.test(tag)) return tag.replace(re, '$1' + value + '$2');
    return tag.replace(/^<(\w+)/, '<$1 ' + name + '="' + value + '"');
  }
  function removeAttr(tag, name) {
    return tag.replace(new RegExp('\\s' + name + '="[^"]*"'), '');
  }

  /* ---------------- shared strings ---------------- */
  function SharedStrings(xml) {
    this.head = xml.slice(0, xml.indexOf('<sst'));
    var open = /<sst\b[^>]*>/.exec(xml);
    this.open = open[0];
    var body = xml.slice(open.index + open[0].length, xml.lastIndexOf('</sst>'));
    this.items = body.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || [];
    this.texts = this.items.map(function (si) {
      var t = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m;
      while ((m = re.exec(si))) t += unesc(m[1]);
      return t;
    });
    this.added = 0;
  }
  SharedStrings.prototype.add = function (text) {
    var i = this.texts.indexOf(text);
    if (i >= 0) return i;
    this.texts.push(text);
    this.items.push('<si><t xml:space="preserve">' + esc(text) + '</t></si>');
    this.added++;
    return this.texts.length - 1;
  };
  SharedStrings.prototype.replace = function (index, text) {
    this.texts[index] = text;
    this.items[index] = '<si><t xml:space="preserve">' + esc(text) + '</t></si>';
  };
  SharedStrings.prototype.toXml = function (refCount) {
    var open = setAttr(setAttr(this.open, 'uniqueCount', this.items.length), 'count', Math.max(refCount, this.items.length));
    return this.head + open + this.items.join('') + '</sst>';
  };

  /* ---------------- styles: derived cell formats ---------------- */
  function Styles(xml) {
    this.xml = xml;
    var m = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
    this.xfs = m[1].match(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g);
    this.cache = {};
  }
  // opts: { numFmtId, align: {horizontal, vertical, wrapText} }
  Styles.prototype.derive = function (base, opts) {
    var key = base + '|' + JSON.stringify(opts);
    if (this.cache[key] != null) return this.cache[key];
    var xf = this.xfs[base] || this.xfs[0];
    var open = /^<xf\b[^>]*?(?=\/?>)/.exec(xf)[0];
    var inner = /\/>$/.test(xf) && !/<\/xf>$/.test(xf) ? '' : xf.replace(/^<xf\b[^>]*>/, '').replace(/<\/xf>$/, '');
    if (opts.numFmtId != null) {
      open = setAttr(open, 'numFmtId', opts.numFmtId);
      open = setAttr(open, 'applyNumberFormat', '1');
    }
    if (opts.align) {
      var al = /<alignment\b[^>]*\/>/.exec(inner);
      var tag = al ? al[0].replace(/\/>$/, '') : '<alignment';
      Object.keys(opts.align).forEach(function (k) { tag = setAttr(tag, k, opts.align[k]); });
      tag += '/>';
      inner = al ? inner.replace(al[0], tag) : tag + inner;
      open = setAttr(open, 'applyAlignment', '1');
    }
    this.xfs.push(open + '>' + inner + '</xf>');
    this.cache[key] = this.xfs.length - 1;
    return this.cache[key];
  };
  Styles.prototype.toXml = function () {
    var xfs = this.xfs;
    return this.xml.replace(/<cellXfs\b[^>]*>[\s\S]*?<\/cellXfs>/, function (all) {
      var open = setAttr(/<cellXfs\b[^>]*>/.exec(all)[0], 'count', xfs.length);
      return open + xfs.join('') + '</cellXfs>';
    });
  };

  /* ---------------- worksheet model ---------------- */
  function parseRows(sheetData) {
    var rows = [];
    var re = /<row\b[^>]*?\/>|<row\b[^>]*>[\s\S]*?<\/row>/g, m;
    while ((m = re.exec(sheetData))) {
      var xml = m[0];
      var open = /^<row\b[^>]*?(?=\/?>)/.exec(xml)[0];
      var cells = [];
      var body = /\/>$/.test(xml) && !/<\/row>$/.test(xml) ? '' : xml.replace(/^<row\b[^>]*>/, '').replace(/<\/row>$/, '');
      var cre = /<c\b[^>]*?\/>|<c\b[^>]*>[\s\S]*?<\/c>/g, cm;
      while ((cm = cre.exec(body))) {
        var cx = cm[0];
        var copen = /^<c\b[^>]*?(?=\/?>)/.exec(cx)[0];
        var ref = getAttr(copen, 'r');
        var v = /<v>([\s\S]*?)<\/v>/.exec(cx);
        cells.push({
          col: splitRef(ref).col,
          s: getAttr(copen, 's'),
          t: getAttr(copen, 't'),
          v: v ? unesc(v[1]) : null,
          xml: cx
        });
      }
      rows.push({ r: +getAttr(open, 'r'), open: open, cells: cells });
    }
    return rows;
  }

  function cellXml(ref, c) {
    var a = '<c r="' + ref + '"' + (c.s != null ? ' s="' + c.s + '"' : '');
    if (c.f != null) {
      if (c.v == null) return a + '><f>' + esc(c.f) + '</f></c>';
      if (typeof c.v === 'string') return a + ' t="str"><f>' + esc(c.f) + '</f><v>' + esc(c.v) + '</v></c>';
      return a + '><f>' + esc(c.f) + '</f><v>' + fmtNum(c.v) + '</v></c>';
    }
    if (c.sst != null) return a + ' t="s"><v>' + c.sst + '</v></c>';
    if (c.v != null) return a + '><v>' + fmtNum(c.v) + '</v></c>';
    return a + '/>';
  }

  function rowXml(row) {
    var cells = row.cells.slice().sort(function (a, b) { return a.col - b.col; });
    var open = setAttr(row.open, 'r', row.r);
    if (!cells.length) return open + '/>';
    return open + '>' + cells.map(function (c) {
      var ref = numToCol(c.col) + row.r;
      if (c.xml && !c.dirty) return c.xml.replace(/(<c\b[^>]*?\sr=")[^"]*(")/, '$1' + ref + '$2');
      return cellXml(ref, c);
    }).join('') + '</row>';
  }

  function setCell(row, col, data) {
    var c = null;
    for (var i = 0; i < row.cells.length; i++) if (row.cells[i].col === col) c = row.cells[i];
    if (!c) { c = { col: col, s: null }; row.cells.push(c); }
    var s = data.s != null ? data.s : c.s;
    for (var k in c) if (k !== 'col') delete c[k];
    c.s = s; c.dirty = true;
    if (data.sst != null) c.sst = data.sst;
    if (data.f != null) c.f = data.f;
    if (data.v != null) c.v = data.v;
    return c;
  }

  // Rough line count for wrapped text in a column `width` characters wide
  // (12 pt Times New Roman capitals are about 1.3 width units each).
  function wrapLines(text, width) {
    var per = Math.max(8, Math.floor(width / 1.3));
    var words = String(text).split(/\s+/), lines = 1, len = 0;
    words.forEach(function (w) {
      if (!w) return;
      if (len === 0) len = w.length;
      else if (len + 1 + w.length <= per) len += 1 + w.length;
      else { lines++; len = w.length; }
      while (len > per) { lines++; len -= per; }
    });
    return lines;
  }

  function fmtNum(n) {
    return Number.isInteger(n) ? String(n) : String(+n.toPrecision(15));
  }

  /*
   * data = {
   *   institute, faculty, term, dateSerial,
   *   tndfIncludesDPlus: bool,
   *   rows: [{ code, title, counts: {A, 'B+', ...} }]
   * }
   */
  function buildForm(templateBuf, data) {
    return JSZip.loadAsync(templateBuf).then(function (zip) {
      var files = {};
      var names = ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml', 'xl/sharedStrings.xml', 'xl/styles.xml'];
      return Promise.all(names.map(function (n) {
        var f = zip.file(n);
        return f ? f.async('string').then(function (s) { files[n] = s; }) : null;
      })).then(function () {
        // first worksheet of the workbook
        var wbXml = files['xl/workbook.xml'];
        var firstSheet = /<sheet\b[^>]*>/.exec(wbXml)[0];
        var rid = getAttr(firstSheet, 'r:id');
        var relXml = files['xl/_rels/workbook.xml.rels'];
        var rel = new RegExp('<Relationship\\b[^>]*Id="' + rid + '"[^>]*>').exec(relXml)[0];
        var target = getAttr(rel, 'Target').replace(/^\/?xl\//, '').replace(/^\//, '');
        var sheetPath = 'xl/' + target;
        return zip.file(sheetPath).async('string').then(function (sheetXml) {
          return fill(zip, files, sheetPath, sheetXml, data);
        });
      });
    });
  }

  function fill(zip, files, sheetPath, sheetXml, data) {
    if (!files['xl/sharedStrings.xml']) throw new Error('Template has no shared strings.');
    var sst = new SharedStrings(files['xl/sharedStrings.xml']);
    var styles = new Styles(files['xl/styles.xml']);

    var sdOpen = /<sheetData\b[^>]*>/.exec(sheetXml);
    if (!sdOpen) throw new Error('Template sheet has no data.');
    var sdStart = sdOpen.index + sdOpen[0].length;
    var sdEnd = sheetXml.indexOf('</sheetData>');
    var head = sheetXml.slice(0, sdStart);
    var tail = sheetXml.slice(sdEnd);
    var rows = parseRows(sheetXml.slice(sdStart, sdEnd));
    var byNum = {};
    rows.forEach(function (r) { byNum[r.r] = r; });

    var merges = [];
    var mcm = /<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/.exec(tail);
    if (mcm) {
      var mre = /<mergeCell\b[^>]*ref="([^"]+)"[^>]*\/>/g, mm;
      while ((mm = mre.exec(mcm[1]))) {
        var p = mm[1].split(':');
        var a = splitRef(p[0]), b = splitRef(p[1] || p[0]);
        merges.push({ r1: a.row, c1: a.col, r2: b.row, c2: b.col });
      }
    }
    function mergeAt(r, c) {
      for (var i = 0; i < merges.length; i++) {
        var m = merges[i];
        if (r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) return m;
      }
      return null;
    }

    function findLabel(re) {
      for (var i = 0; i < rows.length; i++) {
        for (var j = 0; j < rows[i].cells.length; j++) {
          var c = rows[i].cells[j];
          if (c.t === 's' && c.v != null && re.test(sst.texts[+c.v])) return { row: rows[i], cell: c, text: sst.texts[+c.v] };
        }
      }
      return null;
    }
    // value cell: first cell right of the label (and its merged range) that starts
    // a merged range or already holds a value; else the cell right after the label
    function valueCol(lab) {
      var m = mergeAt(lab.row.r, lab.cell.col);
      var start = (m ? m.c2 : lab.cell.col) + 1;
      for (var c = start; c < start + 8; c++) {
        var mm = mergeAt(lab.row.r, c);
        if (mm && mm.c1 === c && mm.r1 === lab.row.r) return c;
        for (var i = 0; i < lab.row.cells.length; i++) {
          var x = lab.row.cells[i];
          if (x.col === c && (x.v != null || x.sst != null)) return c;
        }
      }
      return start;
    }

    // header values shrink to fit their (merged) cell instead of being cut off
    function setHeaderValue(lab, text) {
      var col = valueCol(lab);
      var m = mergeAt(lab.row.r, col);
      var cols = m ? m.c2 - m.c1 + 1 : 1;
      lab.row.cells.forEach(function (x) {
        if (x.col >= col && x.col < col + cols) {
          var s = styles.derive(x.s != null ? +x.s : 0, { align: { shrinkToFit: '1' } });
          if (x.col === col) setCell(lab.row, col, { sst: sst.add(text), s: s });
          else setCell(lab.row, x.col, { s: s });
        }
      });
      if (!lab.row.cells.some(function (x) { return x.col === col; })) setCell(lab.row, col, { sst: sst.add(text) });
    }

    // ---- header fields ----
    var inst = findLabel(/^\s*ins(t)?itute\b/i);
    if (inst) {
      if (/insitute/i.test(inst.text)) sst.replace(+inst.cell.v, inst.text.replace(/Insitute/, 'Institute').replace(/insitute/, 'institute'));
      if (data.institute != null) setHeaderValue(inst, data.institute);
    }
    var nm = findLabel(/^\s*name of faculty/i);
    if (!nm) throw new Error('Template: "Name of Faculty" label not found.');
    setHeaderValue(nm, data.faculty);
    var sem = findLabel(/^\s*semester and academic year/i);
    if (sem) setHeaderValue(sem, data.term || '');

    // ---- table layout ----
    var hdr = findLabel(/^\s*course code\s*$/i);
    if (!hdr) throw new Error('Template: "COURSE CODE" header not found.');
    var hdrMerge = mergeAt(hdr.row.r, hdr.cell.col);
    var firstData = (hdrMerge ? hdrMerge.r2 : hdr.row.r) + 1;

    var colOf = {};
    hdr.row.cells.forEach(function (c) {
      if (c.t !== 's' || c.v == null) return;
      var t = sst.texts[+c.v].replace(/\s+/g, ' ').trim().toUpperCase();
      if (t === 'COURSE CODE') colOf.code = c.col;
      else if (t === 'COURSE TITLE') colOf.title = c.col;
      else if (global.GDF.GRADES.indexOf(t) >= 0) colOf[t] = c.col;
      else if (/TOTAL NO\.? OF STUDENTS/.test(t)) colOf.tns = c.col;
      else if (/^TOTAL NO.*A\s*&\s*B/.test(t)) colOf.tnab = c.col;
      else if (/^TNAB/.test(t)) colOf.tnabPct = c.col;
      else if (/^TOTAL NO.*D\s*&\s*F/.test(t)) colOf.tndf = c.col;
      else if (/^TNDF/.test(t)) colOf.tndfPct = c.col;
    });
    var need = ['code', 'title', 'tns', 'tnab', 'tnabPct', 'tndf', 'tndfPct'].concat(global.GDF.GRADES);
    need.forEach(function (k) { if (colOf[k] == null) throw new Error('Template: column "' + k + '" not found in the header row.'); });

    var lastTable = firstData;
    while (byNum[lastTable + 1] && byNum[lastTable + 1].cells.length) lastTable++;
    var tplCount = lastTable - firstData + 1;
    var bodyProto = byNum[Math.max(firstData, lastTable - 1)];
    var lastProto = byNum[lastTable];
    var n = data.rows.length;
    var T = Math.max(tplCount, n);
    var shift = T - tplCount;

    // column width for course titles (widen a little, then wrap)
    var titleColXml = null, titleWidth = 42;
    head = head.replace(/<col\b[^>]*\/>/g, function (tag) {
      var mn = +getAttr(tag, 'min'), mx = +getAttr(tag, 'max');
      if (colOf.title >= mn && colOf.title <= mx && mn === mx) {
        titleWidth = parseFloat(getAttr(tag, 'width')) || titleWidth;
        var longest = data.rows.reduce(function (m, r) { return Math.max(m, String(r.title).length); }, 0);
        var want = Math.min(64, Math.max(titleWidth, Math.ceil(longest * 1.3) + 2));
        titleWidth = want;
        titleColXml = setAttr(setAttr(tag, 'width', want.toFixed(2)), 'customWidth', '1');
        return titleColXml;
      }
      return tag;
    });

    function protoStyle(proto, col) {
      for (var i = 0; i < proto.cells.length; i++) if (proto.cells[i].col === col) return proto.cells[i].s != null ? +proto.cells[i].s : 0;
      return 0;
    }
    var pctCols = [colOf.tnabPct, colOf.tndfPct];
    function styleFor(proto, col) {
      var base = protoStyle(proto, col);
      if (col === colOf.title) return styles.derive(base, { align: { horizontal: 'left', vertical: 'center', wrapText: '1' } });
      if (col === colOf.code) return styles.derive(base, { align: { horizontal: 'left', vertical: 'center' } });
      if (pctCols.indexOf(col) >= 0) return styles.derive(base, { numFmtId: 2, align: { horizontal: 'center', vertical: 'center' } });
      return styles.derive(base, { align: { horizontal: 'center', vertical: 'center' } });
    }

    var L = function (k, r) { return numToCol(colOf[k]) + r; };
    var dfKeys = data.tndfIncludesDPlus ? ['D+', 'D', 'F'] : ['D', 'F'];
    var newTable = [];
    for (var i = 0; i < T; i++) {
      var r = firstData + i;
      var proto = i === T - 1 ? lastProto : bodyProto;
      var row = { r: r, open: proto.open, cells: [] };
      proto.cells.forEach(function (pc) { row.cells.push({ col: pc.col, s: styleFor(proto, pc.col), dirty: true }); });
      var item = data.rows[i];
      if (item) {
        var cnt = item.counts;
        var tns = 0;
        setCell(row, colOf.code, { sst: sst.add(item.code || '') });
        setCell(row, colOf.title, { sst: sst.add(item.title || '') });
        global.GDF.GRADES.forEach(function (g) { setCell(row, colOf[g], { v: cnt[g] || 0 }); tns += cnt[g] || 0; });
        var tnab = (cnt.A || 0) + (cnt['B+'] || 0);
        var tndf = dfKeys.reduce(function (s, g) { return s + (cnt[g] || 0); }, 0);
        setCell(row, colOf.tns, { f: 'SUM(' + L('A', r) + ':' + L('F', r) + ')', v: tns });
        setCell(row, colOf.tnab, { f: L('A', r) + '+' + L('B+', r), v: tnab });
        setCell(row, colOf.tnabPct, { f: '(' + L('tnab', r) + '/' + L('tns', r) + ')*100', v: tns ? tnab / tns * 100 : 0 });
        setCell(row, colOf.tndf, { f: dfKeys.map(function (g) { return L(g, r); }).join('+'), v: tndf });
        setCell(row, colOf.tndfPct, { f: '(' + L('tndf', r) + '/' + L('tns', r) + ')*100', v: tns ? tndf / tns * 100 : 0 });
        var lines = wrapLines(item.title || '', titleWidth);
        if (lines > 1) {
          var baseHt = parseFloat(getAttr(proto.open, 'ht')) || 18;
          row.open = setAttr(setAttr(row.open, 'ht', Math.max(baseHt, lines * 15.75 + 3).toFixed(2)), 'customHeight', '1');
        }
      }
      newTable.push(row);
    }

    // rows below the table move down by `shift`
    var before = rows.filter(function (r) { return r.r < firstData; });
    var after = rows.filter(function (r) { return r.r > lastTable; });
    after.forEach(function (r) { r.r += shift; });
    merges.forEach(function (m) { if (m.r1 > lastTable) { m.r1 += shift; m.r2 += shift; } });

    // date of completion (below the table)
    var dl = findLabel(/^\s*date of completion/i);
    if (dl && data.dateSerial != null) setCell(dl.row, valueCol(dl), { v: data.dateSerial });

    var allRows = before.concat(newTable, after);
    var cellCount = 0;
    allRows.forEach(function (r) { r.cells.forEach(function (c) { if (c.t === 's' || c.sst != null) cellCount++; }); });
    var sheetData = allRows.map(rowXml).join('');

    // merged cells, dimension, selection
    if (mcm) {
      tail = tail.replace(/<mergeCells\b[^>]*>[\s\S]*?<\/mergeCells>/, '<mergeCells count="' + merges.length + '">' +
        merges.map(function (m) { return '<mergeCell ref="' + numToCol(m.c1) + m.r1 + ':' + numToCol(m.c2) + m.r2 + '"/>'; }).join('') + '</mergeCells>');
    }
    head = head.replace(/<dimension ref="([A-Z]+\d+):([A-Z]+)(\d+)"\/>/, function (all, a, c, r) {
      return '<dimension ref="' + a + ':' + c + (+r > lastTable ? +r + shift : r) + '"/>';
    });
    head = head.replace(/<selection\b[^>]*\/>/, '<selection activeCell="A1" sqref="A1"/>');
    // print on one page width
    if (!/<pageSetUpPr\b/.test(head)) {
      if (/<sheetPr\b[^>]*\/>/.test(head)) head = head.replace(/<sheetPr\b([^>]*)\/>/, '<sheetPr$1><pageSetUpPr fitToPage="1"/></sheetPr>');
      else if (/<sheetPr\b[^>]*>/.test(head)) head = head.replace(/(<sheetPr\b[^>]*>)/, '$1<pageSetUpPr fitToPage="1"/>');
      else head = head.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    }
    tail = tail.replace(/<pageSetup\b[^>]*\/>/, function (tag) {
      return setAttr(setAttr(tag, 'fitToWidth', '1'), 'fitToHeight', '0');
    });
    zip.file(sheetPath, head + sheetData + tail);

    // workbook: print area, recalculation on open, no calcChain
    var wbXml = files['xl/workbook.xml'];
    wbXml = wbXml.replace(/(<definedName\b[^>]*name="_xlnm\.Print_Area"[^>]*>)([^<]*)(<\/definedName>)/, function (all, a, ref, b) {
      return a + ref.replace(/\$(\d+)(?!.*\$\d)/, function (x, r) { return '$' + (+r > lastTable ? +r + shift : r); }) + b;
    });
    wbXml = wbXml.replace(/<calcPr\b[^>]*\/>/, function (tag) { return setAttr(tag, 'fullCalcOnLoad', '1'); });
    zip.file('xl/workbook.xml', wbXml);
    if (zip.file('xl/calcChain.xml')) {
      zip.remove('xl/calcChain.xml');
      zip.file('xl/_rels/workbook.xml.rels', files['xl/_rels/workbook.xml.rels'].replace(/<Relationship\b[^>]*calcChain[^>]*\/>/, ''));
      zip.file('[Content_Types].xml', files['[Content_Types].xml'].replace(/<Override\b[^>]*calcChain[^>]*\/>/, ''));
    }
    zip.file('xl/sharedStrings.xml', sst.toXml(cellCount));
    zip.file('xl/styles.xml', styles.toXml());

    return zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      compression: 'DEFLATE'
    });
  }

  function base64ToBuf(b64) {
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }

  global.GDF = global.GDF || {};
  global.GDF.buildForm = buildForm;
  global.GDF.base64ToBuf = base64ToBuf;
})(window);
