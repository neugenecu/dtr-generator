/*
 * Draws the FEU "TIME RECORD" (DTR) form on an A4 page with jsPDF.
 * Coordinates are in points, top-left origin, measured from the original
 * Word template (DTR-IN.docx) so the printout lines up with the paper form.
 */
(function (global) {
  'use strict';

  var COLS = [48.2, 79.3, 107.7, 136.0, 164.4, 192.7, 221.0, 249.4, 277.7, 306.1, 334.5];
  var HEAD_TOP = 139.8, HEAD_BOTTOM = 160.1, ROW_H = (651.2 - 160.1) / 31;
  var LW = 0.75;

  function fmtTime(min) {
    var h = Math.floor(min / 60) % 24, m = min % 60;
    var ap = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }

  function fmtHours(h) {
    var r = Math.round(h * 100) / 100;
    return (r % 1 === 0) ? String(r) : r.toFixed(2).replace(/0$/, '');
  }

  function centered(doc, str, cx, y) {
    doc.text(str, cx - doc.getTextWidth(str) / 2, y);
  }

  function fitSize(doc, str, maxW, size, min) {
    doc.setFontSize(size);
    while (size > min && doc.getTextWidth(str) > maxW) { size -= 0.25; doc.setFontSize(size); }
    return size;
  }

  function hline(doc, x1, x2, y, w) { doc.setLineWidth(w || LW); doc.line(x1, y, x2, y); }

  /*
   * rec = {
   *   name, institute, dean, year, month (1-12),
   *   days: { 1: [{start, end}, ...], ... }   // minutes from midnight
   * }
   */
  function drawPage(doc, rec) {
    doc.setDrawColor(0); doc.setTextColor(0);

    // Logo + university name
    if (global.DTR_LOGO) doc.addImage(global.DTR_LOGO, 'PNG', 56, 36, 33.5, 41);
    doc.setFont('times', 'normal'); doc.setFontSize(18);
    doc.text('FAR EASTERN UNIVERSITY', 96.7, 65);

    // Institute
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text('Institute of', 54.6, 86.6);
    hline(doc, 95.4, 331.8, 87.9);
    if (rec.institute) {
      doc.setFont('helvetica', 'normal');
      fitSize(doc, rec.institute, 230, 8.5, 6);
      doc.text(rec.institute, 99, 86.2);
    }

    // Month / year
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    var lead = 'TIME RECORD for the month of';
    doc.text(lead, 54.6, 105);
    var mx1 = 54.6 + doc.getTextWidth(lead) + 0.5, mx2 = 277;
    hline(doc, mx1, mx2, 106.3);
    doc.text(', 20', mx2 - 0.5, 105);
    var yx1 = mx2 + doc.getTextWidth(', 20'), yx2 = 331.8;
    hline(doc, yx1, yx2, 106.3);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    centered(doc, global.DTRParser.MONTHS[rec.month - 1], (mx1 + mx2) / 2, 104.6);
    centered(doc, String(rec.year).slice(-2), (yx1 + yx2) / 2, 104.6);

    // Name
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text('Name:', 54.6, 123.4);
    hline(doc, 79, 332.6, 124.7);
    doc.setFont('helvetica', 'normal');
    fitSize(doc, rec.name || '', 245, 8.5, 6);
    doc.text(rec.name || '', 83, 123);

    // Table grid
    var top = HEAD_TOP, bottom = HEAD_BOTTOM + ROW_H * 31;
    doc.setLineWidth(LW);
    COLS.forEach(function (x) { doc.line(x, top, x, bottom); });
    doc.line(COLS[0], top, COLS[10], top);
    doc.line(COLS[0], HEAD_BOTTOM, COLS[10], HEAD_BOTTOM);
    for (var i = 1; i <= 31; i++) doc.line(COLS[0], HEAD_BOTTOM + ROW_H * i, COLS[10], HEAD_BOTTOM + ROW_H * i);

    // Header labels
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
    var hy = (HEAD_TOP + HEAD_BOTTOM) / 2 + 2.1;
    centered(doc, 'DATE', (COLS[0] + COLS[1]) / 2, hy);
    for (var p = 0; p < 4; p++) {
      centered(doc, 'FROM', (COLS[1 + p * 2] + COLS[2 + p * 2]) / 2, hy);
      centered(doc, 'TO', (COLS[2 + p * 2] + COLS[3 + p * 2]) / 2, hy);
    }
    centered(doc, 'No. of', (COLS[9] + COLS[10]) / 2, hy - 3.6);
    centered(doc, 'Hours', (COLS[9] + COLS[10]) / 2, hy + 3.6);

    // Rows
    var total = 0;
    for (var d = 1; d <= 31; d++) {
      var cy = HEAD_BOTTOM + ROW_H * (d - 1) + ROW_H / 2 + 2.1;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6);
      centered(doc, String(d), (COLS[0] + COLS[1]) / 2, cy);
      var list = (rec.days && rec.days[d]) || [];
      if (!list.length) continue;
      var hrs = 0;
      doc.setFont('helvetica', 'normal');
      list.slice(0, 4).forEach(function (s, k) {
        var w = COLS[2 + k * 2] - COLS[1 + k * 2] - 2;
        var a = fmtTime(s.start), b = fmtTime(s.end);
        fitSize(doc, a, w, 6, 4.5);
        centered(doc, a, (COLS[1 + k * 2] + COLS[2 + k * 2]) / 2, cy);
        fitSize(doc, b, w, 6, 4.5);
        centered(doc, b, (COLS[2 + k * 2] + COLS[3 + k * 2]) / 2, cy);
        hrs += (s.end - s.start) / 60;
      });
      total += hrs;
      doc.setFontSize(6.5);
      centered(doc, fmtHours(hrs), (COLS[9] + COLS[10]) / 2, cy);
    }

    // Total
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8);
    doc.text('Total Number of Hours:', 205.3, 667.6);
    hline(doc, 298.9, 334.4, 668.2, 0.6);
    doc.setFontSize(8.5);
    centered(doc, fmtHours(total), 316.6, 667.2);
    hline(doc, 46.5, 334.4, 670.3, 0.9);
    hline(doc, 46.6, 335.8, 678.3, 0.9);

    // Faculty certification
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
    doc.text('I hereby certify on my honor that the above is a correct and true statement of my time record.', 51.6, 690.6);
    hline(doc, 61.5, 172.8, 705.9, 0.7);
    hline(doc, 211.4, 322.9, 705.9, 0.7);
    doc.setFontSize(8);
    centered(doc, 'Date', 117.1, 716.5);
    centered(doc, 'Signature', 267.2, 716.5);
    if (rec.name && rec.signName !== false) {
      doc.setFont('helvetica', 'bold');
      fitSize(doc, rec.name, 128, 7.5, 5);
      centered(doc, rec.name, 267.2, 703.6);
    }

    // Dean certification
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    doc.text('I hereby certify that the above-named faculty member has actually rendered services', 41.1, 727.5);
    doc.text('to the University for the period stated above.', 41.1, 736.7);
    hline(doc, 57.7, 175.5, 752.9, 0.7);
    hline(doc, 212.2, 328.4, 752.9, 0.7);
    centered(doc, 'Date', 116.6, 764.5);
    centered(doc, 'Dean', 270.3, 764.5);
    if (rec.dean) {
      doc.setFont('helvetica', 'bold');
      fitSize(doc, rec.dean, 130, 7.5, 5);
      centered(doc, rec.dean, 270.3, 750.6);
    }
    return total;
  }

  function create(records) {
    var doc = new global.jspdf.jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
    records.forEach(function (rec, i) {
      if (i) doc.addPage('a4', 'portrait');
      drawPage(doc, rec);
    });
    var first = records[0] || {};
    doc.setProperties({
      title: 'Time Record - ' + (first.name || '') + ' - ' +
        (first.month ? global.DTRParser.MONTHS[first.month - 1] + ' ' + first.year : ''),
      subject: 'Daily Time Record', creator: 'DTR Generator'
    });
    return doc;
  }

  global.DTRPdf = { create: create, fmtTime: fmtTime, fmtHours: fmtHours };
})(window);
