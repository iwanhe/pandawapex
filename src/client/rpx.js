// pandawapex client runtime: confirm buttons, double-submit guard, mobile nav toggle, modal pages,
// interactive reports, cascading lists, popup LOV, dynamic actions and session keep-alive.
// No inline handlers anywhere (CSP script-src 'self').
(() => {
  'use strict';
  // built-in texts: written in Indonesian and translated with the block the server puts in a page in another language
  let UI = {};
  try { const el = document.getElementById('rpx-ui'); if (el) UI = JSON.parse(el.textContent); } catch { UI = {}; }
  const T = (s, ...a) => (Object.prototype.hasOwnProperty.call(UI, s) ? UI[s] : s.split('||')[0]).replace(/%(\d)/g, (m, n) => (n < a.length ? String(a[n]) : m));
  let submitting = false;

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-confirm]');
    if (btn && !window.confirm(btn.getAttribute('data-confirm'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  // a code box with data-ctrl-enter (SQL Commands): Ctrl+Enter (or Cmd+Enter) presses its form's first submit button
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || !e.target.matches || !e.target.matches('textarea[data-ctrl-enter]')) return;
    const form = e.target.form;
    const btn = form && form.querySelector('button[type="submit"]');
    if (!btn) return;
    e.preventDefault();
    form.requestSubmit(btn);
  });

  document.addEventListener('submit', (e) => {
    if ((e.target.getAttribute('method') || 'get').toLowerCase() !== 'post') return;   // report search/filter forms are GET
    if (submitting) { e.preventDefault(); return; }
    submitting = true;
    // keep the clicked button enabled (its name/value is the REQUEST); just mark it busy
    const btn = e.submitter;
    if (btn && btn.classList.contains('r-btn')) btn.setAttribute('aria-busy', 'true');
  });
  // bfcache: page shown again via Back must accept submits again
  window.addEventListener('pageshow', () => {
    submitting = false;
    document.querySelectorAll('.r-btn[aria-busy="true"]').forEach((b) => b.removeAttribute('aria-busy'));
  });

  const shell = document.querySelector('.r-shell');
  const toggle = document.querySelector('[data-nav-toggle]');
  if (shell && toggle) {
    const mobile = window.matchMedia('(max-width: 1023px)');
    toggle.setAttribute('aria-expanded', String(!mobile.matches));
    toggle.addEventListener('click', () => {
      const open = mobile.matches ? shell.dataset.nav !== 'open' : shell.dataset.nav === 'collapsed';
      shell.dataset.nav = mobile.matches ? (open ? 'open' : '') : (open ? '' : 'collapsed');
      toggle.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && shell.dataset.nav === 'open') {
        shell.dataset.nav = '';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Modal pages. A link with data-dialog opens its page in a <dialog> with an iframe (?dialog=1).
  // The page inside talks back with postMessage: its height, "closed" (refresh me), "cancel", "redirect top".
  // Without JS the same links simply open the page.
  // ---------------------------------------------------------------------------
  const inDialog = document.body.classList.contains('r-in-dialog') && window.parent !== window;
  const post = (msg) => window.parent.postMessage(Object.assign({ rpx: true }, msg), window.location.origin);

  if (inDialog) {
    if (document.querySelector('[data-dialog-close]')) post({ type: 'close' });
    const top = document.querySelector('[data-top-redirect]');
    if (top) post({ type: 'top', url: top.getAttribute('data-top-redirect') });
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-dialog-cancel]')) { e.preventDefault(); post({ type: 'cancel' }); }
    });
    // Escape inside the iframe does not reach the parent's <dialog>: forward it
    document.addEventListener('keydown', (e) => {
      // a dialog of its own (popup LOV) handles its Escape
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) post({ type: 'cancel' });
    });
    const report = () => post({ type: 'height', height: document.documentElement.scrollHeight });
    window.addEventListener('load', report);
    if ('ResizeObserver' in window) new ResizeObserver(report).observe(document.body);
  } else {
    let dlg = null, opener = null;
    const close = () => { if (dlg && dlg.open) dlg.close(); };
    const ensure = () => {
      if (dlg) return dlg;
      dlg = document.createElement('dialog');
      dlg.className = 'r-dialog';
      dlg.setAttribute('aria-labelledby', 'r-dlg-title');
      dlg.innerHTML = '<div class="r-dialog__header"><h2 class="r-dialog__title" id="r-dlg-title"></h2>'
        + '<button type="button" class="r-btn r-btn--ghost r-btn--icon" aria-label="' + T('Tutup dialog') + '" data-dlg-x>'
        + '<svg class="r-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>'
        + '<iframe class="r-dialog__frame"></iframe>';
      dlg.querySelector('[data-dlg-x]').addEventListener('click', close);
      dlg.addEventListener('close', () => {
        const f = dlg.querySelector('iframe');
        f.src = 'about:blank';
        if (opener && document.contains(opener)) opener.focus();
      });
      document.body.appendChild(dlg);
      return dlg;
    };
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-dialog]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      opener = a;
      const d = ensure();
      d.className = 'r-dialog r-dialog--' + (a.getAttribute('data-dialog') || 'md');
      d.querySelector('#r-dlg-title').textContent = a.getAttribute('data-dialog-title') || a.textContent.trim();
      const f = d.querySelector('iframe');
      f.title = d.querySelector('#r-dlg-title').textContent;
      f.style.height = '';
      const url = new URL(a.href, window.location.href);
      url.searchParams.set('dialog', '1');
      f.src = url.href;
      d.showModal();
    });
    // refresh the main content (region refresh) without losing the shell
    const refresh = async () => {
      try {
        const res = await fetch(window.location.href, { credentials: 'same-origin' });
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const fresh = doc.querySelector('#main');
        const main = document.querySelector('#main');
        if (!res.ok || !fresh || !main) throw new Error('refresh');
        main.innerHTML = fresh.innerHTML;
        document.dispatchEvent(new Event('rpx:refreshed'));
        const status = main.querySelector('[role="status"]');
        (status || main.querySelector('h1')).setAttribute('tabindex', '-1');
        (status || main.querySelector('h1')).focus();
        return true;
      } catch { window.location.reload(); return false; }
    };
    window.addEventListener('message', (e) => {
      if (e.origin !== window.location.origin || !e.data || !e.data.rpx || !dlg) return;
      const f = dlg.querySelector('iframe');
      if (e.source !== f.contentWindow) return;
      if (e.data.type === 'height') f.style.height = Math.min(e.data.height + 2, window.innerHeight - 140) + 'px';
      else if (e.data.type === 'cancel') close();
      // a dialog closed by saving: the page is refreshed, then its "dialog closed" dynamic actions run
      else if (e.data.type === 'close') {
        opener = null;
        close();
        refresh().then((ok) => { if (ok) document.dispatchEvent(new Event('rpx:dialog-closed')); });
      }
      else if (e.data.type === 'top' && /^\/r\//.test(e.data.url)) window.location.href = e.data.url;
    });
  }

  // ---------------------------------------------------------------------------
  // Interactive reports: search, filter, sort and paging reload only the report region.
  // The server applies the command and redirects to the clean page URL; fetch follows that redirect.
  // ---------------------------------------------------------------------------
  let live = null;
  const announce = (text) => {
    if (!live) {
      live = document.createElement('p');
      live.className = 'r-sr-only';
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 50);
  };
  const irLoad = async (url, region, key) => {
    region.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      const fresh = doc.getElementById(region.id);
      if (!res.ok || !fresh) throw new Error('reload');
      region.replaceWith(fresh);
      document.dispatchEvent(new CustomEvent('rpx:after-refresh', { detail: { id: fresh.id, depth: 0 } }));
      const target = (key && fresh.querySelector('[data-ir-key="' + key + '"]')) || fresh.querySelector('[data-ir-key="search"]');
      if (target) target.focus();
      const st = fresh.querySelector('[data-ir-status]');
      if (st) announce(st.textContent);
    } catch { window.location.href = url; }
  };
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!f.matches('form[data-ir-form]')) return;
    const region = document.getElementById(f.getAttribute('data-ir-form'));
    if (!region) return;
    e.preventDefault();
    const url = new URL(f.getAttribute('action') || window.location.href, window.location.href);
    url.hash = '';
    const data = new FormData(f);
    for (const k of new Set(data.keys())) url.searchParams.delete(k);
    for (const [k, val] of data) url.searchParams.append(k, String(val));  // checkboxes repeat a name (Kolom)
    const details = region.querySelector('details.r-ir-filter');
    irLoad(url.href, region, f.getAttribute('data-ir-focus') || ((f.getAttribute('id') || '').endsWith('-f') ? 'chips' : 'search'));
    if (details) details.open = false;
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ir-link]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    const region = a.closest('[data-ir]');
    if (!region) return;
    e.preventDefault();
    irLoad(a.href, region, a.getAttribute('data-ir-key'));
  });

  // ---------------------------------------------------------------------------
  // Faceted search: ticking a value (or pressing Terapkan / Enter in a box) reloads the facets and the region they
  // filter, without reloading the page. The server applies the values and redirects to the clean page URL.
  // ---------------------------------------------------------------------------
  const facetLoad = async (url, fsId, targetId) => {
    const fs = document.getElementById(fsId);
    const target = document.getElementById(targetId);
    if (!fs) { window.location.href = url; return; }
    // where the keyboard was, to put it back on the same control in the new markup
    const a = document.activeElement;
    const was = a && fs.contains(a) ? { id: a.id, name: a.getAttribute('name'), value: a.value } : null;
    for (const el of [fs, target]) if (el) el.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (sessionEnded(res)) return;
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      const freshFs = doc.getElementById(fsId);
      const freshTarget = target ? doc.getElementById(targetId) : null;
      if (!res.ok || !freshFs || (target && !freshTarget)) throw new Error('reload');
      fs.replaceWith(freshFs);
      if (target) target.replaceWith(freshTarget);
      document.dispatchEvent(new Event('rpx:region-replaced'));
      if (target) document.dispatchEvent(new CustomEvent('rpx:after-refresh', { detail: { id: targetId, depth: 0 } }));
      // a value by its name and value (the list may have changed order), any other control by its id
      let back = was && was.name ? [...freshFs.querySelectorAll('input[data-facet]')].find(x => x.getAttribute('name') === was.name && x.value === was.value) || null : null;
      if (!back && was && was.id) back = document.getElementById(was.id);
      const to = back || freshFs.querySelector('[data-facets-status]');
      if (to) { if (!back) to.setAttribute('tabindex', '-1'); to.focus(); }
      const st = freshFs.querySelector('[data-facets-status]');
      if (st) announce(st.textContent);
    } catch { window.location.href = url; }
  };
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!f.matches('form[data-facets]')) return;
    e.preventDefault();
    const url = new URL(f.getAttribute('action') || window.location.href, window.location.href);
    url.hash = '';
    for (const [k, val] of new FormData(f)) url.searchParams.append(k, String(val));
    facetLoad(url.href, f.getAttribute('data-facets'), f.getAttribute('data-facets-target'));
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('input[data-facet]')) return;
    const f = el.form;
    if (!f || !f.matches('form[data-facets]')) return;
    // a fixed range replaces what was typed in the from/to boxes of the same facet
    if (el.type === 'radio') for (const m of document.querySelectorAll('input[data-facet-manual]')) if (m.getAttribute('data-facet-manual') === el.getAttribute('data-facet')) m.value = '';
    if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-facets-link]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    const fs = a.closest('section.r-region');
    const form = fs && document.querySelector('form[data-facets="' + fs.id + '"]');
    if (!form) return;
    e.preventDefault();
    facetLoad(a.href, fs.id, form.getAttribute('data-facets-target'));
  });

  // ---------------------------------------------------------------------------
  // Items. Cascading lists: when a parent item changes, the server re-renders the child field
  // (GET .../field/:item with the parents' current values) and the child's value is cleared.
  // Popup LOV: a search dialog over GET .../lov/:item?q=&p=; it stores the return value and shows the display value.
  // ---------------------------------------------------------------------------
  // the session ended: reload, and the server sends the user to the login page (and back here afterwards)
  const sessionEnded = (res) => { if (res.status === 401) { window.location.reload(); return true; } return false; };
  const parentParams = (scope, names, url) => {
    const form = scope.closest('form');
    const fd = form ? new FormData(form) : null;
    for (const n of names) {
      const vals = fd ? fd.getAll(n).map(String) : [];
      if (vals.length) url.searchParams.set(n, vals.join(':'));
      else url.searchParams.delete(n);
    }
  };
  const labelText = (el) => {
    const l = el && el.querySelector('.r-label');
    return l ? l.textContent.replace('*', '').trim() : '';
  };
  const cascadeFrom = (name, scope) => {
    const root = scope.closest('form') || document;
    root.querySelectorAll('[data-cascade]').forEach((f) => {
      if (f.getAttribute('data-cascade').split(' ').includes(name)) refreshField(f);
    });
  };
  const refreshField = async (field) => {
    const url = new URL(field.getAttribute('data-cascade-url'), window.location.href);
    parentParams(field, field.getAttribute('data-cascade').split(' '), url);
    field.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (sessionEnded(res)) return;
      if (!res.ok) throw new Error('cascade');
      const fresh = new DOMParser().parseFromString(await res.text(), 'text/html').body.firstElementChild;
      if (!fresh || !document.contains(field)) throw new Error('cascade');
      field.replaceWith(fresh);
      document.dispatchEvent(new CustomEvent('rpx:field-replaced', { detail: fresh.getAttribute('data-item') }));
      announce(T('Pilihan %0 diperbarui.', labelText(fresh)));
      cascadeFrom(fresh.getAttribute('data-item'), fresh);   // its value is now empty: its own children follow
    } catch {
      field.removeAttribute('aria-busy');
      announce(T('Pilihan %0 gagal dimuat ulang.', labelText(field)));
    }
  };
  document.addEventListener('change', (e) => {
    if (e.target.name) cascadeFrom(e.target.name, e.target);
  });

  const X_SVG = '<svg class="r-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  let lov = null;
  const setActive = (opts, i) => {
    opts.forEach((o, n) => o.setAttribute('aria-selected', String(n === i)));
    lov.q.setAttribute('aria-activedescendant', opts[i].id);
    opts[i].scrollIntoView({ block: 'nearest' });
  };
  const lovPick = (opt) => {
    const g = lov.group;
    const hidden = g.querySelector('input[type="hidden"]');
    hidden.value = opt.getAttribute('data-return');
    g.querySelector('[data-lov-display]').value = opt.getAttribute('data-display');
    const clear = g.querySelector('[data-lov-clear]');
    if (clear) clear.hidden = false;
    lov.dlg.close();
    hidden.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const lovFetch = async (page) => {
    const seq = ++lov.seq;
    const url = new URL(lov.group.getAttribute('data-popup-lov'), window.location.href);
    url.searchParams.set('q', lov.q.value.trim());
    url.searchParams.set('p', String(page));
    const parents = lov.group.getAttribute('data-lov-parents');
    if (parents) parentParams(lov.group, parents.split(' '), url);
    lov.results.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      const text = await res.text();
      if (seq !== lov.seq) return;                     // a newer search is under way
      if (sessionEnded(res)) return;
      if (!res.ok) throw new Error('lov');
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const list = lov.results.querySelector('[role="listbox"]');
      const freshList = doc.querySelector('[role="listbox"]');
      if (page > 1 && list && freshList) {
        list.append(...freshList.children);
        lov.results.querySelectorAll('[data-lov-page], [data-lov-status]').forEach((n) => n.remove());
        doc.querySelectorAll('[data-lov-page], [data-lov-status]').forEach((n) => lov.results.append(n));
      } else {
        lov.results.replaceChildren(...doc.body.childNodes);
        lov.q.removeAttribute('aria-activedescendant');
      }
      const st = lov.results.querySelector('[data-lov-status]');
      if (st) announce(st.textContent);
    } catch {
      if (seq === lov.seq) lov.results.textContent = T('Daftar pilihan gagal dimuat. Coba lagi.');
    } finally {
      if (seq === lov.seq) lov.results.removeAttribute('aria-busy');
    }
  };
  const lovDialog = () => {
    if (lov) return lov;
    const dlg = document.createElement('dialog');
    dlg.className = 'r-dialog r-dialog--sm r-lov-dialog';
    dlg.setAttribute('aria-labelledby', 'r-lov-title');
    dlg.innerHTML = '<div class="r-dialog__header"><h2 class="r-dialog__title" id="r-lov-title"></h2>'
      + '<button type="button" class="r-btn r-btn--ghost r-btn--icon" aria-label="' + T('Tutup') + '" data-lov-x>' + X_SVG + '</button></div>'
      + '<div class="r-dialog__body"><label class="r-label" for="r-lov-q">' + T('Cari') + '</label>'
      + '<input type="search" class="r-input" id="r-lov-q" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="r-lov-list">'
      + '<div data-lov-results></div></div>';
    document.body.appendChild(dlg);
    lov = { dlg, q: dlg.querySelector('#r-lov-q'), results: dlg.querySelector('[data-lov-results]'), group: null, timer: 0, seq: 0 };
    dlg.querySelector('[data-lov-x]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      clearTimeout(lov.timer);
      if (lov.group && document.contains(lov.group)) lov.group.querySelector('[data-lov-display]').focus();
    });
    lov.q.addEventListener('input', () => { clearTimeout(lov.timer); lov.timer = setTimeout(() => lovFetch(1), 250); });
    lov.q.addEventListener('keydown', (e) => {
      const opts = [...lov.results.querySelectorAll('[role="option"]')];
      const cur = opts.findIndex((o) => o.getAttribute('aria-selected') === 'true');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (opts.length) setActive(opts, e.key === 'ArrowDown' ? Math.min(cur + 1, opts.length - 1) : Math.max(cur - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (cur >= 0) lovPick(opts[cur]);
        else if (opts.length === 1) lovPick(opts[0]);
      }
    });
    lov.results.addEventListener('click', (e) => {
      const o = e.target.closest('[role="option"]');
      if (o) { lovPick(o); return; }
      const more = e.target.closest('[data-lov-page]');
      if (more) lovFetch(Number(more.getAttribute('data-lov-page')));
    });
    return lov;
  };
  const lovOpen = (g) => {
    const l = lovDialog();
    l.group = g;
    l.dlg.querySelector('#r-lov-title').textContent = g.getAttribute('data-lov-title');
    l.q.value = '';
    l.results.replaceChildren();
    l.dlg.showModal();
    l.q.focus();
    lovFetch(1);
  };
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-popup-lov]');
    if (!g) return;
    const clear = e.target.closest('[data-lov-clear]');
    if (clear) {
      const hidden = g.querySelector('input[type="hidden"]');
      hidden.value = '';
      g.querySelector('[data-lov-display]').value = '';
      clear.hidden = true;
      g.querySelector('[data-lov-display]').focus();
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (e.target.closest('[data-lov-open], [data-lov-display]')) {
      lovOpen(g);
    }
  });
  document.addEventListener('keydown', (e) => {
    const d = e.target.closest && e.target.closest('[data-lov-display]');
    if (d && (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === ' ')) {
      e.preventDefault();
      lovOpen(d.closest('[data-popup-lov]'));
    }
  });

  // Formatted entry fields (data-format): numbers are typed and shown as read in id-ID ("7.250.000", "1.234,5"),
  // dates as "13-12-2026". On leaving the field the value is tidied; the server reads the same shapes.
  const idNumberParse = (v) => {
    const s = v.trim().replace(/\s/g, '');
    if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return s.replace(/\./g, '').replace(',', '.');
    if (/^[+-]?\d+,\d+$/.test(s)) return s.replace(',', '.');
    return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s) ? s : null;
  };
  const idNumberShow = (v) => {
    const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(v);
    if (!m) return v;
    const int = m[2].replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, '.');
    return (m[1] === '-' ? '-' : '') + int + (m[3] ? ',' + m[3] : '');
  };
  const tidyFormatted = (el) => {
    const f = el.dataset.format;
    if (!el.value.trim()) return;
    if (f === 'number' || f === 'integer') {
      const n = idNumberParse(el.value);
      if (n !== null) el.value = idNumberShow(n);
    } else if (f === 'date' || f === 'datetime') {
      // "13122026" or "13/12/2026" -> "13-12-2026"
      const m = /^(\d{1,2})[-/. ]?(\d{1,2})[-/. ]?(\d{4})(?:[ T]?(\d{1,2}):?(\d{2}))?$/.exec(el.value.trim());
      if (m) el.value = m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') + '-' + m[3] + (m[4] !== undefined && f === 'datetime' ? ' ' + m[4].padStart(2, '0') + ':' + m[5] : '');
    }
  };
  document.addEventListener('focusout', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.dataset.format) tidyFormatted(e.target);
  });
  // typing a date: the dashes come by themselves after day and month (not when deleting)
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || !/^date/.test(el.dataset.format || '') || (e.inputType || '').startsWith('delete')) return;
    if (/^\d{2}$/.test(el.value) || /^\d{2}-\d{2}$/.test(el.value)) el.value += '-';
  });

  // builder import: a chosen (or dropped) YAML file is read into the spec textarea; the form itself stays urlencoded
  const specText = (form) => form && form.querySelector('textarea[name="spec"]');
  const loadSpecFile = (form, file) => {
    if (!file) return;
    const help = form.querySelector('#spec-file-help');
    if (file.size > 900 * 1024) { if (help) help.textContent = `${file.name} terlalu besar (maksimal 900 KB).`; return; }
    const r = new FileReader();
    r.onload = () => {
      specText(form).value = String(r.result);
      if (help) help.textContent = `${file.name} dimuat (${(file.size / 1024).toFixed(1)} KB). Periksa lalu tekan Impor.`;
    };
    r.readAsText(file);
  };
  document.addEventListener('change', (e) => {
    if (e.target.matches && e.target.matches('[data-spec-file]')) loadSpecFile(e.target.closest('form'), e.target.files[0]);
  });
  for (const drop of document.querySelectorAll('[data-spec-drop]')) {
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.setAttribute('data-dragover', ''); });
    drop.addEventListener('dragleave', () => drop.removeAttribute('data-dragover'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.removeAttribute('data-dragover');
      loadSpecFile(drop.closest('form'), e.dataTransfer.files[0]);
    });
  }

  // create-app wizard: the alias follows the name until it is edited by hand; another schema reloads its table list
  for (const alias of document.querySelectorAll('[data-alias-from]')) {
    const src = document.getElementById(alias.getAttribute('data-alias-from'));
    if (!src) continue;
    const slug = (v) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+$/, '').slice(0, 60);
    let manual = alias.value !== '' && alias.value !== slug(src.value);
    alias.addEventListener('input', () => { manual = alias.value !== ''; });
    src.addEventListener('input', () => { if (!manual) alias.value = slug(src.value); });
  }
  for (const sel of document.querySelectorAll('select[data-reload-tables]')) {
    sel.addEventListener('change', () => {
      const form = sel.form;
      const q = new URLSearchParams();
      for (const k of ['name', 'alias', 'schema', 'group']) if (form.elements[k] && form.elements[k].value) q.set(k, form.elements[k].value);
      location.assign(`${form.getAttribute('action')}?${q}`);
    });
  }

  // create-page wizard: show only the fields that apply to the chosen page kind and data source
  for (const form of document.querySelectorAll('form[data-page-wizard]')) {
    const sync = () => {
      const kind = (form.querySelector('input[name="kind"]:checked') || {}).value;
      // the table/SQL choice only counts for the kinds that offer it (its group says which: report, cards)
      const choice = form.querySelector('[data-source-choice]');
      const offersSource = !!choice && choice.getAttribute('data-show-for').split(' ').includes(kind);
      const source = offersSource ? (form.querySelector('input[name="source"]:checked') || {}).value : 'table';
      // detail table: only tables with a foreign key to the chosen table (the server checks the same)
      const table = (form.querySelector('select[name="table"]') || {}).value || '';
      const detail = form.querySelector('select[name="detail"]');
      if (detail) {
        for (const o of detail.options) if (o.value) o.hidden = o.disabled = !(o.getAttribute('data-refs') || '').split(' ').includes(table);
        if (detail.selectedOptions[0] && detail.selectedOptions[0].disabled) detail.value = '';
      }
      for (const el of form.querySelectorAll('[data-show-for]')) {
        let show = el.getAttribute('data-show-for').split(' ').includes(kind);
        const src = el.getAttribute('data-show-source');
        if (show && src) show = src === source;
        el.hidden = !show;
      }
    };
    form.addEventListener('change', (e) => { if (['kind', 'source', 'table'].includes(e.target.name)) sync(); });
    sync();
  }

  // page designer, dynamic action form: show only the fields that apply to the chosen event, condition and action types
  // (without script everything is shown; the server drops what does not apply)
  for (const box of document.querySelectorAll('[data-da-form]')) {
    const has = (el, attr, v) => el.getAttribute(attr).split(' ').includes(v);
    const sync = () => {
      const ev = (box.querySelector('[data-da-event]') || {}).value;
      const cond = (box.querySelector('[data-da-cond]') || {}).value || '';
      box.querySelectorAll('[data-da-event-for]').forEach((el) => { el.hidden = !has(el, 'data-da-event-for', ev); });
      box.querySelectorAll('[data-da-cond-for]').forEach((el) => { el.hidden = !has(el, 'data-da-cond-for', cond); });
      box.querySelectorAll('[data-da-when-cond]').forEach((el) => { el.hidden = !cond; });
      box.querySelectorAll('[data-da-row]').forEach((row) => {
        const type = (row.querySelector('[data-da-type]') || {}).value;
        row.querySelectorAll('[data-da-for]').forEach((el) => { el.hidden = !has(el, 'data-da-for', type); });
      });
    };
    box.addEventListener('change', (e) => { if (e.target.matches('[data-da-event], [data-da-cond], [data-da-type]')) sync(); });
    sync();
  }

  // page designer: choosing another page in the picker opens it; the button is only for browsers without script
  for (const sel of document.querySelectorAll('select[data-autosubmit]')) {
    const fallback = sel.form && sel.form.querySelector('[data-autosubmit-fallback]');
    if (fallback) fallback.hidden = true;
    sel.addEventListener('change', () => sel.form.submit());
  }

  // Keep the session alive while the user is working in this page (typing in a long form), so that the idle timeout
  // counts from the last activity instead of the last page load. A tab that is merely open still idles out.
  const scope = location.pathname.match(/^\/builder(?=\/|$)|^\/r\/[^/]+\/[^/]+/);
  if (scope && !/\/login$/.test(location.pathname)) {
    let active = false;
    const mark = () => { active = true; };
    for (const ev of ['keydown', 'pointerdown', 'input']) document.addEventListener(ev, mark, { capture: true, passive: true });
    const timer = setInterval(() => {
      if (!active) return;
      active = false;
      fetch(`${scope[0]}/keepalive`, { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => { if (r.status === 401) clearInterval(timer); })   // the session is gone: stop asking
        .catch(() => {});                                               // offline: try again next time
    }, 5 * 60 * 1000);
  }

  // ---------------------------------------------------------------------------
  // Dynamic actions. The server renders the page's definitions as JSON (<script type="application/json" id="rpx-da">);
  // here they react to change / key release / click and run their actions in order. Showing, hiding, enabling and
  // disabling are convenience only: the server's conditions, read_only and authorization still decide what is saved.
  // ---------------------------------------------------------------------------
  let das = [];
  const readDas = () => {
    const el = document.getElementById('rpx-da');
    try { das = el ? JSON.parse(el.textContent) : []; } catch { das = []; }
  };
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&'));
  const controls = (name) => [...document.getElementsByName(name)].filter((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName));
  // the value as the server would get it: radio = the chosen one, checkbox group = chosen values joined with ":"
  const daGet = (name) => {
    const els = controls(name);
    if (!els.length) {
      const shown = document.getElementById(name);
      return shown ? shown.textContent.trim() : '';
    }
    const first = els[0];
    if (first.type === 'radio') return (els.find((e) => e.checked) || { value: '' }).value;
    if (first.type === 'checkbox') {
      if (first.hasAttribute('data-off-value')) return first.checked ? first.value : first.getAttribute('data-off-value');
      return els.filter((e) => e.checked).map((e) => e.value).join(':');
    }
    return first.value;
  };
  let depth = 0;
  const changed = (el) => {
    if (depth > 8) return;                     // a chain of set_value actions that feeds itself stops here
    depth++;
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } finally { depth--; }
  };
  const daSet = (name, val) => {
    const els = controls(name);
    if (!els.length) return;
    const first = els[0];
    if (first.type === 'radio') els.forEach((e) => { e.checked = e.value === val; });
    else if (first.type === 'checkbox' && first.hasAttribute('data-off-value')) first.checked = val === first.value;
    else if (first.type === 'checkbox') {
      const chosen = new Set(val ? val.split(':') : []);
      els.forEach((e) => { e.checked = chosen.has(e.value); });
    } else first.value = val;
    changed(first);
  };
  const holds = (w) => {
    if (!w) return true;
    const [kind, arg] = Object.entries(w)[0];
    const v = daGet(typeof arg === 'string' ? arg : arg.item);
    switch (kind) {
      case 'item_equals': return v === arg.value;
      case 'item_not_equals': return v !== arg.value;
      case 'item_in': return arg.values.includes(v);
      case 'item_not_in': return !arg.values.includes(v);
      case 'item_null': return v === '';
      case 'item_not_null': return v !== '';
      default: return false;
    }
  };
  const targets = (a) => [
    ...(a.items || []).map((n) => document.querySelector('[data-item="' + esc(n) + '"]')),
    ...(a.regions || []).map((id) => document.getElementById(id)),
    ...(a.buttons || []).flatMap((n) => [...document.querySelectorAll('[data-button="' + esc(n) + '"]')]),
  ].filter(Boolean);
  const setDisabled = (el, off) => {
    const ctls = el.matches('[data-button]') ? [el] : [...el.querySelectorAll('input, select, textarea, button')];
    for (const c of ctls) {
      if (c.tagName === 'A') {
        if (off) c.setAttribute('aria-disabled', 'true'); else c.removeAttribute('aria-disabled');
      } else c.disabled = off;
      if (off) c.setAttribute('data-da-disabled', ''); else c.removeAttribute('data-da-disabled');
    }
  };
  // depth: how deep in a chain of dynamic actions this refresh is (an after_refresh action that refreshes stops at 8)
  const refreshRegion = async (id, depth) => {
    const region = document.getElementById(id);
    if (!region) return;
    region.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(window.location.href, { credentials: 'same-origin' });
      if (sessionEnded(res)) return;
      const fresh = new DOMParser().parseFromString(await res.text(), 'text/html').getElementById(id);
      if (!res.ok || !fresh || !document.contains(region)) throw new Error('refresh');
      region.replaceWith(fresh);
      document.dispatchEvent(new Event('rpx:region-replaced'));
      document.dispatchEvent(new CustomEvent('rpx:after-refresh', { detail: { id, depth: depth || 0 } }));
    } catch {
      region.removeAttribute('aria-busy');
      announce(T('Region gagal dimuat ulang.'));
    }
  };
  // a message for a failed server call, shown at the top of the form (replaced by the next call)
  const daError = (form, text) => {
    const old = document.getElementById('rpx-da-error');
    if (old) old.remove();
    const where = form || document.getElementById('main');
    if (!text || !where) return;
    const box = document.createElement('div');
    box.id = 'rpx-da-error';
    box.className = 'r-alert r-alert--danger';
    box.setAttribute('role', 'alert');
    const body = document.createElement('div');
    body.className = 'r-alert__body';
    const title = document.createElement('p');
    title.className = 'r-alert__title';
    title.textContent = T('Aksi tidak berhasil.');
    const detail = document.createElement('p');
    detail.textContent = text;
    body.append(title, detail);
    box.append(body);
    where.prepend(box);
  };
  /**
   * Send items to submit to the server and, for execute_server_code, run the action's code there (the code
   * never leaves the server: the request only names the dynamic action and the action's position).
   * Returns false when the remaining actions must not run.
   */
  const callServer = async (da, index, a, from) => {
    const form = (from && from.closest('form[method="post"]')) || document.querySelector('form[method="post"]');
    if (!form) return false;
    const fields = new URLSearchParams();
    for (const k of ['__csrf', '__ps']) {
      const el = form.querySelector('input[type="hidden"][name="' + k + '"]');
      if (el) fields.set(k, el.value);
    }
    // protected hidden items are part of the signed form state, so they travel with every call
    form.querySelectorAll('input[type="hidden"]').forEach((el) => { if (/^P\d+_/.test(el.name)) fields.set(el.name, el.value); });
    fields.set('da', da.name);
    fields.set('a', String(index));
    for (const n of a.items_to_submit || []) fields.set(n, daGet(n));
    const url = new URL(form.getAttribute('action'), window.location.href);
    url.pathname += '/da';
    url.search = '';
    let res;
    let data = {};
    form.setAttribute('aria-busy', 'true');
    try {
      res = await fetch(url, { method: 'POST', credentials: 'same-origin', body: fields,
        headers: { Accept: 'application/json' } });
      if (sessionEnded(res)) return false;
      data = await res.json().catch(() => ({}));
    } catch {
      res = null;
    } finally {
      form.removeAttribute('aria-busy');
    }
    if (!res || !res.ok) {
      daError(form, data.error || T('Server tidak dapat dihubungi. Coba lagi.'));
      // what the items to return still show belongs to an earlier call, not to what is on screen now: clear it
      for (const n of a.items_to_return || []) {
        if (controls(n).length) daSet(n, '');
        else {
          const shown = document.getElementById(n);
          if (shown && shown.classList.contains('r-display')) shown.textContent = '';
        }
      }
      return false;
    }
    daError(form, null);
    for (const [n, v] of Object.entries(data.items || {})) {
      if (controls(n).length) daSet(n, v === null ? '' : v);
      else {
        const shown = document.getElementById(n);
        if (shown && shown.classList.contains('r-display')) shown.textContent = (data.shown || {})[n] ?? (v || '');
      }
    }
    return true;
  };
  const submitPage = (request, from) => {
    const form = (from && from.closest('form[method="post"]')) || document.querySelector('form[method="post"]');
    if (!form) return;
    let req = form.querySelector('input[type="hidden"][name="REQUEST"]');
    if (!req) {
      req = document.createElement('input');
      req.type = 'hidden';
      req.name = 'REQUEST';
      form.appendChild(req);
    }
    req.value = request;
    form.requestSubmit();
  };
  // functions of the application's JavaScript file (rpx.define), called by execute_javascript actions
  const jsFns = new Map();
  const MAX_DEPTH = 8;
  /** custom event: its dynamic actions run in page order; data reaches their JavaScript functions as ctx.data */
  const fireCustom = async (name, from, depth, data) => {
    if (depth > MAX_DEPTH) return;
    for (const da of das) if (da.event === 'custom' && da.custom_event === name) await runDa(da, from, null, depth, data);
  };
  /** what a function of the application gets: the dynamic action, its targets, and the same helpers as window.rpx */
  const jsContext = (da, a, from, depth, data) => ({
    name: da.name, event: da.event, element: from || null, items: (a.items || []).slice(), regions: (a.regions || []).slice(),
    data: data === undefined ? null : data,
    get: daGet, set: daSet, announce,
    refresh: (id) => refreshRegion(id, depth + 1),
    trigger: (name, d) => fireCustom(name, from, depth + 1, d),
  });
  const runJs = async (da, a, from, depth, data) => {
    const form = (from && from.closest('form[method="post"]')) || document.querySelector('form[method="post"]');
    const fn = jsFns.get(a.function);
    if (!fn) { daError(form, T('Fungsi JavaScript "%0" tidak ada di file JavaScript aplikasi.', a.function)); return false; }
    try {
      const r = await fn(jsContext(da, a, from, depth, data));
      daError(form, null);
      return r !== false;                       // false: the remaining actions do not run (like a declined confirm)
    } catch (err) {
      if (window.console) console.error(err);
      daError(form, T('Fungsi JavaScript "%0" gagal: %1', a.function, (err && err.message) || String(err)));
      return false;
    }
  };
  /** Run the actions of the branch that applies; `only` limits which ones (page load). Stops at a declined confirm. */
  const runDa = async (da, from, only, depth, data) => {
    depth = depth || 0;
    if (depth > MAX_DEPTH) return;              // dynamic actions that keep raising each other stop here
    const yes = holds(da.when);
    const list = yes ? da.actions : da.else;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const index = yes ? i : da.actions.length + i;     // position in actions + else, as the server counts
      if (only && !only(a)) continue;
      switch (a.action) {
        case 'show': case 'hide': targets(a).forEach((el) => { el.hidden = a.action === 'hide'; }); break;
        case 'enable': case 'disable': targets(a).forEach((el) => setDisabled(el, a.action === 'disable')); break;
        case 'set_value': (a.items || []).forEach((n) => daSet(n, a.from_item !== undefined ? daGet(a.from_item) : a.value)); break;
        case 'clear': (a.items || []).forEach((n) => daSet(n, '')); break;
        case 'refresh':
          if (a.items_to_submit && !(await callServer(da, index, a, from))) return;
          await Promise.all((a.regions || []).map((id) => refreshRegion(id, depth + 1)));
          break;
        case 'trigger_event': await fireCustom(a.custom_event, from, depth + 1, data); break;
        case 'execute_javascript': if (!(await runJs(da, a, from, depth, data))) return; break;
        case 'execute_server_code': if (!(await callServer(da, index, a, from))) return; break;
        case 'confirm': if (!window.confirm(a.message)) return; break;
        case 'alert': window.alert(a.message); break;
        case 'focus': {
          // the chosen radio (or the first one), otherwise the field itself; nothing when it is hidden or disabled
          const els = controls((a.items || [])[0] || '').filter((e) => !e.disabled && e.type !== 'hidden' && e.offsetParent !== null);
          const target = els.find((e) => e.checked) || els[0];
          if (target) target.focus();
          break;
        }
        case 'submit_page': submitPage(a.request, from); return;
        default: break;
      }
    }
  };
  const STATE = ['show', 'hide', 'enable', 'disable'];
  // page load: page_load actions, plus the "on_load" actions of the others so the page starts in the right state
  const runLoad = (stateOnly) => {
    for (const da of das) {
      if (da.event === 'page_load' && !stateOnly) runDa(da, null, null);
      else runDa(da, null, (a) => a.on_load && (!stateOnly || STATE.includes(a.action)));
    }
  };
  const onItem = (event, e) => {
    const name = e.target && e.target.name;
    if (!name) return;
    for (const da of das) if (da.event === event && (da.items || []).includes(name)) runDa(da, e.target, null);
  };
  document.addEventListener('change', (e) => onItem('change', e));
  document.addEventListener('keyup', (e) => onItem('key_release', e));
  // focus within a radio or checkbox group does not count as the item getting or losing focus
  const sameItem = (e) => e.relatedTarget && e.target.name && e.relatedTarget.name === e.target.name;
  document.addEventListener('focusin', (e) => { if (!sameItem(e)) onItem('get_focus', e); });
  document.addEventListener('focusout', (e) => { if (!sameItem(e)) onItem('lose_focus', e); });
  document.addEventListener('rpx:after-refresh', (e) => {
    const { id, depth } = e.detail || {};
    for (const da of das) if (da.event === 'after_refresh' && (da.regions || []).includes(id)) runDa(da, document.getElementById(id), null, (depth || 0) + 1, { region: id });
  });
  document.addEventListener('rpx:dialog-closed', () => { for (const da of das) if (da.event === 'dialog_closed') runDa(da, null, null); });
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-da-disabled]');
    if (link) { e.preventDefault(); return; }
    const btn = e.target.closest('button[type="button"][data-button]');
    if (!btn) return;
    for (const da of das) if (da.event === 'click' && da.button === btn.getAttribute('data-button')) runDa(da, btn, null);
  });
  // disabled fields are not posted by the browser; post them anyway so a disabled field keeps its value
  document.addEventListener('submit', (e) => {
    if (e.defaultPrevented || (e.target.getAttribute('method') || 'get').toLowerCase() !== 'post') return;
    e.target.querySelectorAll('input[data-da-disabled], select[data-da-disabled], textarea[data-da-disabled]').forEach((c) => { c.disabled = false; });
  });
  document.addEventListener('rpx:refreshed', () => { readDas(); runLoad(false); });
  document.addEventListener('rpx:field-replaced', () => runLoad(true));
  // what the application's JavaScript file (loaded after this one) can use
  window.rpx = Object.freeze({
    /** rpx.define('hitung_total', (ctx) => { ... }): a function for execute_javascript actions */
    define: (name, fn) => {
      if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name) || typeof fn !== 'function') {
        throw new TypeError('rpx.define(name, function): name like hitung_total');
      }
      jsFns.set(name, fn);
    },
    /** raise a custom event: its dynamic actions run, data reaches their functions as ctx.data */
    trigger: (name, data) => fireCustom(String(name), null, 0, data),
    get: daGet, set: daSet, announce,
    refresh: (id) => refreshRegion(id, 0),
  });
  // page load actions run once the application's JavaScript file (deferred, after this one) has registered its functions
  const startDas = () => { readDas(); runLoad(false); };
  if (document.readyState === 'complete') startDas();
  else document.addEventListener('DOMContentLoaded', startDas, { once: true });

  // ---------------------------------------------------------------------------
  // Interactive grid: the server renders a read-only table; here it becomes an editable grid (ARIA grid pattern).
  // Navigation mode: arrows, Home/End (Ctrl = first/last row) move between cells, one cell is the tab stop.
  // Edit mode: Enter/F2, a double click or typing starts it; Enter keeps, Esc cancels, Tab keeps and moves on.
  // All changes are sent together on Simpan; the server checks every value and saves in one transaction.
  // ---------------------------------------------------------------------------
  const grids = new Map();
  const gridShown = (col, v) => {
    if (v === undefined || v === null || v === '') return '';
    if (col.edit === 'select') { const o = (col.options || []).find((x) => x[0] === v); return o ? o[1] : v; }
    if (col.edit === 'switch') return v === 'Y' ? T('Ya') : T('Tidak');
    if (col.edit === 'date') { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); return m ? m[3] + '-' + m[2] + '-' + m[1] : v; }
    if (col.edit === 'datetime') { const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/.exec(v); return m ? m[3] + '-' + m[2] + '-' + m[1] + ' ' + m[4] : v; }
    if ((col.format === 'number' || col.format === 'integer') && /^-?\d+(\.\d+)?$/.test(v)) {
      return new Intl.NumberFormat('id-ID', { maximumFractionDigits: col.format === 'number' ? 2 : 0 }).format(Number(v));
    }
    return v;
  };
  const gridOf = (el) => grids.get(el.closest('[data-grid]'));
  const gridCells = (tr) => [...tr.cells];
  const gridRows = (g) => [...g.table.tBodies[0].rows];
  const rowLabel = (g, tr) => {
    if (tr.dataset.new) return T('baru %0', tr.dataset.new.slice(1));
    const pk = [...g.cols.values()].find((c) => c.pk);
    const cell = pk && tr.querySelector('td[data-col="' + pk.name + '"]');
    return cell ? cell.textContent.trim() : String(gridRows(g).indexOf(tr) + 1);
  };
  const focusTarget = (td) => td.querySelector('button, a') || td;
  // a cell is edited when its column is, and the row is new or the user may change existing rows
  const canEdit = (g, td) => {
    const col = td && g.cols.get(td.dataset.col);
    return !!(col && col.edit && !td.parentElement.dataset.deleted && (td.parentElement.dataset.new || g.ops.update));
  };
  const gridActive = (g, td, focus) => {
    if (!td) return;
    if (g.active && g.active !== td) focusTarget(g.active).tabIndex = -1;
    g.active = td;
    focusTarget(td).tabIndex = 0;
    if (focus) focusTarget(td).focus();
  };
  const gridDirty = (g) => gridRows(g).some((tr) => tr.dataset.new || tr.dataset.deleted || tr.querySelector('.r-grid__cell--changed'));
  const updateDirty = (g) => {
    g.root.querySelector('[data-grid-save]').disabled = !gridDirty(g);
  };
  const markCell = (g, td) => {
    const tr = td.parentElement;
    const changed = tr.dataset.new ? td.dataset.value !== '' : td.dataset.value !== td.dataset.orig;
    td.classList.toggle('r-grid__cell--changed', changed);
    updateDirty(g);
  };
  const clearCellProblem = (td) => {
    td.removeAttribute('aria-invalid');
    td.classList.remove('r-grid__cell--error');
    const m = td.querySelector('.r-grid__msg');
    if (m) m.remove();
    td.removeAttribute('aria-describedby');
  };
  const showCell = (g, td) => {
    const col = g.cols.get(td.dataset.col);
    const tr = td.parentElement;
    if (col.pk && tr.dataset.new) { td.textContent = T('(baru)'); return; }
    td.textContent = gridShown(col, td.dataset.value);
  };
  const prepRow = (g, tr) => {
    for (const td of gridCells(tr)) {
      td.tabIndex = -1;
      if (!td.dataset.col) continue;
      td.dataset.orig = td.dataset.value || '';
      if (td.dataset.value === undefined) td.dataset.value = '';
      if (!canEdit(g, td)) td.setAttribute('aria-readonly', 'true');
    }
    const act = tr.cells[tr.cells.length - 1];
    act.textContent = '';
    // a master row's link to its details is a cell of its own: one tab stop, like a cell
    for (const a of tr.querySelectorAll('.r-grid__detail a, .r-cell-link')) a.tabIndex = -1;
    // existing rows get Hapus only when the user may delete; a new row can always be thrown away
    if (!tr.dataset.new && !g.ops.delete) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'r-btn r-btn--sm r-btn--ghost';
    b.setAttribute('data-grid-delete', '');
    b.tabIndex = -1;
    b.textContent = T('Hapus');
    b.setAttribute('aria-label', T('Hapus baris %0', rowLabel(g, tr)));
    act.appendChild(b);
  };
  const initGrids = () => {
    for (const [root] of grids) if (!document.contains(root)) grids.delete(root);
    for (const root of document.querySelectorAll('[data-grid]:not([data-grid-ready])')) {
      const metaEl = root.querySelector('[data-grid-meta]');
      const table = root.querySelector('[data-grid-table]');
      if (!metaEl || !table) continue;
      let meta;
      try { meta = JSON.parse(metaEl.textContent); } catch { continue; }
      root.setAttribute('data-grid-ready', '');
      const ops = meta.ops || { insert: true, update: true, delete: true };
      const g = { root, table, cols: new Map(meta.columns.map((c) => [c.name, c])), ops, master: meta.master, active: null, editing: null, seq: 0 };
      grids.set(root, g);
      table.setAttribute('role', 'grid');
      const wrap = table.closest('.r-table-wrap');
      if (wrap) { wrap.removeAttribute('tabindex'); wrap.removeAttribute('role'); wrap.removeAttribute('aria-label'); }
      root.querySelector('[data-grid-edit-tools]').hidden = false;
      gridRows(g).forEach((tr) => prepRow(g, tr));
      const first = table.tBodies[0].querySelector('td');
      if (first) gridActive(g, first, false);
      updateDirty(g);
    }
  };
  const startEdit = (g, td, typed) => {
    const col = g.cols.get(td.dataset.col);
    if (!canEdit(g, td)) return;
    if (col.edit === 'switch') {
      td.dataset.value = td.dataset.value === 'Y' ? 'N' : 'Y';
      clearCellProblem(td);
      showCell(g, td);
      markCell(g, td);
      announce(col.label + ': ' + gridShown(col, td.dataset.value));
      return;
    }
    let input;
    if (col.edit === 'select') {
      input = document.createElement('select');
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = col.empty || '';
      input.appendChild(empty);
      for (const [ret, disp] of col.options || []) {
        const o = document.createElement('option');
        o.value = ret;
        o.textContent = disp;
        input.appendChild(o);
      }
    } else if (col.edit === 'textarea') {
      input = document.createElement('textarea');
      input.rows = 3;
    } else {
      input = document.createElement('input');
      input.type = col.edit === 'date' ? 'date' : col.edit === 'datetime' ? 'datetime-local' : 'text';
      if (col.edit === 'number') input.inputMode = 'decimal';
    }
    if (col.max && 'maxLength' in input && input.tagName !== 'SELECT') input.maxLength = col.max;
    input.className = 'r-input r-grid__editor';
    input.setAttribute('aria-label', T('%0, baris %1', col.label, rowLabel(g, td.parentElement)));
    if (col.required) input.setAttribute('aria-required', 'true');
    // a number column shown as id-ID is edited as id-ID too; the server reads "7.250.000" and "1.234,5"
    const idNum = col.edit === 'number' && (col.format === 'number' || col.format === 'integer');
    input.value = typed !== undefined ? typed : idNum ? idNumberShow(td.dataset.value) : td.dataset.value;
    g.editing = { td, input, before: td.dataset.value };
    td.classList.add('r-grid__cell--editing');
    td.textContent = '';
    td.appendChild(input);
    input.focus();
    if (typed === undefined && input.select && input.type === 'text') input.select();
  };
  const endEdit = (g, keep, refocus) => {
    const e = g.editing;
    if (!e) return;
    g.editing = null;
    let v = keep ? e.input.value : e.before;
    if (keep && e.input.tagName !== 'TEXTAREA') v = v.trim();
    // id-ID typing goes back to the stored shape, so an untouched cell stays unchanged
    const col = g.cols.get(e.td.dataset.col);
    if (keep && v && col && col.edit === 'number' && (col.format === 'number' || col.format === 'integer')) v = idNumberParse(v) ?? v;
    if (v !== e.before) clearCellProblem(e.td);
    e.td.dataset.value = v;
    e.td.classList.remove('r-grid__cell--editing');
    showCell(g, e.td);
    markCell(g, e.td);
    if (refocus) gridActive(g, e.td, true);
  };
  const moveTo = (g, td, dr, dc, toEdge) => {
    const tr = td.parentElement;
    const rows = gridRows(g);
    let r = rows.indexOf(tr);
    let c = tr.cells.length ? [...tr.cells].indexOf(td) : 0;
    if (toEdge === 'rowStart') c = 0;
    else if (toEdge === 'rowEnd') c = tr.cells.length - 1;
    else if (toEdge === 'first') r = 0;
    else if (toEdge === 'last') r = rows.length - 1;
    r = Math.max(0, Math.min(rows.length - 1, r + dr));
    c = Math.max(0, Math.min(rows[r].cells.length - 1, c + dc));
    gridActive(g, rows[r].cells[c], true);
  };
  const addRow = (g) => {
    if (g.editing) endEdit(g, true, false);
    const tr = document.createElement('tr');
    tr.setAttribute('data-row', '');
    tr.dataset.new = 'n' + (++g.seq);
    for (const th of g.table.tHead.rows[0].cells) {
      const td = document.createElement('td');
      if (th.dataset.colHead) {
        td.dataset.col = th.dataset.colHead;
        td.dataset.value = '';
        const col = g.cols.get(td.dataset.col);
        if (col && col.num) td.className = 'r-num';
        if (col && col.edit === 'switch') td.dataset.value = 'Y';
      }
      tr.appendChild(td);
    }
    g.table.tBodies[0].prepend(tr);
    tr.classList.add('r-grid__row--new');
    prepRow(g, tr);
    for (const td of tr.cells) if (td.dataset.col) { showCell(g, td); markCell(g, td); }
    const empty = g.root.querySelector('[data-grid-empty]');
    if (empty) empty.remove();
    const firstEditable = [...tr.cells].find((td) => { const c = g.cols.get(td.dataset.col); return c && c.edit && c.edit !== 'switch'; });
    gridActive(g, firstEditable || tr.cells[0], true);
    if (firstEditable) startEdit(g, firstEditable);
    announce(T('Baris baru ditambahkan di atas.'));
  };
  const toggleDelete = (g, tr) => {
    if (g.editing) endEdit(g, false, false);
    const btn = tr.querySelector('[data-grid-delete]');
    if (tr.dataset.new) {
      const rows = gridRows(g);
      const next = rows[rows.indexOf(tr) + 1] || rows[rows.indexOf(tr) - 1];
      tr.remove();
      g.active = null;
      if (next) gridActive(g, next.cells[next.cells.length - 1], true);
      else { const add = g.root.querySelector('[data-grid-add]'); if (add) add.focus(); }
      announce(T('Baris baru dibuang.'));
    } else if (tr.dataset.deleted) {
      delete tr.dataset.deleted;
      tr.classList.remove('r-grid__row--deleted');
      btn.textContent = T('Hapus');
      btn.setAttribute('aria-label', T('Hapus baris %0', rowLabel(g, tr)));
      announce(T('Baris %0 batal dihapus.', rowLabel(g, tr)));
    } else {
      tr.dataset.deleted = '1';
      tr.classList.add('r-grid__row--deleted');
      btn.textContent = T('Batal hapus');
      btn.setAttribute('aria-label', T('Batal hapus baris %0', rowLabel(g, tr)));
      announce(T('Baris %0 akan dihapus saat disimpan.', rowLabel(g, tr)));
    }
    updateDirty(g);
  };
  const gridChanges = (g) => {
    const out = [];
    for (const tr of gridRows(g)) {
      const editable = [...tr.cells].filter((td) => { const c = g.cols.get(td.dataset.col); return c && c.edit; });
      const id = tr.dataset.new || tr.dataset.pk;
      if (tr.dataset.new) {
        const values = {};
        for (const td of editable) values[td.dataset.col] = td.dataset.value;
        out.push({ id, op: 'insert', values });
      } else if (tr.dataset.deleted) {
        out.push({ id, op: 'delete', pk: tr.dataset.pk, rv: tr.dataset.rv });
      } else {
        const values = {};
        for (const td of editable) if (td.dataset.value !== td.dataset.orig) values[td.dataset.col] = td.dataset.value;
        if (Object.keys(values).length) out.push({ id, op: 'update', pk: tr.dataset.pk, rv: tr.dataset.rv, values });
      }
    }
    return out;
  };
  const showProblems = (g, error, problems) => {
    const box = g.root.querySelector('[data-grid-problems]');
    box.textContent = '';
    if (!error) { box.hidden = true; return; }
    const al = document.createElement('div');
    al.className = 'r-alert r-alert--danger';
    al.setAttribute('role', 'alert');
    const p = document.createElement('p');
    p.className = 'r-alert__title';
    p.textContent = error;
    al.appendChild(p);
    const ul = document.createElement('ul');
    const rows = gridRows(g);
    for (const x of problems || []) {
      const tr = rows.find((r) => (r.dataset.new || r.dataset.pk) === x.row);
      const td = tr && (x.col ? tr.querySelector('td[data-col="' + x.col + '"]') : tr.cells[0]);
      const col = x.col && g.cols.get(x.col);
      const li = document.createElement('li');
      const text = (col ? T('Baris %0, %1: %2', tr ? rowLabel(g, tr) : '?', col.label, x.message) : T('Baris %0: %1', tr ? rowLabel(g, tr) : '?', x.message));
      if (td) {
        td.setAttribute('aria-invalid', 'true');
        td.classList.add('r-grid__cell--error');
        if (!td.querySelector('.r-grid__msg')) {
          const m = document.createElement('span');
          m.className = 'r-grid__msg r-sr-only';
          m.id = 'gm-' + Math.random().toString(36).slice(2);
          m.textContent = x.message;
          td.appendChild(m);
          td.setAttribute('aria-describedby', m.id);
        }
        td.title = x.message;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'r-grid__goto';
        b.textContent = text;
        b.addEventListener('click', () => gridActive(g, td, true));
        li.appendChild(b);
      } else {
        li.textContent = text;
      }
      ul.appendChild(li);
    }
    if (ul.children.length) al.appendChild(ul);
    box.appendChild(al);
    box.hidden = false;
    al.tabIndex = -1;
    al.focus();
  };
  const saveGrid = async (g) => {
    if (g.editing) endEdit(g, true, false);
    const changes = gridChanges(g);
    if (!changes.length) { updateDirty(g); return; }
    const form = document.querySelector('form[method="post"]');
    const csrf = form && form.querySelector('input[name="__csrf"]');
    const saveBtn = g.root.querySelector('[data-grid-save]');
    saveBtn.disabled = true;
    g.root.setAttribute('aria-busy', 'true');
    let res = null;
    let data = {};
    try {
      res = await fetch(g.root.getAttribute('data-grid-url'), {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ __csrf: csrf ? csrf.value : '', changes, master: g.master }),
      });
      if (sessionEnded(res)) return;
      data = await res.json().catch(() => ({}));
    } catch {
      res = null;
    } finally {
      g.root.removeAttribute('aria-busy');
    }
    if (!res || !res.ok) {
      showProblems(g, data.error || T('Perubahan gagal disimpan. Periksa koneksi lalu coba lagi.'), data.problems);
      updateDirty(g);
      return;
    }
    const n = (data.inserted || 0) + (data.updated || 0) + (data.deleted || 0);
    // the grid's row processes may add their success message
    const msg = T(n === 1 ? '%0 baris disimpan (%1).||1' : '%0 baris disimpan (%1).', n, [data.inserted ? T('%0 baru', data.inserted) : '', data.updated ? T('%0 diubah', data.updated) : '',
      data.deleted ? T('%0 dihapus', data.deleted) : ''].filter(Boolean).join(', ')) + (data.message ? ' ' + data.message : '');
    const section = g.root.closest('section[id]');
    grids.delete(g.root);
    g.root.removeAttribute('data-grid-ready');
    g.root.setAttribute('data-grid-saved', '');
    if (section) await refreshRegion(section.id);
    // a master grid's details show its rows: they are loaded again too (a deleted row may have been the selected one)
    for (const d of document.querySelectorAll('[data-grid-master="' + CSS.escape(g.root.getAttribute('data-grid')) + '"]')) {
      const ds = d.closest('section[id]');
      const dg = grids.get(d);
      if (ds && !(dg && gridDirty(dg))) await refreshRegion(ds.id);
    }
    const fresh = section && document.getElementById(section.id);
    const box = fresh && fresh.querySelector('[data-grid-problems]');
    if (box) {
      box.textContent = '';
      const al = document.createElement('div');
      al.className = 'r-alert r-alert--success';
      al.setAttribute('role', 'status');
      al.textContent = msg;
      box.appendChild(al);
      box.hidden = false;
    }
    announce(msg);
    const first = fresh && fresh.querySelector('[data-grid-table] tbody td');
    const g2 = fresh && grids.get(fresh.querySelector('[data-grid]'));
    if (g2 && first) gridActive(g2, first, true);
  };
  document.addEventListener('rpx:region-replaced', initGrids);
  document.addEventListener('rpx:refreshed', initGrids);
  // a link column to a modal page: the dialog refreshes the page when it is saved, so unsaved grid changes are confirmed
  // before it opens (capture phase: ahead of the dialog opener)
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-grid-dialog]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    if ([...grids.values()].some((x) => document.contains(x.root) && gridDirty(x)) && !window.confirm(T('Perubahan di grid belum disimpan dan akan hilang. Lanjutkan?'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('click', (e) => {
    const g = gridOf(e.target);
    if (!g) return;
    if (e.target.closest('[data-grid-add]')) { addRow(g); return; }
    if (e.target.closest('[data-grid-save]')) { saveGrid(g); return; }
    const del = e.target.closest('[data-grid-delete]');
    if (del) { toggleDelete(g, del.closest('tr')); return; }
    const nav = e.target.closest('a[data-grid-nav], button[data-grid-nav]');
    // the link reloads the page: every grid on it loses its unsaved changes
    if (nav && !leaveGrids()) { e.preventDefault(); return; }
    const td = e.target.closest('[data-grid-table] tbody td');
    if (td && !td.contains(g.editing && g.editing.input)) {
      if (g.active === td && td.dataset.col) startEdit(g, td);
      else gridActive(g, td, true);
    }
  });
  // leaving the page with unsaved grid changes: ask once (the browser's own question is then skipped)
  let leaving = false;
  function leaveGrids() {
    if (![...grids.values()].some((x) => document.contains(x.root) && gridDirty(x))) return true;
    if (!window.confirm(T('Perubahan di grid belum disimpan dan akan hilang. Lanjutkan?'))) return false;
    leaving = true;
    setTimeout(() => { leaving = false; }, 3000);  // a download or a cancelled load leaves the page open
    return true;
  }
  // a grid's toolbar forms (search, filter, columns, totals, saved reports) reload the page: confirm unsaved changes
  // (capture: before the double-submit guard, so a cancelled report form can still be sent later)
  document.addEventListener('submit', (e) => {
    if (!e.target.matches || !e.target.matches('form[data-grid-form]')) return;
    if (!leaveGrids()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('dblclick', (e) => {
    const g = gridOf(e.target);
    const td = g && e.target.closest('[data-grid-table] tbody td[data-col]');
    if (td && !g.editing) startEdit(g, td);
  });
  document.addEventListener('focusout', (e) => {
    const g = gridOf(e.target);
    if (g && g.editing && e.target === g.editing.input) {
      // a click on another cell or outside: keep what was typed
      setTimeout(() => { if (g.editing && document.activeElement !== g.editing.input) endEdit(g, true, false); }, 0);
    }
  });
  document.addEventListener('keydown', (e) => {
    const g = gridOf(e.target);
    if (!g) return;
    if (g.editing && e.target === g.editing.input) {
      const td = g.editing.td;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(g, false, true); }
      else if (e.key === 'Enter' && (g.editing.input.tagName !== 'TEXTAREA' || e.ctrlKey)) { e.preventDefault(); endEdit(g, true, true); }
      else if (e.key === 'Tab') {
        // like data entry in a spreadsheet: keep the value and go on editing the next cell
        e.preventDefault();
        endEdit(g, true, false);
        moveTo(g, td, 0, e.shiftKey ? -1 : 1);
        const next = g.active;
        const nc = next && g.cols.get(next.dataset.col);
        if (next !== td && nc && canEdit(g, next) && nc.edit !== 'switch') startEdit(g, next);
      }
      return;
    }
    const td = e.target.closest('[data-grid-table] tbody td');
    if (!td) return;
    const col = g.cols.get(td.dataset.col);
    const k = e.key;
    if (k === 'ArrowDown') { e.preventDefault(); moveTo(g, td, 1, 0); }
    else if (k === 'ArrowUp') { e.preventDefault(); moveTo(g, td, -1, 0); }
    else if (k === 'ArrowRight') { e.preventDefault(); moveTo(g, td, 0, 1); }
    else if (k === 'ArrowLeft') { e.preventDefault(); moveTo(g, td, 0, -1); }
    else if (k === 'Home') { e.preventDefault(); moveTo(g, td, 0, 0, e.ctrlKey ? 'first' : 'rowStart'); }
    else if (k === 'End') { e.preventDefault(); moveTo(g, td, 0, 0, e.ctrlKey ? 'last' : 'rowEnd'); }
    else if (!canEdit(g, td)) return;
    else if (k === 'Enter' || k === 'F2' || (k === ' ' && col.edit === 'switch')) { e.preventDefault(); startEdit(g, td); }
    else if ((k === 'Delete' || k === 'Backspace') && col.edit !== 'switch') {
      e.preventDefault();
      td.dataset.value = '';
      clearCellProblem(td);
      showCell(g, td);
      markCell(g, td);
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && ['text', 'textarea', 'number'].includes(col.edit)) {
      e.preventDefault();
      startEdit(g, td, k);
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (leaving) return;  // already confirmed (a grid link or toolbar form)
    for (const g of grids.values()) if (document.contains(g.root) && gridDirty(g)) { e.preventDefault(); e.returnValue = ''; return; }
  });
  initGrids();

  // Region selector, tabs mode: the server renders links to every panel (all panels visible without JS); here they
  // become a tab list that shows one panel at a time. Which tab: the address (#region or anything inside it), a panel
  // with a field in error, the tab chosen before a refresh, the remembered one (data-remember), else the first.
  const chosen = new Map();
  const store = {
    get(k) { try { return window.sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { window.sessionStorage.setItem(k, v); } catch { /* storage off: still works for this page */ } },
  };
  const tabKey = (sel) => `rpx-tab:${window.location.pathname}:${sel.id}`;
  const panelOf = (sel, id) => sel.querySelector(`[data-tab-panel="${CSS.escape(id)}"]`);
  const tabsOf = (sel) => [...sel.querySelectorAll('[data-tablist] [data-tab]')];
  const selectTab = (sel, id, focus) => {
    const tabs = tabsOf(sel);
    if (!id || !tabs.some((t) => t.getAttribute('data-tab') === id)) return false;
    for (const t of tabs) {
      const on = t.getAttribute('data-tab') === id;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      const panel = panelOf(sel, t.getAttribute('data-tab'));
      if (panel) panel.hidden = !on;
      if (on && focus) t.focus();
    }
    chosen.set(sel.id, id);
    if (sel.hasAttribute('data-remember')) store.set(tabKey(sel), id);
    return true;
  };
  // the tab whose panel holds the element the address points at
  const tabFor = (sel, el) => {
    const panel = el && sel.contains(el) ? el.closest('[data-tab-panel]') : null;
    return panel ? panel.getAttribute('data-tab-panel') : null;
  };
  const hashTarget = () => {
    if (window.location.hash.length < 2) return null;
    try { return document.getElementById(decodeURIComponent(window.location.hash.slice(1))); } catch { return null; }
  };
  const initTabs = (fromAddress) => {
    for (const sel of document.querySelectorAll('[data-selector="tabs"]')) {
      const list = sel.querySelector('[data-tablist]');
      const tabs = tabsOf(sel);
      if (!list || !tabs.length) continue;
      if (!sel.hasAttribute('data-tabs-ready')) {
        sel.setAttribute('data-tabs-ready', '');
        list.setAttribute('role', 'tablist');
        for (const t of tabs) {
          const panel = panelOf(sel, t.getAttribute('data-tab'));
          t.setAttribute('role', 'tab');
          if (!panel) continue;
          t.setAttribute('aria-controls', panel.id);
          panel.setAttribute('role', 'tabpanel');
          panel.setAttribute('aria-labelledby', t.id);
          panel.tabIndex = 0;
        }
      }
      const invalid = sel.querySelector('[aria-invalid="true"]');
      const ids = [fromAddress ? tabFor(sel, hashTarget()) : null, tabFor(sel, invalid), chosen.get(sel.id),
        sel.hasAttribute('data-remember') ? store.get(tabKey(sel)) : null, tabs[0].getAttribute('data-tab')];
      ids.some((id) => selectTab(sel, id, false));
    }
    // the browser scrolled to the address before the other panels were hidden
    const target = fromAddress ? hashTarget() : null;
    if (target && target.closest('[data-tabs-ready] [data-tab-panel]')) target.scrollIntoView({ block: 'start' });
  };
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tabs-ready] [role="tab"]');
    if (!tab) return;
    e.preventDefault();
    selectTab(tab.closest('[data-selector="tabs"]'), tab.getAttribute('data-tab'), true);
  });
  document.addEventListener('keydown', (e) => {
    const tab = e.target.closest('[data-tabs-ready] [role="tab"]');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const sel = tab.closest('[data-selector="tabs"]');
    const tabs = tabsOf(sel);
    const i = tabs.indexOf(tab);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
      : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    selectTab(sel, tabs[next].getAttribute('data-tab'), true);
  });
  // a link to something in a hidden panel (error summary, #region): open its tab first, then go there
  window.addEventListener('hashchange', () => {
    const target = hashTarget();
    if (!target) return;
    for (const sel of document.querySelectorAll('[data-tabs-ready]')) {
      const id = tabFor(sel, target);
      if (!id || !selectTab(sel, id, false)) continue;
      target.scrollIntoView({ block: 'start' });
      if (target.matches('input, select, textarea, button, a[href], [tabindex]')) target.focus();
    }
  });
  document.addEventListener('rpx:refreshed', () => initTabs(false));
  document.addEventListener('rpx:region-replaced', () => initTabs(false));
  initTabs(true);

  // builder → Tampilan: the preview follows the form before it is saved (stylesheet and contrast figures from the server)
  const themeForm = document.querySelector('form[data-theme-form]');
  if (themeForm) {
    const css = document.getElementById('theme-preview-css');
    const report = document.getElementById('theme-report');
    const keys = ['accent', 'accent_dark', 'mode', 'navigation', 'density', 'radius', 'view'];
    let timer = 0;
    const query = () => {
      const data = new FormData(themeForm);
      const q = new URLSearchParams();
      for (const k of keys) q.set(k, String(data.get(k) ?? '').trim());
      return q.toString();
    };
    const viewRadios = themeForm.querySelectorAll('[data-theme-view]');
    // the preview's light/dark choice only matters for "follow the device"; otherwise it shows the chosen mode
    const syncView = () => {
      const mode = new FormData(themeForm).get('mode');
      for (const r of viewRadios) {
        r.disabled = mode !== 'auto';
        if (mode !== 'auto') r.checked = r.value === mode;
      }
    };
    const update = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(async () => {
        const q = query();
        if (css) css.href = css.dataset.base + '?' + q;
        if (!report) return;
        try {
          const res = await fetch(themeForm.dataset.themeForm + '?' + q, { credentials: 'same-origin' });
          if (res.ok) report.innerHTML = await res.text();
        } catch { /* the figures update on save */ }
      }, 250);
    };
    themeForm.addEventListener('input', e => {
      const t = e.target;
      if (t.matches('[data-theme-pick]')) {
        const box = document.getElementById(t.dataset.themePick);
        if (box) box.value = t.value;
      } else if (t.matches('[data-theme-hex]') && /^#[0-9a-fA-F]{6}$/.test(t.value.trim())) {
        const pick = themeForm.querySelector('[data-theme-pick="' + t.id + '"]');
        if (pick) pick.value = t.value.trim().toLowerCase();
      }
      if (!t.matches('[data-theme-logo]')) update();
    });
    themeForm.addEventListener('change', e => {
      const t = e.target;
      if (t.matches('[data-theme-logo]')) {
        const file = t.files && t.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.addEventListener('load', () => {
          for (const id of ['th-logo-img', 'th-preview-logo']) {
            const img = document.getElementById(id);
            if (img) { img.src = String(reader.result); img.hidden = false; }
          }
        });
        reader.readAsDataURL(file);
        return;
      }
      if (t.name === 'mode') syncView();
      update();
    });
    syncView();
  }

  // builder → Page Designer → Tata letak: drag a region or item by its handle, resize it by its right edge. The new
  // layout is sent as a whole and saved at once; the buttons on every box do the same step by step (keyboard, no JS).
  const layoutRoot = document.querySelector('[data-layout][data-layout-edit]');
  const layoutSave = document.querySelector('form[data-layout-save]');
  if (layoutRoot && layoutSave) {
    layoutRoot.setAttribute('data-layout-js', '');
    const SPAN = /\br-col-(\d+)\b/;
    const setSpan = (box, n) => {
      box.className = box.className.replace(SPAN, 'r-col-' + n);
      box.dataset.span = String(n);
      const label = box.querySelector(':scope > .r-layout__head [data-layout-span]');
      if (label) label.textContent = n + '/12';
    };
    const serialize = () => {
      const rows = [...layoutRoot.querySelectorAll(':scope > [data-layout-row]')]
        .map(row => [...row.querySelectorAll(':scope > [data-layout-box]')].map(b => b.dataset.key.slice(2)))
        .filter(r => r.length);
      const items = {};
      for (const c of layoutRoot.querySelectorAll('[data-layout-items]')) {
        items[c.dataset.layoutItems] = [...c.querySelectorAll(':scope > [data-layout-box]')].map(b => b.dataset.key.slice(2));
      }
      const spans = {};
      for (const b of layoutRoot.querySelectorAll('[data-layout-box]')) spans[b.dataset.key] = Number(b.dataset.span);
      return JSON.stringify({ rows, items, spans });
    };
    const save = (box) => {
      layoutSave.elements.layout.value = serialize();
      layoutSave.elements.focus.value = box.dataset.key;
      layoutRoot.setAttribute('aria-busy', 'true');
      layoutSave.requestSubmit();
    };

    // ---- moving: pointer events, so it works with a mouse, a pen and a finger
    let drag = null;
    const clearMarks = () => {
      for (const el of layoutRoot.querySelectorAll('.r-layout__box--drop-before, .r-layout__box--drop-after')) {
        el.classList.remove('r-layout__box--drop-before', 'r-layout__box--drop-after');
      }
      for (const g of layoutRoot.querySelectorAll('.r-layout__gap--active')) g.classList.remove('r-layout__gap--active');
    };
    const endDrag = (commit) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      d.box.classList.remove('r-layout__box--dragging');
      layoutRoot.classList.remove('r-layout--dragging');
      clearMarks();
      if (commit && d.target) {
        const t = d.target;
        if (t.gap) {
          const row = document.createElement('div');
          row.className = 'r-row r-layout__row';
          row.setAttribute('data-layout-row', '');
          t.gap.replaceWith(row);
          row.appendChild(d.box);
        } else if (t.before) t.box.before(d.box);
        else t.box.after(d.box);
      }
      if (commit && d.target) save(d.box);
    };
    // where would the box land: next to another box of the same list, or (regions) in a new row at a gap
    const dropAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      if (!el || !drag) return null;
      if (drag.region) {
        const gap = el.closest('[data-layout-gap]');
        if (gap && layoutRoot.contains(gap)) return { gap };
      }
      let box = el.closest('[data-layout-box]');
      while (box && box.parentElement && !drag.lists.includes(box.parentElement)) box = box.parentElement.closest('[data-layout-box]');
      if (!box || box === drag.box || !drag.lists.includes(box.parentElement)) {
        // an empty part of a row: after its last box
        const row = el.closest('[data-layout-row]');
        if (drag.region && row && layoutRoot.contains(row)) {
          const boxes = [...row.querySelectorAll(':scope > [data-layout-box]')].filter(b => b !== drag.box);
          if (boxes.length) return { box: boxes[boxes.length - 1], before: false };
        }
        return null;
      }
      const r = box.getBoundingClientRect();
      return { box, before: x < r.left + r.width / 2 };
    };
    layoutRoot.addEventListener('pointerdown', (e) => {
      const grip = e.target.closest('[data-layout-grip]');
      if (!grip || e.button !== 0) return;
      const box = grip.closest('[data-layout-box]');
      const region = box.dataset.key.startsWith('r:');
      const lists = region ? [...layoutRoot.querySelectorAll(':scope > [data-layout-row]')] : [box.parentElement];
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      drag = { box, region, lists, target: null, pointer: e.pointerId };
      box.classList.add('r-layout__box--dragging');
      layoutRoot.classList.add('r-layout--dragging');
    });
    layoutRoot.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      clearMarks();
      drag.target = dropAt(e.clientX, e.clientY);
      const t = drag.target;
      if (t && t.gap) t.gap.classList.add('r-layout__gap--active');
      else if (t) t.box.classList.add(t.before ? 'r-layout__box--drop-before' : 'r-layout__box--drop-after');
    });
    layoutRoot.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pointer) endDrag(true); });
    layoutRoot.addEventListener('pointercancel', () => endDrag(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (drag || resize)) { endDrag(false); endResize(false); } });

    // ---- resizing: the right edge snaps to the 12 columns of the row it is in
    let resize = null;
    const endResize = (commit) => {
      if (!resize) return;
      const r = resize;
      resize = null;
      r.box.classList.remove('r-layout__box--resizing');
      if (!commit) setSpan(r.box, r.start);
      else if (Number(r.box.dataset.span) !== r.start) save(r.box);
    };
    layoutRoot.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('[data-layout-resize]');
      if (!handle || e.button !== 0) return;
      const box = handle.closest('[data-layout-box]');
      const row = box.parentElement;
      const styles = getComputedStyle(row);
      const gap = parseFloat(styles.columnGap) || 0;
      const col = (row.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight) + gap) / 12;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      resize = { box, start: Number(box.dataset.span), x: e.clientX, col, pointer: e.pointerId };
      box.classList.add('r-layout__box--resizing');
    });
    layoutRoot.addEventListener('pointermove', (e) => {
      if (!resize || e.pointerId !== resize.pointer) return;
      const n = Math.max(1, Math.min(12, Math.round(resize.start + (e.clientX - resize.x) / resize.col)));
      if (n !== Number(resize.box.dataset.span)) setSpan(resize.box, n);
    });
    layoutRoot.addEventListener('pointerup', (e) => { if (resize && e.pointerId === resize.pointer) endResize(true); });
    layoutRoot.addEventListener('pointercancel', () => endResize(false));
  }
  // ---- content row selection: "select all" on the shown page, and the count. The boxes work without this script.
  const selBoxes = (bar) => {
    const list = bar.nextElementSibling;
    return list ? [...list.querySelectorAll('input[name="' + CSS.escape(bar.dataset.selection) + '"]')] : [];
  };
  const syncSelection = (bar) => {
    const boxes = selBoxes(bar);
    const n = boxes.filter((b) => b.checked).length;
    const count = bar.querySelector('.r-collection__count');
    if (count) count.textContent = n ? count.dataset.some.replace('%0', String(n)) : count.dataset.none;
    const all = bar.querySelector('[data-select-all] input');
    if (all) { all.checked = n > 0 && n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; }
  };
  const initSelection = () => {
    for (const bar of document.querySelectorAll('[data-selection]')) {
      const label = bar.querySelector('[data-select-all]');
      if (label) label.hidden = false;
      syncSelection(bar);
    }
  };
  document.addEventListener('change', (e) => {
    const all = e.target.closest('[data-select-all] input');
    if (all) {
      const bar = all.closest('[data-selection]');
      for (const b of selBoxes(bar)) b.checked = all.checked;
      syncSelection(bar);
      return;
    }
    if (!e.target.name) return;
    const row = e.target.closest('.r-crow');
    const bar = row && row.previousElementSibling;
    if (bar && bar.matches('[data-selection]') && bar.dataset.selection === e.target.name) syncSelection(bar);
  });
  initSelection();
  document.addEventListener('rpx:region-replaced', initSelection);
  document.addEventListener('rpx:refreshed', initSelection);

  // a layout step or a drag brings the focus back to the control that was used (autofocus is not applied everywhere)
  const back = document.querySelector('[data-layout] [autofocus]');
  if (back && document.activeElement === document.body) back.focus();

  // move focus to the error summary after a failed submit
  const summary = document.querySelector('[data-error-summary]');
  if (summary) summary.focus();
})();
