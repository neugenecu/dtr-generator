(function () {
  'use strict';

  var APP_VERSION = '1.1.0';
  var GRADES = GDF.GRADES;
  var DEFAULT_INSTITUTE = 'Nursing/ Department of Undergraduate Studies';
  var $ = function (id) { return document.getElementById(id); };

  var entries = [];      // one per loaded matrix file
  var overrides = {};    // faculty key -> { term, date } typed by the user
  var nextId = 1;
  var templateBuf = GDF.base64ToBuf(window.GDF_TEMPLATE_B64);

  /* ---------------- settings ---------------- */
  function load(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  $('setInstitute').value = load('gdf.institute', DEFAULT_INSTITUTE);
  $('setDPlus').checked = load('gdf.dplus', '1') === '1';
  $('setInstitute').addEventListener('input', function () { save('gdf.institute', this.value); });
  $('setDPlus').addEventListener('change', function () { save('gdf.dplus', this.checked ? '1' : '0'); renderForms(); });

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function facKey(name) {
    return String(name || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function serialToISO(s) {
    var d = new Date(Date.UTC(1899, 11, 30) + s * 86400000);
    return d.toISOString().slice(0, 10);
  }
  function isoToSerial(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
  }
  function mostCommon(list) {
    var c = {}, best = null;
    list.forEach(function (x) { if (x) { c[x] = (c[x] || 0) + 1; if (best == null || c[x] > c[best]) best = x; } });
    return best;
  }
  function natural(a, b) { return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }); }
  function pct(a, b) { return b ? (a / b * 100).toFixed(2) : '—'; }
  function dfKeys() { return $('setDPlus').checked ? ['D+', 'D', 'F'] : ['D', 'F']; }

  /* ---------------- loading files ---------------- */
  function addFiles(fileList) {
    var files = Array.prototype.filter.call(fileList, function (f) { return /\.xls[xm]$/i.test(f.name); });
    if (!files.length) { $('status').textContent = 'No .xlsx files selected.'; return; }
    $('status').textContent = 'Reading ' + files.length + ' file(s)…';
    var done = 0;
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return f.arrayBuffer().then(function (buf) {
          var p = GDF.parseMatrix(buf, f.name);
          // re-selecting the same file replaces it
          entries = entries.filter(function (e) { return !(e.fileName === f.name && e.size === f.size); });
          entries.push({ id: nextId++, fileName: f.name, size: f.size, p: p, faculty: p.faculty, include: !p.error, note: '' });
          done++;
          $('status').textContent = 'Reading files… ' + done + ' / ' + files.length;
        });
      });
    });
    chain.then(function () {
      markDuplicates();
      $('status').textContent = entries.length + ' matrix file(s) loaded.';
      renderAll();
    }).catch(function (err) {
      console.error(err);
      $('status').textContent = 'Error while reading files: ' + err.message;
      renderAll();
    });
  }

  function markDuplicates() {
    var seen = {};
    entries.forEach(function (e) {
      e.note = '';
      if (e.p.error || !e.include) return;
      var k = facKey(e.faculty) + '|' + (e.p.code || '').toUpperCase() + '|' + (e.p.section || '').toUpperCase().replace(/\s+/g, ' ');
      if (seen[k]) {
        e.include = false;
        e.note = 'Same faculty, course and section as “' + seen[k].fileName + '” — not included.';
      } else {
        seen[k] = e;
      }
    });
  }

  $('fileInput').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (t) {
    drop.addEventListener(t, function (ev) { ev.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (t) {
    drop.addEventListener(t, function (ev) { ev.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (ev) { if (ev.dataTransfer) addFiles(ev.dataTransfer.files); });
  // a file dropped anywhere else should not open in the browser
  window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
  window.addEventListener('drop', function (ev) { ev.preventDefault(); });

  $('btnClear').addEventListener('click', function () {
    entries = []; overrides = {};
    $('status').textContent = '';
    renderAll();
  });

  /* ---------------- file table ---------------- */
  function renderFiles() {
    $('fileActions').hidden = !entries.length;
    if (!entries.length) { $('fileTable').innerHTML = ''; return; }
    var names = {};
    entries.forEach(function (e) { if (e.faculty) names[e.faculty] = 1; });
    var sorted = entries.slice().sort(function (a, b) {
      return natural(facKey(a.faculty), facKey(b.faculty)) || natural(a.p.code, b.p.code) || natural(a.p.section, b.p.section);
    });
    var h = '<datalist id="facNames">' + Object.keys(names).sort(natural).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
    h += '<div class="table-wrap"><table><thead><tr><th title="Include in the forms">Use</th><th class="l">File</th><th>Course code</th><th class="l">Course title</th><th>Section</th><th class="l">Faculty (Prepared by)</th>';
    GRADES.forEach(function (g) { h += '<th>' + g + '</th>'; });
    h += '<th>TNS</th><th>AW</th><th class="l">Notes</th><th></th></tr></thead><tbody>';
    sorted.forEach(function (e) {
      var p = e.p;
      var cls = p.error ? 'bad' : (e.include ? '' : 'off');
      h += '<tr class="' + cls + '" data-id="' + e.id + '">';
      h += '<td><input type="checkbox" class="inc"' + (e.include ? ' checked' : '') + (p.error ? ' disabled' : '') + '></td>';
      h += '<td class="l">' + esc(e.fileName) + '</td>';
      h += '<td>' + esc(p.code) + '</td><td class="l">' + esc(p.title) + '</td><td>' + esc(p.section) + '</td>';
      h += '<td class="l"><input class="fac" list="facNames" value="' + esc(e.faculty) + '"></td>';
      GRADES.forEach(function (g) { h += '<td>' + (p.counts ? p.counts[g] : '') + '</td>'; });
      h += '<td><b>' + (p.counts ? p.total : '') + '</b></td><td>' + (p.aw || '') + '</td>';
      var notes = [];
      if (p.error) notes.push('<div class="e">' + esc(p.error) + '</div>');
      if (e.note) notes.push('<div class="w">' + esc(e.note) + '</div>');
      p.warnings.forEach(function (w) { notes.push('<div class="w">' + esc(w) + '</div>'); });
      h += '<td class="note">' + notes.join('') + '</td>';
      h += '<td><button class="x" title="Remove this file" aria-label="Remove">×</button></td></tr>';
    });
    h += '</tbody></table></div>';
    $('fileTable').innerHTML = h;
  }

  $('fileTable').addEventListener('change', function (ev) {
    var tr = ev.target.closest('tr[data-id]');
    if (!tr) return;
    var e = entries.filter(function (x) { return x.id === +tr.dataset.id; })[0];
    if (!e) return;
    if (ev.target.classList.contains('inc')) {
      e.include = ev.target.checked;
      if (e.include) e.note = '';
    } else if (ev.target.classList.contains('fac')) {
      e.faculty = ev.target.value.replace(/\s+/g, ' ').trim();
    }
    renderAll();
  });
  $('fileTable').addEventListener('click', function (ev) {
    if (!ev.target.classList.contains('x')) return;
    var tr = ev.target.closest('tr[data-id]');
    entries = entries.filter(function (x) { return x.id !== +tr.dataset.id; });
    renderAll();
  });

  /* ---------------- grouping per faculty ---------------- */
  function groups() {
    var map = {};
    entries.forEach(function (e) {
      if (!e.include || e.p.error) return;
      var k = facKey(e.faculty) || '(no name)';
      (map[k] = map[k] || { key: k, entries: [] }).entries.push(e);
    });
    return Object.keys(map).map(function (k) {
      var g = map[k];
      g.name = mostCommon(g.entries.map(function (e) { return e.faculty; })) || '';
      var terms = [];
      g.entries.forEach(function (e) { if (e.p.term && terms.indexOf(e.p.term) < 0) terms.push(e.p.term); });
      g.termAuto = mostCommon(g.entries.map(function (e) { return e.p.term; })) || '';
      g.warnings = [];
      if (terms.length > 1) g.warnings.push('The matrices show different semesters: ' + terms.join(' / ') + '.');
      if (!g.name) g.warnings.push('No faculty name. Type it in the Faculty column above.');
      var dates = g.entries.map(function (e) { return e.p.dateSerial; }).filter(function (d) { return d != null; });
      g.dateAuto = dates.length ? Math.max.apply(null, dates) : GDF.todaySerial();
      var o = overrides[k] || {};
      g.term = o.term != null ? o.term : g.termAuto;
      g.dateSerial = o.date != null ? o.date : g.dateAuto;
      g.rows = g.entries.slice().sort(function (a, b) {
        return natural(a.p.code, b.p.code) || natural(a.p.title, b.p.title) || natural(a.p.section, b.p.section);
      }).map(function (e) {
        return {
          code: e.p.code,
          title: e.p.title + (e.p.section ? ' - ' + e.p.section : ''),
          counts: e.p.counts
        };
      });
      return g;
    }).sort(function (a, b) { return natural(a.name, b.name); });
  }

  /* ---------------- forms ---------------- */
  var current = [];
  function renderForms() {
    current = groups();
    $('formsCard').hidden = !current.length;
    $('formsCount').textContent = current.length ? '(' + current.length + ' faculty)' : '';
    var keys = dfKeys();
    var h = '';
    current.forEach(function (g, gi) {
      h += '<div class="fac-card" data-gi="' + gi + '">';
      h += '<h3>' + esc(g.name || '(no faculty name)') + ' <span class="muted small">— ' + g.rows.length + ' section(s)</span></h3>';
      h += '<div class="fac-head">';
      h += '<label class="field">Semester and Academic Year<input type="text" class="term" value="' + esc(g.term) + '"></label>';
      h += '<label class="field">Date of Completion<input type="date" class="date" value="' + serialToISO(g.dateSerial) + '"></label>';
      h += '<div><button class="btn primary dl">Download .xlsx</button></div>';
      h += '</div>';
      g.warnings.forEach(function (w) { h += '<div class="warnbox">' + esc(w) + '</div>'; });
      h += '<div class="table-wrap"><table><thead><tr><th>COURSE CODE</th><th class="l">COURSE TITLE</th>';
      GRADES.forEach(function (x) { h += '<th>' + x + '</th>'; });
      h += '<th>TNS</th><th>TNAB+</th><th>TNAB / TNS *100</th><th>TNDF</th><th>TNDF / TNS *100</th></tr></thead><tbody>';
      g.rows.forEach(function (r) {
        var tns = 0;
        GRADES.forEach(function (x) { tns += r.counts[x]; });
        var tnab = r.counts.A + r.counts['B+'];
        var tndf = keys.reduce(function (s, x) { return s + r.counts[x]; }, 0);
        h += '<tr><td>' + esc(r.code) + '</td><td class="l">' + esc(r.title) + '</td>';
        GRADES.forEach(function (x) { h += '<td>' + r.counts[x] + '</td>'; });
        h += '<td><b>' + tns + '</b></td><td>' + tnab + '</td><td>' + pct(tnab, tns) + '</td><td>' + tndf + '</td><td>' + pct(tndf, tns) + '</td></tr>';
      });
      h += '</tbody></table></div></div>';
    });
    $('forms').innerHTML = h;
  }

  $('forms').addEventListener('change', function (ev) {
    var card = ev.target.closest('.fac-card');
    if (!card) return;
    var g = current[+card.dataset.gi];
    var o = overrides[g.key] = overrides[g.key] || {};
    if (ev.target.classList.contains('term')) o.term = ev.target.value;
    if (ev.target.classList.contains('date')) {
      var s = isoToSerial(ev.target.value);
      if (s != null) o.date = s;
    }
    renderForms();
  });
  $('forms').addEventListener('click', function (ev) {
    if (!ev.target.classList.contains('dl')) return;
    var g = current[+ev.target.closest('.fac-card').dataset.gi];
    ev.target.disabled = true;
    download(g).catch(showError).then(function () { ev.target.disabled = false; });
  });
  $('btnAll').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    var list = current.slice();
    var chain = Promise.resolve();
    list.forEach(function (g, i) {
      chain = chain.then(function () {
        btn.textContent = 'Downloading ' + (i + 1) + ' / ' + list.length + '…';
        return download(g).then(function () { return new Promise(function (r) { setTimeout(r, 600); }); });
      });
    });
    chain.catch(showError).then(function () { btn.disabled = false; btn.textContent = 'Download all forms'; });
  });

  function showError(err) {
    console.error(err);
    alert('Could not create the form: ' + (err && err.message ? err.message : err));
  }

  function fileNameFor(g) {
    var n = 'Grade Distribution - ' + (g.name || 'Faculty') + (g.term ? ' - ' + g.term : '');
    return n.replace(/[\\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() + '.xlsx';
  }

  function download(g) {
    return GDF.buildForm(templateBuf.slice(0), {
      institute: $('setInstitute').value.trim(),
      faculty: g.name,
      term: g.term,
      dateSerial: g.dateSerial,
      tndfIncludesDPlus: $('setDPlus').checked,
      rows: g.rows
    }).then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileNameFor(g);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    });
  }

  function renderAll() { renderFiles(); renderForms(); }

  /* ---------------- offline / install ---------------- */
  var isWeb = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  function netBadge() {
    var b = $('net');
    if (!navigator.onLine) { b.textContent = 'Offline'; b.classList.add('off'); return; }
    b.classList.remove('off');
    b.textContent = 'Works offline';
  }
  window.addEventListener('online', netBadge);
  window.addEventListener('offline', netBadge);
  netBadge();

  if (isWeb && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).then(function () {
      if (navigator.onLine) $('net').textContent = 'Offline-ready';
    }).catch(function (e) { console.warn('Service worker registration failed', e); });
  }

  // "Install app" button (Chrome / Edge on Android, Windows, macOS, ChromeOS)
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    installEvt = ev;
    $('btnInstall').hidden = false;
  });
  $('btnInstall').addEventListener('click', function () {
    if (!installEvt) return;
    installEvt.prompt();
    installEvt.userChoice.then(function () { installEvt = null; $('btnInstall').hidden = true; });
  });
  window.addEventListener('appinstalled', function () { $('btnInstall').hidden = true; });

  $('version').textContent = 'Version ' + APP_VERSION;
  renderAll();
})();
