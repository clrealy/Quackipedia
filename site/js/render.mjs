// Text in, page parts out. Nothing here ever sets innerHTML: Wikipedia's
// page is parsed off to the side and rebuilt from a short list of allowed
// tags, and people's edits only become text, links, bold and italics.
import { cleanTitle, picture, squash } from './common.mjs';

export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids);
  return e;
};

export const href = (title, anchor = '') => '?p=' + encodeURIComponent(cleanTitle(title).replace(/ /g, '_')).replace(/%2C/g, ',').replace(/%3A/g, ':') + anchor;

const TAGS = new Set(('p h2 h3 h4 h5 h6 ul ol li dl dt dd b strong i em u s sub sup small big br hr span div a img table caption thead tbody tfoot tr th td ' +
  'blockquote q cite abbr code pre kbd samp var figure figcaption section time ruby rt rp bdi bdo wbr ins del mark center').split(' '));
const DROP = 'style,script,link,meta,audio,video,iframe,object,form,input,.navbox,.navbox-styles,.ambox,.mw-editsection,.noprint,.sistersitebox,.side-box,.portalbar,.authority-control,.mw-empty-elt,.metadata,.mw-indicators,.mw-indicator,[id^="mw-indicator"],a[href*="Protection_policy"],.shortdescription,.toc,#toc,.mw-hidden-catlinks,.navbar,.infobox .navbar,.geo-nondefault,.mw-cite-backlink,.mw-jump-link,.printfooter,.catlinks,.stub,.asbox,.portal-bar,.sistersitelink,.pp-default,.mbox-small,.locmap .od,math,annotation';
const NOT_PAGES = /^(File|Image|Category|Template|Wikipedia|WP|Help|Portal|Special|Talk|User|Module|MediaWiki|Draft|Template talk|Wikipedia talk|User talk):/i;
const KEEP_CLASS = /^(infobox.*|wikitable|hatnote|reference|references.*|reflist.*|thumb.*|tright|tleft|floatright|floatleft|mw-halign-.*|mw-default-size|gallery.*|mwe-math.*|texhtml|nowrap|div-col|columns|quotebox|multiimage|tmulti|sortable|biota|mw-heading.*|frac|sr-only|plainlist|hlist|sidebar.*|navigation-not-searchable|vcard|vevent|mw-file-element)$/;

const imgUrl = s => {
  if (!s) return '';
  const u = s.startsWith('//') ? 'https:' + s : s;
  return /^https:\/\/((?:upload|thumb)\.wikimedia\.org|wikimedia\.org\/api\/rest_v1\/media\/math)\//.test(u) ? u : '';
};

/** Wikipedia's HTML -> a clean copy made of our own elements. */
export function clean(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(DROP).forEach(e => e.remove());
  const out = document.createDocumentFragment();
  copy(doc.body, out);
  return out;
}

function copy(from, to) {
  for (const n of from.childNodes) {
    if (n.nodeType === 3) { to.append(n.data); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.localName;
    if (!TAGS.has(tag)) { copy(n, to); continue; }
    if (/display:\s*none/i.test(n.getAttribute('style') || '')) continue;
    if (tag === 'a') {
      const raw = (n.getAttribute('href') || '').replace(/^(?:https:)?\/\/en\.wikipedia\.org(?=\/w)/, '');
      const m = /^(?:\.\/|\/wiki\/)([^#?]+)(#.*)?$/.exec(raw) || /^\/w\/index\.php\?title=([^&#]+)/.exec(raw);
      let title = '';
      try { title = m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : ''; } catch { /* a broken link */ }
      if (raw.startsWith('#')) { const a = h('a', { href: raw }); copy(n, a); to.append(a); }
      else if (/^(File|Image):/i.test(title)) {     // pictures link to who made them
        const a = h('a', { href: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')), rel: 'noopener', target: '_blank' });
        copy(n, a); to.append(a);
      } else if (title && !NOT_PAGES.test(title)) { const a = h('a', { href: href(title, m[2]) }); copy(n, a); to.append(a); }
      else copy(n, to);
      continue;
    }
    const e = document.createElement(tag);
    if (tag === 'img') {
      const src = imgUrl(n.getAttribute('src'));
      if (!src) continue;
      e.src = src; e.alt = n.getAttribute('alt') || ''; e.loading = 'lazy';
      for (const k of ['width', 'height']) if (/^\d{1,4}$/.test(n.getAttribute(k) || '')) e.setAttribute(k, n.getAttribute(k));
    }
    if (tag === 'td' || tag === 'th') for (const k of ['colspan', 'rowspan']) if (/^\d{1,3}$/.test(n.getAttribute(k) || '')) e.setAttribute(k, n.getAttribute(k));
    if (tag === 'ol' && /^\d{1,5}$/.test(n.getAttribute('start') || '')) e.setAttribute('start', n.getAttribute('start'));
    const id = n.getAttribute('id');
    if (id && !/^q-/i.test(id)) e.id = id;
    const cls = [...n.classList].filter(c => KEEP_CLASS.test(c));
    if (cls.length) e.className = cls.join(' ');
    copy(n, e);
    to.append(e);
  }
}

/** The words of a part, without its [1]s. This is how an edit finds its spot. */
export function words(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll('.reference').forEach(r => r.remove());
  return squash(c.textContent);
}

const EDITABLE = 'p,h2,h3,h4,h5,li,dd,dt,figcaption,caption,blockquote,.infobox th,.infobox td,.wikitable td,.wikitable th';

/** Every part of a page that can be edited, with a stable name. */
export function parts(root) {
  const seen = new Map(), out = [];
  for (const el of root.querySelectorAll(EDITABLE)) {
    if (el.querySelector('img,table,ul,ol,dl,p,div,figure') || el.parentElement.closest('p,li>p')) continue;
    const was = words(el);
    if (!was) continue;
    const n = seen.get(was) || 0;
    seen.set(was, n + 1);
    out.push({ el, was, n });
  }
  return out;
}

/** A part -> what's shown in the edit box. */
export function toMarkup(el) {
  const go = n => {
    if (n.nodeType === 3) return n.data.replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    if (n.classList.contains('reference')) return squash(n.textContent);
    const t = [...n.childNodes].map(go).join('');
    if (n.localName === 'br') return '\n';
    if (!t.trim()) return t;
    if (n.localName === 'a') {
      if (n.classList.contains('q-ext')) return `[${t}](${n.getAttribute('href')})`;
      const q = new URLSearchParams((n.getAttribute('href') || '').replace(/^[^?]*\?/, '')).get('p');
      if (!q || t.includes('[')) return t;
      const title = q.replace(/_/g, ' ');
      return title.toLowerCase() === t.toLowerCase() ? `[[${t}]]` : `[[${title}|${t}]]`;
    }
    const mark = { b: '**', strong: '**', i: '*', em: '*' }[n.localName];
    return mark ? t.replace(/^(\s*)([\s\S]*?)(\s*)$/, `$1${mark}$2${mark}$3`) : t;
  };
  return go(el).replace(/^\*\*([\s\S]*)\*\*$/, (m, x) => /^h\d$|^th$/.test(el.localName) ? x : m).trim();
}

/** One line of markup -> nodes. `refs` has the part's own [1]s. */
export function inline(text, refs = new Map()) {
  const out = document.createDocumentFragment();
  const re = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\*\*([^\n]+?)\*\*(?!\*)|\*([^*\n]+?)\*|(\[(?:\d{1,3}|[a-z]|note \d+)\])|(\n)|\[([^\][\n]+)\]\((https:\/\/[^\s()<>"]+)\)/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    out.append(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out.append(h('a', { href: href(m[1]) }, inline(m[2] ?? m[1], refs)));
    else if (m[3]) out.append(h('b', {}, inline(m[3], refs)));
    else if (m[4]) out.append(h('i', {}, inline(m[4], refs)));
    else if (m[5]) out.append(refs.get(m[5])?.cloneNode(true) || h('sup', { class: 'reference' }, m[5]));
    else if (m[8]) out.append(h('a', { href: m[8], class: 'q-ext', rel: 'noopener nofollow ugc', target: '_blank' }, inline(m[7], refs)));
    else out.append(h('br'));
  }
  out.append(text.slice(at));
  return out;
}

/** Puts new text into a part. An empty one goes away, and blank lines make
 *  more paragraphs. */
export function apply(part, now) {
  const { el } = part;
  if (part.own) {
    part.now = now;
    el.replaceChildren(...(now ?? part.was).split(/\n{2,}/).filter(Boolean).map(ownPart));
    el.hidden = now === '';
    return;
  }
  part.html ??= [...el.childNodes].map(n => n.cloneNode(true));
  part.extra?.forEach(e => e.remove());
  part.extra = [];
  part.now = now;
  if (now === null) { el.replaceChildren(...part.html.map(n => n.cloneNode(true))); el.hidden = false; return; }
  const box = h('div'); box.append(...part.html.map(n => n.cloneNode(true)));
  const refs = new Map([...box.querySelectorAll('.reference')].map(r => [squash(r.textContent), r]));
  const many = /^(p|h\d|li|blockquote)$/.test(el.localName);
  const paras = many ? now.trim().split(/\n{2,}/) : [now.trim().replace(/\n{2,}/g, '\n')];
  el.replaceChildren(el.localName === 'p' && picture(paras[0]) ? figure(picture(paras[0])) : inline(paras[0], refs));
  el.hidden = !now.trim();
  let last = el;
  for (const p of paras.slice(1)) {
    const x = el.localName !== 'li' && (/^#{2,3} /.test(p) || picture(p)) ? ownPart(p) : h(el.localName === 'li' ? 'li' : 'p', {}, inline(p, refs));
    last.after(x); last = x; part.extra.push(x);
  }
}

const noted = { get: m => h('sup', { class: 'reference' }, h('a', { href: '#cite_note-' + m.slice(1, -1) }, m)) };
function ownPart(text) {
  const p = picture(text);
  if (p) return figure(p);
  // [1] Where it's from
  const lines = text.split('\n').map(l => /^\[(\d{1,3})\] +(.+)$/.exec(l.trim()));
  if (lines.every(Boolean)) return h('div', { class: 'q-refs' }, ...lines.map(l => h('div', { id: `cite_note-${l[1]}` }, h('span', {}, `${l[1]}.`), h('span', {}, inline(l[2])))));
  const m = /^(#{2,3}) +(.+)$/.exec(text);
  return m ? h(m[1].length === 2 ? 'h2' : 'h3', { id: squash(m[2]).replace(/ /g, '_').replace(/^q-/i, '') }, inline(m[2])) : h('p', {}, inline(text, noted));
}

/** A picture and who made it. */
function pic({ file, caption }) {
  const mine = /^art\//i.test(file), name = encodeURIComponent(file.replace(/^(art\/|File:)/i, '').trim().replace(mine ? /$^/ : / /g, '_'));
  const img = h('img', { alt: caption || file.replace(/^\w+[/:]/, ''), src: mine ? `art/${name}` : `https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=500` });
  return [mine ? img : h('a', { href: `https://commons.wikimedia.org/wiki/File:${name}`, target: '_blank', rel: 'noopener' }, img), caption];
}
const figure = p => { const [img, caption] = pic(p); return h('figure', { class: 'q-pic' }, img, ...(caption ? [h('figcaption', {}, inline(caption))] : [])); };

/** The info box of a page of ours, and its cells for editing. */
export function factBox(title, facts) {
  const body = h('tbody', {}, h('tr', {}, h('th', { colspan: 2, class: 'infobox-above' }, title))), cells = [];
  for (const row of facts) {
    const p = picture(row[1]);
    if (p) {
      const [img, caption] = pic(p), el = h('td', { colspan: 2, class: 'infobox-image' }, img, ...(caption ? [h('div', { class: 'infobox-caption' }, inline(caption))] : []));
      cells.push({ el, row, col: 1, fact: true });
      body.append(h('tr', {}, el));
      continue;
    }
    const els = [h('th', {}, inline(row[0])), h('td', {}, inline(row[1] || '\u00a0'))];
    els.forEach((el, col) => cells.push({ el, row, col, fact: true }));
    body.append(h('tr', {}, ...els));
  }
  return { box: h('table', { class: 'infobox' }, body), cells };
}

/** A page of ours (edits/x.json with `text`) -> nodes + its editable parts. */
export function own(page) {
  const out = h('div'), list = [], seen = new Map();
  if (page.facts?.length) {
    const f = factBox(page.name || page.title, page.facts);
    out.append(f.box); list.push(...f.cells);
  }
  for (const was of page.text.split(/\n{2,}/)) {
    const el = h('div', { class: 'q-part' }, ownPart(was));
    out.append(el);
    const n = seen.get(was) || 0;
    seen.set(was, n + 1);
    list.push({ el, was, n, markup: was, own: true });
  }
  return { out, list };
}
