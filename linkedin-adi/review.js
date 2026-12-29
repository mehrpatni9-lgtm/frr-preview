// Review layer for Jay's LinkedIn approval page. FRR copy of the WithinWorks Brain pattern
// (projects/withinworks/brain/assets/brain.js + suggest.js + the per-post UI on linkedin-megha).
// Entries go to a Google Form (no-cors POST); a launchd sync on Mehr's Mac copies them every 2 minutes
// into a public sheet, which this page reads back as CSV. Entries sent from this browser show at once
// from localStorage while the sheet catches up. Ids live in linkedin/feedback/config.json.
const REVIEW = (() => {
  const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeM8u4xc0nHvACLgI5_tFIBUMdeUTS04RhFiBHky_RAQ7h68g/formResponse';
  const ENTRY = { item: 'entry.118308313', kind: 'entry.494562012', text: 'entry.666736645', from: 'entry.1212573680' };
  const FEED = 'https://docs.google.com/spreadsheets/d/1GMLrZNMXLu5MMxYVu8MxCpu9yHWirbMsr2sUc7bmIqc/gviz/tq?tqx=out:csv&sheet=Feed';
  const PEOPLE = ['Jay', 'Mehr', 'Sahil', 'Aditya'];
  const q = new URLSearchParams(location.search);
  const DEMO = q.has('demo'); // ?demo=1 shows sample feedback and sends nothing

  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem('frr-jay-' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('frr-jay-' + k, JSON.stringify(v)); } catch (e) {} }
  };

  // Everyone is Jay by default. Mehr's own browser is marked once with ?from=Mehr.
  function who() {
    const f = q.get('from');
    if (f && PEOPLE.includes(f)) ls.set('who', f);
    if (DEMO && !f) return 'Mehr';
    return ls.get('who') || 'Jay';
  }
  // Entries carry the viewer's name: Jay by default, or whoever marked this browser with ?from=.
  const author = () => who();

  const pending = () => ls.get('pending') || [];
  async function send(kind, item, text) {
    const e = { time: new Date().toISOString(), from: author(kind), kind, item, text: text || '' };
    if (DEMO) { e.demo = 1; ls.set('pending', pending().concat(e).slice(-50)); return; }
    const body = new URLSearchParams();
    body.append(ENTRY.item, item); body.append(ENTRY.kind, kind); body.append(ENTRY.text, text || ''); body.append(ENTRY.from, e.from);
    await fetch(FORM, { method: 'POST', mode: 'no-cors', body });
    ls.set('pending', pending().concat(e).slice(-50));
  }

  function parseCSV(s) {
    const rows = []; let row = [], cur = '', inq = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inq) { if (c === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') inq = false; else cur += c; }
      else if (c === '"') inq = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  const DEMO_ROWS = [
    { time: new Date(Date.now() - 5 * 36e5).toISOString(), from: 'Jay', kind: 'Approved', item: 'back | demo', text: '' },
    { time: new Date(Date.now() - 4 * 36e5).toISOString(), from: 'Jay', kind: 'Comment', item: 'award | demo', text: 'Please hold this one until the organiser confirms the wording.' },
    { time: new Date(Date.now() - 3 * 36e5).toISOString(), from: 'Jay', kind: 'Suggestion', item: 'back | demo', text: JSON.stringify({ text: 'It has been a while since I posted here.\n\nMost of that time went into the work, and into many long conversations with families about what this year\'s rule changes mean for them.\n\nI will be here more often now.' }) },
  ];
  async function feed() {
    if (DEMO) return DEMO_ROWS.concat(pending().filter(p => p.demo));
    let rows = [];
    try {
      const res = await fetch(FEED + '&t=' + Date.now());
      rows = parseCSV(await res.text()).slice(1).filter(r => r[0])
        .map(([time, from, kind, item, text]) => ({ time, from: from || 'Jay', kind, item: item || '', text: text || '' }));
    } catch (e) {}
    // Keep local entries the sheet has not picked up yet (for a day at most).
    const seen = new Set(rows.map(r => r.kind + r.item + r.text));
    const fresh = pending().filter(p => !seen.has(p.kind + p.item + p.text) && Date.now() - new Date(p.time) < 864e5);
    ls.set('pending', fresh);
    return rows.concat(fresh).filter(e => e.kind !== 'Test').sort((a, b) => a.time.localeCompare(b.time));
  }

  function ago(t) {
    const s = (Date.now() - new Date(t)) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const parse = t => { try { const d = JSON.parse(t); return typeof d === 'object' && d ? d : { text: t }; } catch (e) { return { text: t }; } };
  // Caption text to the page's caption HTML: line breaks, and [placeholders] keep their highlight.
  const capHTML = t => esc(t).replace(/\[([^\]\n]+)\]/g, '<mark>[$1]</mark>').replace(/\n/g, '<br>');
  const idOf = e => e.item.split(' | ')[0];

  const TICK = '&#10003;';
  const PEN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>';

  const posts = [];
  const editing = new Set();
  let entries = [];

  function setup(article) {
    const id = article.dataset.id || article.id, cap = article.querySelector('.cap'), bar = article.querySelector('.bar');
    if (!id || !cap || !bar) return;
    const src = bar.querySelector('textarea[hidden]') || article.querySelector('textarea[hidden]');
    const when = article.querySelector('.when');
    const title = article.dataset.title || (when ? (when.firstChild.textContent || '').trim() : '') || id;
    const p = { id, article, cap, bar, src, title, rev: article.dataset.rev || '', original: src ? src.value : cap.innerText, originalHTML: cap.innerHTML };
    p.more = cap.nextElementSibling && cap.nextElementSibling.matches('.more') ? cap.nextElementSibling : null;

    bar.classList.add('rv-bar');
    const act = document.createElement('div');
    act.className = 'rv-act';
    act.innerHTML = `<button class="rv-tick" type="button" data-a="approve" aria-label="Approve" title="Approve">${TICK}</button>`
      + '<button class="rv-btn" type="button" data-a="comment">Comment</button>'
      + `<button class="rv-btn" type="button" data-a="edit">${PEN}<span>Edit caption</span></button>`;
    bar.insertBefore(act, bar.firstChild);
    const status = document.createElement('p'); status.className = 'rv-status'; status.setAttribute('role', 'status');
    bar.appendChild(status);

    const note = document.createElement('p'); note.className = 'rv-edited'; note.hidden = true;
    (p.more || cap).after(note);

    const under = document.createElement('div');
    under.className = 'rv-under';
    under.innerHTML = '<div class="rv-box" hidden><textarea placeholder="Your comment" rows="3"></textarea><div class="rv-row"><button class="rv-btn" type="button" data-a="cancel-c">Cancel</button><button class="rv-send" type="button" data-a="send">Send</button></div></div><div class="rv-thread"></div>';
    article.appendChild(under);
    Object.assign(p, { act, status, note, under, box: under.querySelector('.rv-box'), ta: under.querySelector('textarea'), thread: under.querySelector('.rv-thread') });

    // Copy caption copies the latest caption, edits included.
    const copy = bar.querySelector('.copy');
    if (copy) copy.onclick = async () => {
      const text = p.src ? p.src.value : p.cap.innerText;
      try { await navigator.clipboard.writeText(text); } catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
      copy.classList.add('done'); copy.title = 'Copied'; setTimeout(() => { copy.classList.remove('done'); copy.title = 'Copy caption'; }, 1600);
    };

    article.addEventListener('click', e => click(p, e));
    posts.push(p);
  }

  function say(p, t, err) { p.status.textContent = t; p.status.classList.toggle('err', !!err); p.status.dataset.busy = t ? '1' : ''; }

  async function click(p, e) {
    const b = e.target.closest('button'); if (!b || !p.article.contains(b)) return;
    const a = b.dataset.a;
    if (b.dataset.done) return housekeeping(p, b, 'Done', b.dataset.done);
    if (b.dataset.acc) return housekeeping(p, b, 'Accepted', b.dataset.acc);
    if (a === 'approve') {
      if (b.classList.contains('on')) return;
      return sending(p, b, () => send('Approved', p.id + ' | ' + p.title, ''));
    }
    if (a === 'comment') { p.box.hidden = !p.box.hidden; if (!p.box.hidden) p.ta.focus(); return; }
    if (a === 'cancel-c') { p.box.hidden = true; return; }
    if (a === 'send') {
      const t = p.ta.value.trim(); if (!t) { p.ta.focus(); return; }
      return sending(p, b, async () => { await send('Comment', p.id + ' | ' + p.title, t); p.ta.value = ''; p.box.hidden = true; });
    }
    if (a === 'edit') { if (!editing.has(p.id)) return startEdit(p); if (b.closest('.cap')) return save(p); const ed = p.cap.querySelector('.rv-edit'); if (ed) ed.focus(); return; }
    if (a === 'cancel-e') { stopEdit(p); paint(); return; }
  }

  async function sending(p, b, fn) {
    b.disabled = true; say(p, 'Sending...');
    try { await fn(); say(p, ''); }
    catch (err) { say(p, 'Not sent. Please check the connection and try again.', 1); b.disabled = false; return; }
    b.disabled = false;
    entries = await feed(); paint();
  }
  async function housekeeping(p, b, kind, text) {
    b.disabled = true; b.textContent = 'Saving...';
    try { await send(kind, p.id + ' | ' + p.title, text); } catch (err) { b.disabled = false; b.textContent = 'Try again'; return; }
    entries = await feed(); paint();
  }

  function startEdit(p) {
    if (editing.has(p.id)) return;
    editing.add(p.id);
    p.cap.classList.remove('clip'); if (p.more) p.more.style.display = 'none'; p.note.hidden = true;
    p.cap.innerHTML = '<textarea class="rv-edit" spellcheck="true" aria-label="Caption"></textarea><div class="rv-row"><button class="rv-btn" type="button" data-a="cancel-e">Cancel</button><button class="rv-send" type="button" data-a="edit">Save</button></div>';
    const ed = p.cap.querySelector('textarea');
    ed.value = p.src ? p.src.value : p.original;
    const fit = () => { ed.style.height = 'auto'; ed.style.height = ed.scrollHeight + 2 + 'px'; };
    ed.addEventListener('input', fit); fit();
    ed.focus(); ed.setSelectionRange(ed.value.length, ed.value.length);
  }
  function stopEdit(p) {
    editing.delete(p.id);
    if (p.more) { p.more.style.display = ''; p.cap.classList.add('clip'); p.more.textContent = '...more'; }
  }
  async function save(p) {
    const ed = p.cap.querySelector('.rv-edit');
    const text = (ed ? ed.value : '').replace(/\n{3,}/g, '\n\n').trim();
    const before = (p.src ? p.src.value : p.original).trim();
    if (!text || text === before) { stopEdit(p); paint(); return; }
    say(p, 'Saving...');
    try { await send('Suggestion', p.id + ' | ' + p.title, JSON.stringify({ text })); say(p, ''); }
    catch (err) { say(p, 'That did not save. Please check the connection and try again.', 1); return; }
    stopEdit(p);
    entries = await feed(); paint();
  }

  function paint() {
    const mehr = who() === 'Mehr';
    posts.forEach(p => {
      const of = k => entries.filter(e => e.kind === k && idOf(e) === p.id);
      const ap = of('Approved').filter(e => !p.rev || e.time >= p.rev).pop();  // a changed post needs a fresh approval
      const tick = p.act.querySelector('.rv-tick');
      tick.classList.toggle('on', !!ap); tick.title = ap ? 'Approved by ' + ap.from : 'Approve';
      tick.setAttribute('aria-label', tick.title);
      if (!p.status.dataset.busy) { p.status.classList.remove('err'); p.status.textContent = ap ? 'Approved by ' + ap.from + ', ' + ago(ap.time) : ''; }

      // Jay's caption edits are applied straight in, no tracked changes. A build revision dated on or
      // after his edit already carries it (data-rev on the article), so the built caption wins then.
      const done = new Set(of('Done').map(e => e.text)), acc = new Set(of('Accepted').map(e => e.text));
      const edits = of('Suggestion').filter(s => parse(s.text).text);
      const latest = edits[edits.length - 1];
      const handled = latest && p.rev && latest.time <= p.rev;  // full timestamps: an edit made later the same day must still show (29 Dec fix)
      const live = latest && !handled ? parse(latest.text).text : p.original;
      if (p.src) p.src.value = live;
      if (!editing.has(p.id)) {
        p.cap.innerHTML = latest && !handled ? capHTML(live) : p.originalHTML;
        p.note.hidden = !latest || handled;  // Mehr 25 Dec: once an edit is built into a newer version, drop the tag so Jay reviews it fresh
        // Mehr's housekeeping sits quietly beside the note; the edit itself is not repeated under the post.
        if (latest) p.note.innerHTML = 'Edited by ' + esc(latest.from)
          + (acc.has(latest.time) ? ' <em>Accepted</em>' : mehr && !handled ? ` <button class="rv-house" type="button" data-acc="${esc(latest.time)}">Accepted</button>` : '');
      }

      const worked = e => p.rev && e.time <= p.rev;
      const items = of('Comment').map(n => ({ t: n.time, html: `<div class="rv-c${done.has(n.time) || worked(n) ? ' done' : ''}"><p class="rv-meta"><b>${esc(n.from)}</b> <span>${ago(n.time)}</span>`
        + (done.has(n.time) ? ' <em>Done</em>' : worked(n) ? ' <em>Changes made</em>' : mehr && n.from !== 'Mehr' ? ` <button class="rv-house" type="button" data-done="${esc(n.time)}">Mark done</button>` : '')
        + `</p><p class="rv-text">${esc(n.text).replace(/\n/g, '<br>')}</p></div>` }));
      items.sort((a, b) => a.t.localeCompare(b.t));
      p.thread.innerHTML = items.map(i => i.html).join('');
      p.thread.hidden = !items.length;
    });
  }

  async function load() { entries = await feed(); paint(); setTimeout(load, 60000); }
  function init() {
    document.querySelectorAll('article.post').forEach(setup);
    who(); // marks the browser if ?from= is present
    paint(); load();
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', init) : init();

  return { who, send, feed, ago, esc };
})();
