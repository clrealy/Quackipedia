import { MAX_EDITS, badSave, badTitle, cleanTitle, offLimits, slug } from './common.mjs';
import list from './words.mjs';
import { apply, clean, factBox, h, href, own, parts, toMarkup } from './render.mjs';

const WIKI = 'https://en.wikipedia.org/w/api.php';
const $ = id => document.getElementById(id);
const main = $('q-main'), bar = $('q-bar'), done = $('q-done'), foot = $('q-foot');
const params = new URLSearchParams(location.search);
let index = { repo: 'clrealy/Quackipedia', locked: [], pages: [], art: [] };
let changes = new Map();       // part -> new text
let page = null;               // { title, own, list }

const ask = async q => {
  const r = await fetch(`${WIKI}?${new URLSearchParams({ origin: '*', format: 'json', formatversion: '2', ...q })}`);
  if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'down');
  return r.json();
};
const show = (title, ...kids) => {
  document.title = title ? `${title} - Quackipedia` : 'Quackipedia';
  main.replaceChildren(...kids);
};
/** The tabs over the page: [name, where it goes or what it does]. The first is the open one. */
const tabs = (...all) => $('q-tabs').replaceChildren(...all.map(([name, to], i) => h('li', i ? {} : { class: 'q-on' },
  typeof to === 'function' ? h('button', { type: 'button', id: 'q-edit', onclick: to }, name) : to ? h('a', { href: to }, name) : h('span', {}, name))));
const git = path => `https://github.com/${index.repo}/${path}`;

function footer(title, theirs) {
  foot.replaceChildren(h('p', {},
    ...(theirs ? ['Remixed from ', h('a', { href: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')), rel: 'noopener' }, 'the Wikipedia article'), ' by ', h('a', { href: 'https://en.wikipedia.org/w/index.php?action=history&title=' + encodeURIComponent(title), rel: 'noopener' }, 'its authors'), '. '] : []),
    'Text is ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', rel: 'noopener license' }, 'CC BY-SA 4.0'), '. ',
    'Mostly nothing here is true.'),
    h('p', {}, 'Made by clearly124. Thanks to Linus Torvalds for Git, which is where every edit lives. ', h('a', { href: git('') }, 'Source')));
}

// ---- pages ------------------------------------------------------------

async function article(want) {
  want = cleanTitle(want.split('#')[0]);
  const mine = t => index.pages.find(p => p.title === t);
  const file = p => p ? fetch(`edits/${encodeURIComponent(slug(p.title))}.json?v=${encodeURIComponent(p.v)}`).then(r => r.ok ? r.json() : null) : null;
  let hit = mine(want), body, items, title = want, locked = false, touchy = false, edits = null;

  if (hit?.own) {
    edits = await file(hit);
    if (!edits) throw new Error('down');
    const o = own(edits);
    body = o.out; items = o.list;
  } else {
    const r = await ask({ action: 'parse', page: want, prop: 'text|categories', redirects: '1', disableeditsection: '1', disablelimitreport: '1' });
    if (r.error) {
      if (/missingtitle|invalidtitle|pagecannotexist/.test(r.error.code)) {
        const called = index.pages.find(p => p.own && p.name?.toLowerCase() === want.toLowerCase());
        return called ? article(called.title) : write(want);
      }
      throw new Error('down');
    }
    title = r.parse.title;
    if (title !== want) {
      hit = mine(title);
      if (hit?.own) return article(title);
      history.replaceState(null, '', href(title, location.hash));
    }
    touchy = offLimits((r.parse.categories || []).map(c => c.category));
    body = h('div'); body.append(clean(r.parse.text));
    items = parts(body);
    if (hit) {
      edits = await file(hit);
      for (const e of edits?.edits || []) {
        const p = find(items, e);
        if (p) { apply(p, e.now); p.saved = e.now; p.key = e; }
      }
    }
  }
  locked = index.locked.includes(title);
  page = { title, touchy, body, name: hit?.name || title, facts: edits?.facts || [], had: (edits?.facts || []).map(r => [...r]), own: !!hit?.own, list: items };

  body.className = 'q-body';
  const past = git(`commits/main/edits/${slug(title)}.json`);
  tabs(['Page', href(title)],
    locked ? ['Locked'] : ['Edit', startEdit],
    ...(hit ? [['History', past]] : []));
  $('q-tools').replaceChildren(h('h2', {}, 'This page'), h('ul', {},
    h('li', {}, h('a', { href: git('issues/new?' + new URLSearchParams({ title: `[report] ${title}`, body: `What's wrong with this page?\n\n\n\n@${index.repo.split('/')[0]}` })) }, 'Report it'))));
  $('q-tools').hidden = false;
  const top = h('h1', {}, hit?.name || title);
  items.unshift({ el: top, was: title, now: hit?.name || title, name: true });
  show(hit?.name || title, top, h('p', { class: 'q-from' }, 'From Quackipedia, the encyclopedia anyone can duck up'),
    ...(touchy ? [h('p', { class: 'q-seen' }, 'I know you are gonna ruin this article. I see you.')] : []), body);
  contents(body);
  footer(title, !hit?.own);
  // Made-up facts stay out of search engines.
  document.head.append(h('meta', { name: 'robots', content: 'noindex' }));
  if (location.hash) try { $(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); } catch { /* odd link */ }
}

/** The part an edit belongs to. Wikipedia changes too, so when the exact
 *  paragraph is gone, one with mostly the same words will do. */
function find(items, e) {
  const same = items.filter(p => p.was === e.was);
  if (same.length) return same.find(p => p.n === (e.n || 0)) || same[0];
  if (e.was.length < 60) return null;
  const bag = s => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const a = bag(e.was);
  let best = null, top = 0.6;
  for (const p of items) {
    if (p.was.length < 40 || p.saved !== undefined) continue;
    const b = bag(p.was);
    let both = 0;
    for (const w of a) if (b.has(w)) both++;
    const score = both / (a.size + b.size - both);
    if (score > top) { top = score; best = p; }
  }
  return best;
}

function contents(body) {
  const heads = [...body.querySelectorAll('h2')].filter(x => x.id && !x.closest('table'));
  if (heads.length < 3) return;
  const toc = h('details', { class: 'q-toc' }, h('summary', {}, 'Contents'),
    h('ol', {}, ...heads.map(x => h('li', {}, h('a', { href: '#' + encodeURIComponent(x.id) }, x.textContent)))));
  toc.open = matchMedia('(min-width: 720px)').matches;
  heads[0].closest('.mw-heading, .q-part')?.before(toc);
  if (!toc.parentNode) heads[0].before(toc);
}

/** The form for a new page. Without a title it asks for one too. */
function write(title = '') {
  const bad = title && badTitle(title);
  tabs([title ? 'New page' : 'Make a page']);
  const name = h('input', { id: 'q-title', autocomplete: 'off', maxlength: 120, required: true });
  const box = h('textarea', { rows: 12, id: 'q-new', required: true, placeholder: `**${title || 'It'}** is a` });
  const say = h('p', { class: 'q-bad', role: 'alert' });
  const look = h('div', { class: 'q-body q-look', hidden: true });
  const save = async e => {
    e.preventDefault();
    say.textContent = '';
    const t = title || cleanTitle(name.value);
    const no = badTitle(t) || badSave({ page: t, text: box.value }, list);
    if (no) { flag(say, no, { page: t, text: box.value }); return; }
    if (!title) {
      const there = index.pages.some(p => p.title.toLowerCase() === t.toLowerCase()) ||
        await ask({ action: 'query', titles: t }).then(r => !r.query?.pages?.[0]?.missing, () => false);
      if (there) { say.replaceChildren('That page already exists. ', h('a', { href: href(t) }, `Go edit ${t}`)); return; }
    }
    send({ page: t, text: box.value }, say);
  };
  show(title || 'Make a page', h('h1', {}, title || 'Make a page'),
    h('p', {}, bad || (title ? 'This page doesn\'t exist yet. You can write it.' : 'Write about anything that doesn\'t have a page yet.')),
    ...(bad ? [] : [h('form', { class: 'q-write', onsubmit: save },
      ...(title ? [] : [h('label', { for: 'q-title' }, 'Title'), name]),
      h('label', { for: 'q-new' }, 'The article'), box, help(),
      h('p', { class: 'q-note' }, 'No private people. If it\'s someone you know, don\'t. Everybody gets 5 new pages a day.'), say,
      h('div', { class: 'q-row' }, h('button', {}, 'Save'),
        h('button', { type: 'button', class: 'q-plain', onclick: () => {
          look.replaceChildren(...own({ text: box.value.trim() || ' ' }).out.childNodes); look.hidden = false;
        } }, 'Preview')), look)]));
  footer(title, false);
}

/** Says what's wrong. When it's only the words, they can ask anyway: the
 *  bot still says no, but the owner can say ok. */
function flag(say, why, save, go = () => send(save, say)) {
  say.replaceChildren(why, ...(badSave(save, list, true) ? [] : [' ', h('button', { type: 'button', class: 'q-plain', onclick: () => { say.textContent = ''; go(); } }, 'It\'s a mistake, ask anyway')]));
}

const help = () => h('p', { class: 'q-note' }, h('code', {}, '[[Duck]]'), ' links to a page, ', h('code', {}, '[words](https://site.com)'), ' to a website, ', h('code', {}, '**bold**'), ', ', h('code', {}, '*italic*'), ', ', h('code', {}, '## Heading'), ' on its own line, ', h('code', {}, '[1]'), ' points at a reference. A blank line starts a new paragraph.');

async function search(q) {
  q = q.trim();
  const low = q.toLowerCase();
  const ours = index.pages.filter(p => `${p.title}\n${p.name || ''}`.toLowerCase().includes(low));
  const exact = ours.find(p => [p.title, p.name].some(t => t?.toLowerCase() === low));
  if (exact) return location.replace(href(exact.title));
  const r = await ask({ action: 'query', list: 'search', srsearch: q, srlimit: '20', srprop: 'snippet' });
  const theirs = r.query?.search || [];
  if (theirs[0]?.title.toLowerCase() === low) return location.replace(href(theirs[0].title));
  const text = s => new DOMParser().parseFromString(s, 'text/html').body.textContent;
  tabs(['Search']);
  show(q, h('h1', {}, 'Search'),
    h('ul', { class: 'q-list' }, ...ours.map(p => h('li', {}, h('a', { href: href(p.title) }, p.name || p.title))),
      ...theirs.filter(t => !ours.some(p => p.title === t.title)).map(t => h('li', {}, h('a', { href: href(t.title) }, t.title), h('span', {}, text(t.snippet))))),
    ...(badTitle(cleanTitle(q)) ? [] : [h('p', {}, 'Not here? ', h('a', { href: href(q) }, `Write "${cleanTitle(q)}"`), '.')]));
  footer('', false);
}

async function random() {
  const r = await ask({ action: 'query', list: 'random', rnnamespace: '0', rnlimit: '1' });
  location.replace(href(r.query.random[0].title));
}

async function front() {
  const go = t => h('a', { href: href(t) }, t);
  const day = Math.floor(Date.now() / 864e5);
  const pages = index.pages.filter(p => p.own);
  const pick = pages.length ? pages[day % pages.length] : null;
  const box = h('section', {}, h('h2', {}, 'Today\'s article'));
  tabs(['Main page']);
  show('', h('div', { class: 'q-hello' }, h('h1', {}, 'Welcome to ', go('Quackipedia'), ','),
      h('p', {}, 'the encyclopedia anyone can duck up. Say it ', h('i', {}, 'kwack-uh-PEE-dee-uh'), '.')),
    h('div', { class: 'q-front' }, box,
      h('section', {}, h('h2', {}, 'Recently improved'), recentList(index.pages.slice(0, 10)),
        h('h2', {}, 'How to help'),
        h('p', {}, 'Look something up, press Edit and click any part of the page. Good ones to start with: ', go('Duck'), ', ', go('Moon'), ', ', go('Bread'), ', ', go('Ohio'), '.'),
        h('p', {}, 'Got something new? ', h('a', { href: '?new=' }, 'Make a page'), '.'))));
  footer('', false);
  if (!pick) { box.append(h('p', {}, 'Nothing yet.')); return; }
  const f = await fetch(`edits/${slug(pick.title)}.json?v=${encodeURIComponent(pick.v)}`).then(r => r.json()).catch(() => null);
  if (!f?.text) return;
  box.append(...own({ text: f.text.split(/\n{2,}/).filter(p => !p.startsWith('#')).slice(0, 3).join('\n\n') }).out.childNodes,
    h('p', {}, h('a', { href: href(f.title) }, h('b', {}, `Read all about ${f.name || f.title}`))));
  box.querySelectorAll('.reference').forEach(x => x.remove());
}

const recentList = pages => pages.length ? h('ul', {}, ...pages.map(p => h('li', {}, h('a', { href: href(p.title) }, p.name || p.title),
  ...(p.at ? [h('span', { class: 'q-when' }, new Date(p.at * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))] : [])))) : h('p', {}, 'Nothing yet.');

function recent() {
  tabs(['Recent changes']);
  show('Recent changes', h('h1', {}, 'Recent changes'), recentList(index.pages),
    h('p', {}, h('a', { href: git('commits/main/edits') }, 'Every edit ever, on GitHub')));
  footer('', false);
}

// ---- editing ----------------------------------------------------------

let owners = new Map();        // a piece of the page -> the part it belongs to

/** Marks what can be clicked. A part can have more pieces once somebody
 *  added paragraphs to it. */
function mark(p) {
  for (const el of [p.el, ...(p.extra || [])]) {
    owners.set(el, p);
    el.classList.add('q-can');
    el.tabIndex = 0;
  }
}

function startEdit() {
  document.body.classList.add('q-editing');
  $('q-edit').disabled = true;
  $('q-tabs').firstChild.className = '';
  $('q-edit').parentNode.className = 'q-on';
  page.list.forEach(mark);
  main.append(tools());
  const hit = e => {
    if (e.target.closest('.q-box')) return;
    const el = e.target.closest('.q-can');
    if (!el || !owners.has(el)) return;
    if (e.type === 'keydown' && (e.key !== 'Enter' || e.target !== el)) return;
    e.preventDefault();
    open(owners.get(el));
  };
  main.addEventListener('click', hit);
  main.addEventListener('keydown', hit);
  drawBar();
}

/** Picking a picture: one from site/art, or one from Wikimedia Commons. */
function choose(put) {
  const mine = h('select', { 'aria-label': 'Picture' }, h('option', { value: '' }, 'Pick one'), ...(index.art || []).map(f => h('option', { value: f }, f)));
  const theirs = h('input', { 'aria-label': 'Wikimedia Commons file', placeholder: 'File:Duck.jpg' });
  const words = h('input', { 'aria-label': 'Caption', placeholder: 'What it says under the picture' });
  return h('div', { class: 'q-pick', hidden: true },
    h('p', {}, 'Your own art: ', h('a', { href: git('upload/main/site/art'), target: '_blank', rel: 'noopener' }, 'upload it to GitHub'), ', wait a minute, reload, then pick it here.'),
    mine, h('p', {}, 'Or one from ', h('a', { href: 'https://commons.wikimedia.org/', target: '_blank', rel: 'noopener' }, 'Wikimedia Commons'), ':'), theirs, h('p', {}, 'Caption:'), words,
    h('div', { class: 'q-row' }, h('button', { type: 'button', onclick: () => {
      const f = theirs.value.trim().replace(/^.*\/(?=File:)/i, '').replace(/^(?!File:)/i, 'File:');
      const file = mine.value ? `art/${mine.value}` : theirs.value.trim() ? f : '';
      if (file) put(`![${words.value.replace(/[\][\n]/g, '')}](${file})`);
    } }, 'Put it in')));
}

/** For pages of ours: a box, when there isn't one yet. */
function tools() {
  if (!page.own || page.facts.length) return '';
  return h('p', {}, h('button', { type: 'button', class: 'q-plain', onclick: e => {
    if (opened && !opened.finish()) return;
    e.target.parentNode.remove();
    const row = ['Species', ''];
    page.facts.push(row); drawFacts(); open(page.list.find(p => p.row === row && p.col === 1));
  } }, 'Add an info box'));
}

function drawFacts() {
  page.list = page.list.filter(p => !p.fact);
  page.body.querySelector(':scope > .infobox')?.remove();
  if (!page.facts.length) return;
  const f = factBox(page.name, page.facts);
  page.body.prepend(f.box);
  page.list.push(...f.cells);
  f.cells.forEach(mark);
}

let opened = null;

function open(p) {
  // Clicking somewhere else finishes the one that's open.
  if (opened && !opened.finish()) return;
  // Finishing one can draw the info box again, with new cells.
  if (p.fact) p = page.list.find(x => x.row === p.row && x.col === p.col);
  if (!p) return;
  const start = p.fact ? p.row[p.col] : p.name ? p.now : p.own ? p.now ?? p.was : p.now ?? toMarkup(p.el);
  const area = h('textarea', { 'aria-label': 'New text' });
  area.value = start;
  const say = h('p', { class: 'q-bad', role: 'alert' });
  let inside = null, row = null;
  const restore = () => {
    box.remove(); row?.remove();
    if (inside) p.el.replaceChildren(...inside);
    inside = null;
    p.extra?.forEach(x => { x.hidden = false; });
    p.el.hidden = p.now === '';
  };
  const close = () => { restore(); opened = null; if (!p.fact) mark(p); drawBar(); };
  const keep = text => {
    text = p.name || p.fact ? text.replace(/\s+/g, ' ').trim() : text.replace(/\r/g, '').trim();
    if (text !== start.trim()) {
      const next = p.fact && page.facts.map(r => r === p.row ? r.map((c, i) => i === p.col ? text : c) : r);
      const one = p.fact ? { page: page.title, facts: next, had: page.had } : p.name ? { page: page.title, name: text } : { page: page.title, edits: [edit(p, text)] };
      const bad = badSave(one, list);
      const put = () => {
        restore();
        if (p.fact) { p.row[p.col] = text; drawFacts(); changes.set('facts', true); return; }
        if (p.name) p.el.textContent = p.now = text; else apply(p, text);
        changes.set(p, text);
      };
      if (bad) { flag(say, bad, one, () => { put(); close(); }); box.scrollIntoView({ block: 'nearest' }); return false; }
      put();
    }
    close();
    return true;
  };
  const fit = () => { area.style.height = 'auto'; area.style.height = Math.max(64, area.scrollHeight + 4) + 'px'; };
  const small = /^(td|th|caption|figcaption)$/.test(p.el.localName);
  const pick = p.name ? '' : choose(text => {
    area.value = p.fact ? text : `${area.value.trimEnd()}\n\n${text}`.trim();
    fit(); area.focus();
  });
  const box = h('div', { class: 'q-box', onkeydown: e => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) keep(area.value);
  } }, area, say, h('div', { class: 'q-row' },
    h('button', { type: 'button', onclick: () => { if (keep(area.value) && !p.el.hidden) p.el.focus(); } }, 'Done'),
    ...(p.fact ? [h('button', { type: 'button', class: 'q-plain', onclick: () => {
      if (!keep(area.value)) return;
      const row = ['New', ''];
      page.facts.splice(page.facts.indexOf(p.row) + 1, 0, row);
      changes.set('facts', true); drawFacts(); open(page.list.find(x => x.row === row && x.col === 0));
    } }, 'Add a row')] : []),
    ...(p.name || small ? [] : [h('button', { type: 'button', class: 'q-plain', onclick: () => {
      area.value = area.value.trimEnd() + '\n\n';
      fit(); area.focus(); area.selectionStart = area.value.length;
    } }, p.el.localName === 'li' ? 'Add one under it' : 'Add a paragraph under it')]),
    ...(p.name || p.col === 0 || (small && !p.fact) || p.el.localName === 'li' ? [] : [h('button', { type: 'button', class: 'q-plain', onclick: e => { e.target.hidden = true; pick.hidden = false; } }, 'Add a picture')]),
    h('button', { type: 'button', class: 'q-plain', onclick: close }, 'Cancel'),
    ...(p.name ? [] : [h('button', { type: 'button', class: 'q-plain', onclick: () => {
      if (!p.fact) { keep(''); return; }
      close();
      page.facts.splice(page.facts.indexOf(p.row), 1);
      changes.set('facts', true); drawFacts(); drawBar();
    } }, p.fact ? 'Delete row' : 'Delete it')])), pick, ...(p.name || small ? [] : [help()]));
  opened = { p, finish: () => keep(area.value) };
  // The box opens right where the text is.
  if (/^(td|th)$/.test(p.el.localName)) {
    row = h('tr', {}, h('td', { colspan: 99 }, box));
    p.el.closest('tr').after(row);
  } else if (/^(li|dd|dt|caption|figcaption)$/.test(p.el.localName)) {
    inside = [...p.el.childNodes];
    p.el.replaceChildren(box);
  } else { p.el.before(box); p.el.hidden = true; }
  p.extra?.forEach(x => { x.hidden = true; });
  area.addEventListener('input', fit);
  fit(); area.focus();
  box.scrollIntoView({ block: 'nearest' });
  drawBar();
}

const edit = (p, now) => {
  const k = p.key || p;            // an edit that's already saved keeps its name
  return { was: k.was, ...(k.n ? { n: k.n } : {}), now };
};

function drawBar() {
  const n = changes.size;
  bar.hidden = false;
  bar.replaceChildren(
    h('span', {}, opened ? 'Press Done when you\'re happy with it' : n ? `${n} change${n === 1 ? '' : 's'}` : 'Click any part of the page to change it or add under it'),
    h('button', { type: 'button', disabled: !n || !!opened, onclick: () => {
      const top = [...changes].find(([p]) => p.name), rest = [...changes].filter(([p]) => p.el && !p.name);
      send({ page: page.title, ...(top ? { name: top[1] } : {}), ...(changes.has('facts') ? { facts: page.facts, had: page.had } : {}), ...(rest.length ? { edits: rest.map(([p, t]) => edit(p, t)) } : {}) });
    } }, 'Save'),
    h('button', { type: 'button', class: 'q-plain', onclick: () => { if (!n || confirm('Throw your changes away?')) { changes = new Map(); location.reload(); } } }, 'Stop editing'));
}

addEventListener('beforeunload', e => { if (changes.size) e.preventDefault(); });

/** GitHub keeps the edits: this fills in an issue, and the bot does the rest. */
function send(save, say) {
  const bad = badSave(save, list, true) || (save.edits?.length > MAX_EDITS ? 'Too many changes.' : '');
  if (bad) {
    if (say) say.textContent = bad; else alert(bad);
    return;
  }
  const body = `Press **Create** below to save this. It's on the page in about a minute.\n\n\`\`\`json\n${JSON.stringify(save, null, 1)}\n\`\`\`\n`;
  const url = b => git('issues/new?' + new URLSearchParams({ title: `[edit] ${save.page}`, body: b }));
  const long = url(body).length > 7500;       // GitHub refuses longer links
  const flagged = badSave(save, list) !== '';
  const slow = flagged || (!save.text && page?.touchy);
  const link = h('a', { class: 'q-go', href: long ? url('') : url(body), target: '_blank', rel: 'noopener' }, 'Open GitHub');
  const kids = [h('h2', {}, 'One more step'),
    h('p', {}, 'Edits are saved with GitHub, so you need an account there. ', long ? 'This one\'s big: copy it, open GitHub and paste it in the big box. Then press Create.' : 'It\'s all filled in already, just press Create.'),
    ...(slow ? [h('p', {}, flagged ? 'Unless this is your site, the bot says no first and the owner has to say ok.' : 'Edits to this page get a look before they show up.')] : [])];
  if (long) {
    const area = h('textarea', { rows: 5, readonly: true, 'aria-label': 'Your edit' });
    area.value = body;
    const copy = h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(body); copy.textContent = 'Copied'; } catch { area.select(); copy.textContent = 'Press Ctrl+C'; }
    } }, 'Copy');
    kids.push(area, copy, ' ');
  }
  link.addEventListener('click', () => { done.close(); wait(save, slow); });
  kids.push(link, ' ', h('button', { type: 'button', class: 'q-plain', onclick: () => done.close() }, 'Close'));
  done.replaceChildren(...kids);
  done.showModal();
}

/** Watches for a save to land, then leaves the editor and shows the page.
 *  Nothing is thrown away until it's really there. */
let waiting = 0;
function wait(save, slow) {
  const me = ++waiting, since = Date.now();
  const before = index.pages.find(p => p.title === save.page)?.v;
  const back = h('button', { type: 'button', class: 'q-plain', onclick: () => {
    waiting++;
    if (page) drawBar(); else bar.hidden = true;
  } }, 'Keep editing');
  const say = h('span', { role: 'status' }, 'Press Create on GitHub. This page updates by itself when it\'s saved.');
  bar.hidden = false;
  bar.replaceChildren(say, back);

  const landed = async () => {
    const now = await fetch(`edits/index.json?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json());
    const p = now.pages.find(x => x.title === save.page);
    if (p?.v === before) return false;
    if (!p || save.text !== undefined) return true;
    if (save.name !== undefined && (p.name || p.title) !== save.name) return false;
    const f = await fetch(`edits/${encodeURIComponent(slug(p.title))}.json?v=${encodeURIComponent(p.v)}`).then(r => r.json());
    // Somebody else's edit can land first, so look for this one.
    if (save.facts && JSON.stringify(f.facts || []) !== JSON.stringify(save.facts)) return false;
    return (save.edits || []).every(e => !e.now || e.now === e.was || (f.text !== undefined ? f.text.includes(e.now) : f.edits.some(x => x.was === e.was && x.now === e.now)));
  };
  let busy = false;
  const look = async () => {
    if (me !== waiting) { clearInterval(timer); document.removeEventListener('visibilitychange', look); return; }
    if (busy || document.hidden) return;
    busy = true;
    if (await landed().catch(() => false) && me === waiting) {
      changes = new Map();
      clearInterval(timer);
      if (save.text !== undefined) location.href = href(save.page); else location.reload();
      return;
    }
    busy = false;
    if (Date.now() - since > 18e4) say.replaceChildren(slow ? 'Still waiting for an OK. ' : 'It\'s not here yet. ', h('a', { href: git('issues?q=' + encodeURIComponent(`is:issue author:@me "[edit] ${save.page}"`)), target: '_blank', rel: 'noopener' }, 'See what GitHub says'));
  };
  const timer = setInterval(look, 6000);
  document.addEventListener('visibilitychange', look);
}

// ---- start ------------------------------------------------------------

$('q-search').addEventListener('submit', e => {
  e.preventDefault();
  location.href = '?find=' + encodeURIComponent(new FormData(e.target).get('find'));
});

try {
  index = await fetch('edits/index.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : index).catch(() => index);
  if (params.get('p')) await article(params.get('p'));
  else if (params.get('find')) { $('q-search').elements.find.value = params.get('find'); await search(params.get('find')); }
  else if (params.has('random')) await random();
  else if (params.has('recent')) recent();
  else if (params.has('new')) write();
  else await front();
} catch (e) {
  console.error(e);
  show('Hang on', h('h1', {}, 'Hang on'),
    h('p', {}, e.message === 'busy' ? 'Too many pages at once. Wait a minute and reload.' : 'That page didn\'t load. Check your internet and reload.'));
  footer('', false);
}
