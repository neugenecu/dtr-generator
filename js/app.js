(function () {
  'use strict';

  var APP_VERSION = '1.0.0';
  var P = window.DTRParser;
  var MONTHS = P.MONTHS;
  var IGNORE = '__ignore__';

  var DEFAULT_SETTINGS = { institute: 'Health Sciences and Nursing', dean: '', signName: true };

  var LS = {
    data: 'dtr.data.v1',
    overrides: 'dtr.overrides.v1',
    names: 'dtr.names.v1',
    settings: 'dtr.settings.v1',
    last: 'dtr.last.v1'
  };

  function load(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { toast('Could not save on this device: ' + e.message); }
  }

  var state = {
    data: load(LS.data, null),
    overrides: load(LS.overrides, {}),
    names: load(LS.names, {}),
    settings: Object.assign({}, DEFAULT_SETTINGS, load(LS.settings, {})),
    last: load(LS.last, {})
  };

  var $ = function (id) { return document.getElementById(id); };

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (k) { if (k != null) n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); });
    return n;
  }

  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  /* ---------- Derived data ---------- */

  function reviewers() {
    var map = {};
    if (!state.data) return map;
    state.data.sheets.forEach(function (sh) {
      sh.subjects.forEach(function (s) {
        if (!map[s.key]) map[s.key] = { key: s.key, label: s.reviewer, subjects: [] };
        if (s.reviewer.length > map[s.key].label.length) map[s.key].label = s.reviewer;
        map[s.key].subjects.push(s.subject);
      });
    });
    return map;
  }

  function displayName(key) {
    var r = reviewers()[key];
    return (state.names[key] || '').trim() || (r ? r.label : key);
  }

  // code mapping for every (sheet, code)
  function codeTable() {
    var out = [];
    if (!state.data) return out;
    var bySheet = {};
    state.data.sheets.forEach(function (s) { bySheet[s.name] = s; });
    var seen = {};
    state.data.sessions.forEach(function (s) {
      var nc = P.normCode(s.code);
      var id = s.sheet + '|' + nc;
      if (!seen[id]) {
        var sh = bySheet[s.sheet];
        var idx = P.matchSubject(s.code, sh ? sh.subjects : []);
        seen[id] = {
          sheet: s.sheet, code: s.code, norm: nc, count: 0,
          subject: idx >= 0 ? sh.subjects[idx].subject : '',
          autoKey: idx >= 0 ? sh.subjects[idx].key : ''
        };
        out.push(seen[id]);
      }
      seen[id].count++;
    });
    out.forEach(function (r) {
      var o = state.overrides[r.norm];
      r.manual = o != null && o !== r.autoKey;
      r.key = o != null ? o : r.autoKey;
    });
    return out;
  }

  function resolver() {
    var lookup = {};
    codeTable().forEach(function (r) { lookup[r.sheet + '|' + r.norm] = r.key; });
    return function (s) { return lookup[s.sheet + '|' + P.normCode(s.code)] || ''; };
  }

  // { reviewerKey: { 'YYYY-MM': { day: [ {start,end,code} ] } } }
  function buildIndex() {
    var idx = {}, problems = [];
    if (!state.data) return { idx: idx, problems: problems };
    var who = resolver();
    state.data.sessions.forEach(function (s) {
      var key = who(s);
      if (!key || key === IGNORE) return;
      var ym = s.date.slice(0, 7), day = +s.date.slice(8, 10);
      var rv = idx[key] = idx[key] || {};
      var mo = rv[ym] = rv[ym] || {};
      var list = mo[day] = mo[day] || [];
      if (!list.some(function (x) { return x.start === s.start && x.end === s.end; })) {
        list.push({ start: s.start, end: s.end, code: s.code });
      }
    });
    Object.keys(idx).forEach(function (k) {
      Object.keys(idx[k]).forEach(function (ym) {
        Object.keys(idx[k][ym]).forEach(function (d) {
          var list = idx[k][ym][d];
          list.sort(function (a, b) { return a.start - b.start; });
          for (var i = 1; i < list.length; i++) {
            if (list[i].start < list[i - 1].end) {
              problems.push(displayName(k) + ': overlapping sessions on ' + ym + '-' + pad(d) + '.');
            }
          }
          if (list.length > 4) problems.push(displayName(k) + ': more than 4 sessions on ' + ym + '-' + pad(d) + ' (only 4 fit on the form).');
        });
      });
    });
    return { idx: idx, problems: problems };
  }

  function pad(n) { n = +n; return (n < 10 ? '0' : '') + n; }
  function ymLabel(ym) { return MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); }

  function deanName() {
    return (state.settings.dean || '').trim() || (state.data && state.data.dean) || '';
  }

  function record(key, ym, idx) {
    return {
      name: displayName(key),
      signName: state.settings.signName,
      institute: state.settings.institute,
      dean: deanName(),
      year: +ym.slice(0, 4),
      month: +ym.slice(5, 7),
      days: (idx[key] && idx[key][ym]) || {}
    };
  }

  function fileName(name, ym) {
    var safe = String(name).replace(/[^A-Za-z0-9ñÑ .-]+/g, '').trim().replace(/\s+/g, '_');
    return 'DTR_' + safe + '_' + ym + '.pdf';
  }

  /* ---------- Rendering ---------- */

  function render() {
    var has = !!(state.data && state.data.sessions.length);
    ['genCard', 'mapCard', 'namesCard'].forEach(function (id) { $(id).hidden = !has; });
    renderFileInfo();
    renderSettings();
    if (!has) { $('warnings').innerHTML = ''; return; }
    var built = buildIndex();
    renderWarnings(built.problems);
    renderSelectors(built.idx);
    renderPreview(built.idx);
    renderMapping();
    renderNames();
  }

  function renderFileInfo() {
    var d = state.data;
    if (!d) return;
    var days = {};
    d.sessions.forEach(function (s) { days[s.date] = 1; });
    var info = $('fileInfo');
    info.textContent = '';
    info.appendChild(el('strong', { text: d.fileName || 'Schedule' }));
    info.appendChild(document.createTextNode(
      ' — ' + d.sessions.length + ' sessions on ' + Object.keys(days).length + ' days from ' +
      d.sheets.map(function (s) { return '“' + s.name + '”'; }).join(', ') +
      '. Loaded ' + new Date(d.importedAt).toLocaleString() + '.'));
    $('fileBtnText').textContent = 'Load a different / updated file';
  }

  function renderWarnings(problems) {
    var box = $('warnings'); box.innerHTML = '';
    var d = state.data;
    var unmatched = codeTable().filter(function (r) { return !r.key; });
    var items = d.warnings.map(function (w) { return { sheet: w.sheet, msg: w.message }; });
    unmatched.forEach(function (r) {
      items.push({ sheet: r.sheet, msg: 'Code “' + r.code + '” could not be matched to a reviewer. Set it in step 3 (or choose “Ignore”).' });
    });
    problems.forEach(function (p) { items.push({ sheet: '', msg: p }); });
    if (!items.length) {
      box.appendChild(el('div', { class: 'note ok', text: 'Schedule read successfully. No issues found.' }));
      return;
    }
    var det = el('details', { class: 'note warn', open: unmatched.length ? true : null }, [
      el('summary', { text: items.length + ' note' + (items.length > 1 ? 's' : '') + ' about this file' }),
      el('ul', null, items.map(function (i) {
        return el('li', null, [i.sheet ? el('b', { text: i.sheet + ': ' }) : null, i.msg]);
      }))
    ]);
    box.appendChild(det);
  }

  function renderSelectors(idx) {
    var keys = Object.keys(idx).sort(function (a, b) { return displayName(a).localeCompare(displayName(b)); });
    var sr = $('selReviewer');
    var cur = sr.value || state.last.reviewer;
    sr.innerHTML = '';
    keys.forEach(function (k) {
      sr.appendChild(el('option', { value: k, text: displayName(k) }));
    });
    if (!keys.length) sr.appendChild(el('option', { value: '', text: 'No reviewers with sessions' }));
    if (keys.indexOf(cur) >= 0) sr.value = cur;

    var months = sr.value && idx[sr.value] ? Object.keys(idx[sr.value]).sort() : [];
    var sm = $('selMonth');
    var curM = sm.value || state.last.month;
    sm.innerHTML = '';
    months.forEach(function (ym) { sm.appendChild(el('option', { value: ym, text: ymLabel(ym) })); });
    if (months.indexOf(curM) >= 0) sm.value = curM;

    var all = {};
    Object.keys(idx).forEach(function (k) { Object.keys(idx[k]).forEach(function (ym) { all[ym] = 1; }); });
    var sa = $('selAllMonth');
    var curA = sa.value;
    sa.innerHTML = '';
    sa.appendChild(el('option', { value: '*', text: 'All months' }));
    Object.keys(all).sort().forEach(function (ym) { sa.appendChild(el('option', { value: ym, text: ymLabel(ym) })); });
    if (curA) sa.value = curA;
    var n = countAll(idx, sa.value);
    $('allInfo').textContent = n + ' PDF' + (n === 1 ? '' : 's') + ' (one per reviewer per month).';
  }

  function countAll(idx, which) {
    var n = 0;
    Object.keys(idx).forEach(function (k) {
      Object.keys(idx[k]).forEach(function (ym) { if (which === '*' || which === ym) n++; });
    });
    return n;
  }

  function renderPreview(idx) {
    var box = $('preview'); box.innerHTML = '';
    var k = $('selReviewer').value, ym = $('selMonth').value;
    $('btnDownload').disabled = !(k && ym);
    if (!(k && ym)) return;
    var days = idx[k][ym];
    var total = 0;
    var rows = Object.keys(days).map(Number).sort(function (a, b) { return a - b; }).map(function (d) {
      var list = days[d];
      var hrs = list.slice(0, 4).reduce(function (a, s) { return a + (s.end - s.start) / 60; }, 0);
      total += hrs;
      var dt = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, d);
      return el('tr', null, [
        el('td', { text: d + ' ' + dt.toLocaleDateString(undefined, { weekday: 'short' }) }),
        el('td', null, list.map(function (s, i) {
          return el('div', { text: DTRPdf.fmtTime(s.start) + ' – ' + DTRPdf.fmtTime(s.end) + '  (' + s.code + ')' + (i >= 4 ? ' ⚠ not printed' : '') });
        })),
        el('td', { class: 'num', text: DTRPdf.fmtHours(hrs) })
      ]);
    });
    box.appendChild(el('div', { class: 'tbl-wrap' }, [
      el('table', null, [
        el('thead', null, [el('tr', null, [el('th', { text: 'Date' }), el('th', { text: 'From – To (session)' }), el('th', { class: 'num', text: 'Hours' })])]),
        el('tbody', null, rows),
        el('tfoot', null, [el('tr', null, [el('td', { text: 'Total' }), el('td'), el('td', { class: 'num', text: DTRPdf.fmtHours(total) })])])
      ])
    ]));
  }

  function reviewerOptions(selected) {
    var revs = reviewers();
    var opts = [el('option', { value: '', text: '— not matched —' })];
    Object.keys(revs).sort(function (a, b) { return displayName(a).localeCompare(displayName(b)); }).forEach(function (k) {
      opts.push(el('option', { value: k, text: displayName(k) }));
    });
    opts.push(el('option', { value: IGNORE, text: 'Ignore (not a DTR session)' }));
    opts.forEach(function (o) { if (o.value === selected) o.selected = true; });
    return opts;
  }

  function renderMapping() {
    var box = $('mapping'); box.innerHTML = '';
    var rows = codeTable();
    var sheets = [];
    rows.forEach(function (r) { if (sheets.indexOf(r.sheet) < 0) sheets.push(r.sheet); });
    var wrap = el('div', { class: 'map' });
    sheets.forEach(function (sh) {
      wrap.appendChild(el('h3', { text: sh }));
      rows.filter(function (r) { return r.sheet === sh; }).forEach(function (r) {
        var sel = el('select', {
          'aria-label': 'Reviewer for ' + r.code,
          onchange: function (e) {
            var v = e.target.value;
            if (v === r.autoKey) delete state.overrides[r.norm]; else state.overrides[r.norm] = v;
            save(LS.overrides, state.overrides);
            render();
            toast('Saved: ' + r.code + ' → ' + (v === IGNORE ? 'ignored' : v ? displayName(v) : 'not matched'));
          }
        }, reviewerOptions(r.key));
        wrap.appendChild(el('div', { class: 'map-row' }, [
          el('div', null, [
            el('div', { class: 'code', text: r.code }),
            el('div', { class: 'meta', text: r.count + ' session' + (r.count > 1 ? 's' : '') })
          ]),
          el('div', null, [
            sel,
            el('div', { class: 'meta' }, [
              r.subject ? 'Matched subject: ' + r.subject : 'No subject matched',
              r.manual ? el('span', { class: 'tag manual', text: 'MANUAL' }) : null,
              !r.key ? el('span', { class: 'tag none', text: 'NEEDS REVIEWER' }) : null
            ])
          ])
        ]));
      });
    });
    box.appendChild(wrap);
  }

  function renderNames() {
    var box = $('names'); box.innerHTML = '';
    var revs = reviewers();
    var wrap = el('div', { class: 'names' });
    Object.keys(revs).sort(function (a, b) { return revs[a].label.localeCompare(revs[b].label); }).forEach(function (k) {
      var r = revs[k];
      var inp = el('input', {
        type: 'text', value: state.names[k] || '', placeholder: r.label, autocomplete: 'off',
        'aria-label': 'Full name for ' + r.label,
        onchange: function (e) {
          var v = e.target.value.trim();
          if (v) state.names[k] = v; else delete state.names[k];
          save(LS.names, state.names);
          render();
          toast('Name saved');
        }
      });
      wrap.appendChild(el('div', { class: 'row' }, [
        el('div', { class: 'lbl', text: r.label + ' — ' + r.subjects.filter(function (s, i, a) { return a.indexOf(s) === i; }).join('; ') }),
        inp
      ]));
    });
    box.appendChild(wrap);
  }

  function renderSettings() {
    $('setInstitute').value = state.settings.institute;
    $('setDean').value = state.settings.dean;
    $('setDean').placeholder = (state.data && state.data.dean) ? state.data.dean + ' (from Excel)' : 'Dean’s name';
    $('setSignName').checked = !!state.settings.signName;
  }

  /* ---------- Actions ---------- */

  function onFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var res = P.parseWorkbook(new Uint8Array(reader.result));
        if (!res.sessions.length) {
          toast('No schedule found in this file.');
          $('warnings').innerHTML = '';
          $('warnings').appendChild(el('div', { class: 'note err', text:
            'No schedule sheet was found. A schedule sheet needs a row of dates and rows labelled with a time range such as “7:30 - 1:30”.' }));
          return;
        }
        res.fileName = f.name;
        res.importedAt = Date.now();
        state.data = res;
        save(LS.data, res);
        render();
        toast('Loaded ' + res.sessions.length + ' sessions');
      } catch (err) {
        console.error(err);
        toast('Could not read the file');
        $('warnings').innerHTML = '';
        $('warnings').appendChild(el('div', { class: 'note err', text: 'Could not read this file: ' + err.message }));
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsArrayBuffer(f);
  }

  function currentPdf() {
    var k = $('selReviewer').value, ym = $('selMonth').value;
    if (!(k && ym)) return null;
    var built = buildIndex();
    var rec = record(k, ym, built.idx);
    return { doc: DTRPdf.create([rec]), name: fileName(rec.name, ym) };
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  function onDownload() {
    var p = currentPdf(); if (!p) return;
    downloadBlob(p.doc.output('blob'), p.name);
    toast('Saved ' + p.name);
  }

  function onShare() {
    var p = currentPdf(); if (!p) return;
    var file = new File([p.doc.output('blob')], p.name, { type: 'application/pdf' });
    navigator.share({ files: [file], title: p.name }).catch(function (err) {
      if (err && err.name !== 'AbortError') toast('Sharing failed: ' + err.message);
    });
  }

  function onAll() {
    var which = $('selAllMonth').value || '*';
    var idx = buildIndex().idx;
    var zip = new JSZip();
    var n = 0;
    Object.keys(idx).forEach(function (k) {
      Object.keys(idx[k]).sort().forEach(function (ym) {
        if (which !== '*' && which !== ym) return;
        var rec = record(k, ym, idx);
        var folder = which === '*' ? zip.folder(ym + ' ' + MONTHS[rec.month - 1]) : zip;
        folder.file(fileName(rec.name, ym), DTRPdf.create([rec]).output('arraybuffer'));
        n++;
      });
    });
    if (!n) { toast('Nothing to generate'); return; }
    $('btnAll').disabled = true;
    zip.generateAsync({ type: 'blob' }).then(function (blob) {
      var name = 'DTR_' + (which === '*' ? 'All' : which) + '.zip';
      downloadBlob(blob, name);
      toast(n + ' DTRs saved in ' + name);
    }).finally(function () { $('btnAll').disabled = false; });
  }

  function onSettings() {
    state.settings.institute = $('setInstitute').value.trim();
    state.settings.dean = $('setDean').value.trim();
    state.settings.signName = $('setSignName').checked;
    save(LS.settings, state.settings);
    render();
  }

  function bind() {
    $('fileInput').addEventListener('change', onFile);
    $('selReviewer').addEventListener('change', function () {
      state.last.reviewer = $('selReviewer').value; save(LS.last, state.last);
      $('selMonth').value = ''; render();
    });
    $('selMonth').addEventListener('change', function () {
      state.last.month = $('selMonth').value; save(LS.last, state.last); render();
    });
    $('selAllMonth').addEventListener('change', render);
    $('btnDownload').addEventListener('click', onDownload);
    $('btnShare').addEventListener('click', onShare);
    $('btnAll').addEventListener('click', onAll);
    ['setInstitute', 'setDean'].forEach(function (id) { $(id).addEventListener('change', onSettings); });
    $('setSignName').addEventListener('change', onSettings);
    $('btnResetSettings').addEventListener('click', function () {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
      save(LS.settings, state.settings); render(); toast('Settings restored');
    });
    $('btnResetMap').addEventListener('click', function () {
      if (!confirm('Remove all saved code → reviewer corrections?')) return;
      state.overrides = {}; save(LS.overrides, state.overrides); render(); toast('Corrections cleared');
    });
    $('btnClearAll').addEventListener('click', function () {
      if (!confirm('Erase the loaded schedule, saved names, corrections and settings from this device?')) return;
      Object.keys(LS).forEach(function (k) { localStorage.removeItem(LS[k]); });
      location.reload();
    });

    try {
      var probe = new File([new Blob(['x'])], 'x.pdf', { type: 'application/pdf' });
      $('btnShare').hidden = !(navigator.canShare && navigator.canShare({ files: [probe] }));
    } catch (e) { $('btnShare').hidden = true; }

    function net() {
      var b = $('net');
      b.textContent = navigator.onLine ? 'Offline-ready' : 'Offline';
      b.classList.toggle('off', !navigator.onLine);
    }
    window.addEventListener('online', net); window.addEventListener('offline', net); net();
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW registration failed', e); });
  }

  $('version').textContent = 'Version ' + APP_VERSION;
  bind();
  render();
  registerSW();
})();
