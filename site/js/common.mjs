// Shared by the site and the bot, so both always agree on the rules.

export const MAX_TEXT = 6000;      // one paragraph's new text
export const MAX_PAGE = 30000;     // a page that isn't on Wikipedia
export const MAX_EDITS = 20;       // changes in one save

/** Pages where an edit needs an OK first, going by Wikipedia's categories: people
 *  who are alive or died in the last ten years, and real tragedies. */
export function offLimits(categories, year = new Date().getFullYear()) {
  const recent = y => y > year - 11 && y <= year + 1;
  return categories.some(c => {
    c = String(c).replace(/^Category:/, '').replace(/_/g, ' ');
    if (/^(possibly )?living people$/i.test(c)) return true;
    const died = /^(\d{4}) deaths$/.exec(c);
    if (died) return recent(+died[1]);
    if (/fiction|films?\b|novels?\b|songs?\b|albums?\b|games?\b|television|episodes?\b|plays?\b|comics/i.test(c)) return false;
    if (/genocide|holocaust|massacre|mass murder|mass shooting|school shooting|suicide|child abuse|sexual abuse|lynching/i.test(c)) return true;
    const y = /\b(\d{4})\b/.exec(c);
    return !!y && recent(+y[1]) && /murder|crimes|shooting|terror|assassinat|killing|disasters|accidents|attacks/i.test(c);
  });
}

/** "john_smith " -> "John smith", the way Wikipedia writes titles. */
export function cleanTitle(t) {
  t = String(t ?? '').normalize('NFC').replace(/[_\s]+/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Why a title can't be used, or ''. */
export function badTitle(t) {
  if (!t) return 'The page needs a title.';
  if (/[#<>[\]|{}\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/.test(t)) return 'Titles can\'t have any of these: # < > [ ] | { }';
  if (/^(file|image|category|template|wikipedia|help|portal|special|talk|user|module|mediawiki|draft)( talk)?:/i.test(t)) return 'That kind of page can\'t be edited.';
  if (slug(t).length > 180) return 'That title is too long.';
  return '';
}

/** A title as a file name: safe on every system, and never a path. */
export function slug(t) {
  let out = '';
  for (const b of new TextEncoder().encode(cleanTitle(t).replace(/ /g, '_'))) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9_-]/.test(c) ? c : '~' + b.toString(16).padStart(2, '0');
  }
  return out;
}

export const squash = s => String(s ?? '').replace(/\s+/g, ' ').trim();

export function hash(s) {            // cyrb53
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const LOOKALIKE = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i',
  'а': 'a', 'е': 'e', 'о': 'o', 'і': 'i', 'ї': 'i', 'с': 'c', 'р': 'p', 'к': 'k', 'н': 'h', 'т': 't', 'у': 'y', 'х': 'x', 'ѕ': 's' };

/** Every word, with fancy letters, 1337 and s.p.a.c.i.n.g undone. */
export function words(text) {
  const toks = String(text ?? '').replace(/\*+/g, '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f\u200b-\u200f\u00ad\u2060\ufeff]/g, '').split(/[\s,;:"“”()[\]/]+/)
    .map(w => [...w.replace(/^[!|.?*'-]+|[!|.?*'-]+$/g, '')].map(c => LOOKALIKE[c] ?? c).join('').replace(/[^a-z]/g, '').replace(/(.)\1{2,}/g, '$1$1'))
    .filter(Boolean);
  const out = [...toks];
  let run = '';
  for (const w of [...toks, '--']) {
    if (w.length === 1) run += w;
    else { if (run.length > 2) out.push(run); run = ''; }
  }
  return out;
}

/** How many blocked words are in the text. `list` is a Set of hashes. */
export function slurs(text, list) {
  let n = 0;
  for (const w of words(text)) {
    if ([w, w.replace(/s$/, ''), w.replace(/z$/, ''), w.replace(/ed$/, ''), w.replace(/ing$/, '')].some(x => list.has(hash(x)))) n++;
  }
  return n;
}

const PRIVATE = [
  [/[\w.+-]+@[\w-]+\.[a-z]{2,}/gi, 'an email address'],
  [/(?<![\d-])(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\d-])/g, 'a phone number'],
  [/\b\d{3}-\d{2}-\d{4}\b/g, 'an ID number'],
  [/\b\d{1,5}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][\w'-]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Boulevard|Blvd|Circle|Cir|Way|Place|Pl)\b\.?/g, 'a street address'],
  [/https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|gg|xyz|ru|co|me|ly|app|dev|shop|bet|casino|info|biz|tv)\b/gi, 'a web link'],
];

/** [words](https://site.com) -> the site. The bot looks at each one. */
const LINK = /\[([^\][\n]+)\]\((https:\/\/[^\s()<>"]+)\)/g;
export const links = s => [...new Set([...String(s ?? '').matchAll(LINK)].map(m => m[2]))];

/** ![caption](art/duck.png) or ![caption](File:Duck.jpg), alone in its paragraph.
 *  art/ is site/art in the repo, File: is Wikimedia Commons. */
const PIC = /^!\[([^\]\n]*)\]\(((?:art\/|File:)[^/\\<>"|#?\n]+\.(?:png|jpe?g|gif|webp|svg))\)$/i;
export const picture = s => { const m = PIC.exec(String(s ?? '').trim()); return m && { caption: m[1], file: m[2] }; };
export const pictures = s => String(s ?? '').split('\n').map(picture).filter(Boolean).map(p => p.file);

/** What's wrong with new text, or ''. Only what the change ADDS counts:
 *  an article that already has a phone number in it can still be edited. */
export function badText(now, was, list, force) {
  if (typeof now !== 'string' || typeof was !== 'string') return 'That change is broken. Try it again from the site.';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/.test(now)) return 'There are hidden characters in that text.';
  if (force) return '';          // the owner looked at it and said ok
  now = now.replace(LINK, '$1 '); was = was.replace(LINK, '$1 ');
  if (slurs(now, list) > slurs(was, list)) return 'That has a slur in it. You can write almost anything here, just not that.';
  for (const [re, what] of PRIVATE) {
    if ((now.match(re) || []).length > (was.match(re) || []).length) return what === 'a web link' ? 'Links to websites go like this: [words](https://site.com)' : `That adds ${what}, which isn't allowed here.`;
  }
  return '';
}

/** Checks a whole save. Returns what's wrong, or ''. With `force` only
 *  things that can't work at all count, not what the words say. */
export function badSave(save, list, force = false) {
  if (!save || typeof save !== 'object' || Array.isArray(save)) return 'That save is broken. Try it again from the site.';
  if (typeof save.page !== 'string') return 'The page needs a title.';
  const t = badTitle(save.page) || badText(save.page, '', list, force);
  if (t) return t;
  if (save.text !== undefined) {
    if (typeof save.text !== 'string' || !save.text.trim()) return 'The page is empty.';
    if (save.text.length > MAX_PAGE) return 'That page is too long.';
    return badText(save.text, '', list, force);
  }
  if (save.name !== undefined) {
    if (typeof save.name !== 'string' || !squash(save.name)) return 'The page needs a title.';
    if (save.name.length > 150) return 'That title is too long.';
    const n = badText(save.name, save.page, list, force);
    if (n) return n;
    if (save.edits === undefined && save.facts === undefined) return '';
  }
  // The info box of a page of ours: the whole new one, and what it was.
  if (save.facts !== undefined) {
    const ok = f => Array.isArray(f) && f.length <= 40 && f.every(r => Array.isArray(r) && r.length === 2 && r.every(c => typeof c === 'string' && c.length <= 500));
    if (!ok(save.facts) || !ok(save.had)) return 'That info box is broken. Try it again from the site.';
    if (!save.facts.every(r => r[0].trim())) return 'Every row in the box needs a name.';
    const all = f => f.flat().join('\n'), b = badText(all(save.facts), all(save.had), list, force);
    if (b) return b;
    if (save.edits === undefined) return '';
  }
  if (!Array.isArray(save.edits) || !save.edits.length) return 'Nothing was changed.';
  if (save.edits.length > MAX_EDITS) return `That's too many changes at once. ${MAX_EDITS} is the most.`;
  for (const e of save.edits) {
    if (!e || typeof e.was !== 'string' || typeof e.now !== 'string' || !e.was.trim()) return 'That change is broken. Try it again from the site.';
    if (e.n !== undefined && !(Number.isInteger(e.n) && e.n > 0 && e.n < 5000)) return 'That change is broken. Try it again from the site.';
    if (e.now.length > MAX_TEXT || e.was.length > 20000) return 'One of those paragraphs is too long.';
    const b = badText(e.now, e.was, list, force);
    if (b) return b;
  }
  return '';
}

/** The save out of an issue's text. */
export function readSave(body) {
  const m = /```(?:json|quack)?\s*\n([\s\S]*?)\n```/.exec(String(body ?? '').replace(/\r/g, ''));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

/** Puts a checked save on top of the page's file (or null). Returns the new
 *  file, null when nothing is left of it, or a string saying what's wrong. */
export function merge(file, save) {
  if (save.text !== undefined) {
    if (file) return 'Somebody already made that page. Open it and edit it there.';
    return { title: save.page, text: save.text.trim() };
  }
  // The name is only what the page is called on top. Its address stays.
  if (save.name !== undefined) {
    const { name, ...rest } = file || { title: save.page, edits: [] };
    file = squash(save.name) === save.page ? rest : { title: rest.title, name: squash(save.name), ...rest };
  }
  if (save.facts !== undefined) {
    if (file?.text === undefined) return 'That page doesn\'t have an info box like that.';
    if (JSON.stringify(file.facts || []) !== JSON.stringify(save.had)) return 'Somebody changed the info box while you were editing. Reload the page and try again.';
    const { title, name, facts, ...rest } = file;
    file = { title, ...(name ? { name } : {}), ...(save.facts.length ? { facts: save.facts } : {}), ...rest };
  }
  const changes = save.edits || [];
  if (file?.text !== undefined) {
    const paras = file.text.split(/\n{2,}/);
    for (const e of changes) {
      let seen = 0;
      const i = paras.findIndex(p => p === e.was && seen++ === (e.n || 0));
      if (i < 0) return 'Somebody changed that part while you were editing. Reload the page and try again.';
      paras[i] = e.now.trim();
    }
    const text = paras.filter(Boolean).join('\n\n');
    if (!text) return 'That would leave the page empty.';
    if (text.length > MAX_PAGE) return 'That page would get too long.';
    return { ...file, text };
  }
  const edits = [...(file?.edits || [])];
  for (const e of changes) {
    const i = edits.findIndex(x => x.was === e.was && (x.n || 0) === (e.n || 0));
    const same = e.now.trim() === e.was;
    const entry = { was: e.was, ...(e.n ? { n: e.n } : {}), now: e.now.trim() };
    if (i >= 0) edits.splice(i, 1, ...(same ? [] : [entry]));
    else if (!same) edits.push(entry);
  }
  return edits.length || file?.name ? { title: save.page, ...(file?.name ? { name: file.name } : {}), edits } : null;
}
