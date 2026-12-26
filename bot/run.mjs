// Turns "[edit] …" issues into commits. Runs in GitHub Actions (edits.yml).
// Every run goes through ALL open edit issues, so nothing is lost when a
// queued run gets replaced by a newer one.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { badSave, cleanTitle, hash, links, merge, offLimits, pictures, readSave, slug } from '../site/js/common.mjs';
import { scan } from './links.mjs';
import list from '../site/js/words.mjs';

const REPO = process.env.GITHUB_REPOSITORY;
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const WIKI = process.env.QUACK_WIKI || 'https://en.wikipedia.org/w/api.php';
const BOT = 'github-actions[bot]';
const PER_HOUR = 20;                 // edits from one person
const PAGES_A_DAY = 5;               // new pages from one person
const CROWD = 60;                    // edits an hour from everybody; after that they wait for an OK
const NEW_ACCOUNT = 3 * 864e5;       // GitHub accounts younger than this wait for an OK
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const lines = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function gh(path, method = 'GET', body, top = false) {
  const r = await fetch(`${API}/${top ? '' : `repos/${REPO}/`}${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'Quackipedia' },
  });
  if (!r.ok) throw new Error(`GitHub said ${r.status} to ${method} ${path}`);
  return r.status === 204 ? null : r.json();
}

/** What Wikipedia knows about a title. Throws when it can't be asked. */
async function wiki(title) {
  const q = new URLSearchParams({ action: 'query', prop: 'categories', redirects: '1', format: 'json', formatversion: '2', titles: title, cllimit: 'max' });
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${WIKI}?${q}`, { headers: { 'user-agent': `Quackipedia (https://github.com/${REPO})` } });
      if (!r.ok) throw new Error(`Wikipedia said ${r.status}`);
      const p = (await r.json()).query?.pages?.[0];
      if (!p) throw new Error('Wikipedia sent something odd');
      return { title: p.title, missing: !!p.missing || !!p.invalid, touchy: offLimits((p.categories || []).map(c => c.title)) };
    } catch (e) {
      if (i >= 3) throw e;
      await sleep((process.env.QUACK_FAST ? 1 : 4000) * 2 ** i);
    }
  }
}

const settings = { mode: 'open', ...JSON.parse(fs.readFileSync('bot/settings.json', 'utf8')) };
const MARK = '<!-- quack:';
const isEdit = i => !i.pull_request && /^\[edit\]/i.test(i.title);
const boss = x => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(x.author_association);

/** What the owner said about an edit that's waiting: 'ok', 'no', 'changed'
 *  (it was edited after it was put up for a look), 'waiting' or 'new'. */
async function verdict(issue) {
  if (!issue.comments) return 'new';
  const all = await gh(`issues/${issue.number}/comments?per_page=100`);
  const at = all.findLastIndex(c => c.user.login === BOT && c.body.includes(MARK));
  if (at < 0) return 'new';
  const said = all.slice(at + 1).filter(c => boss(c) && /^\s*(ok|yes|no)\b/i.test(c.body)).at(-1);
  if (!said) return 'waiting';
  if (/^\s*no/i.test(said.body)) return 'no';
  return all[at].body.includes(`${MARK}${hash(issue.body || '')} `) ? 'ok' : 'changed';
}

async function judge(issue, crowded, force = false) {
  const who = issue.user.login, trusted = force || boss(issue);
  if (!force && lines('bot/banned.json').some(u => u.toLowerCase() === who.toLowerCase())) return { no: 'This account can\'t edit Quackipedia.' };
  if (settings.mode === 'closed' && !trusted) return { no: 'Editing is off right now. Come back later.' };
  const save = readSave(issue.body);
  if (!save) return { no: 'I couldn\'t find an edit in this issue. Use the edit button on the site, it fills this in for you.' };
  save.page = cleanTitle(save.page);
  const bad = badSave(save, list, trusted);
  if (bad) return { no: bad };
  const path = () => `edits/${slug(save.page)}.json`;
  const read = () => fs.existsSync(path()) ? JSON.parse(fs.readFileSync(path(), 'utf8')) : null;
  let file = read(), look = '';
  if (file?.text === undefined) {
    const w = await wiki(save.page);
    if (save.text !== undefined && !w.missing) return { no: 'That page already exists. Open it and edit it there.' };
    if (save.text === undefined) {
      if (w.missing) return { no: 'That page doesn\'t exist.' };
      save.page = w.title;
      file = read();
    }
    if (w.touchy) look = 'This one\'s about a real person or something serious';
  }
  if (lines('bot/locked.json').some(t => cleanTitle(t) === save.page) && !trusted) return { no: 'That page is locked.' };
  // Websites that weren't on the page already get checked.
  if (!force) {
    const had = new Set(links(JSON.stringify(file || {}).replace(/\\"/g, '"')));
    const fresh = links([save.text, ...(save.edits || []).map(e => e.now), ...(save.facts || []).flat()].join('\n')).filter(l => !had.has(l));
    if (fresh.length > 5) return { no: 'That\'s a lot of links. 5 at a time is the most.' };
    const seen = pictures([file?.text, ...(file?.edits || []).map(e => e.now), ...(file?.facts || []).flat()].join('\n'));
    for (const f of pictures([save.text, ...(save.edits || []).map(e => e.now), ...(save.facts || []).flat()].join('\n'))) {
      if (seen.includes(f)) continue;
      if (/^art\//i.test(f)) { if (!fs.existsSync(`site/art/${f.slice(4)}`)) return { no: `There's no picture called ${f.slice(4)}. It has to be uploaded first.` }; }
      else if (!trusted) look ||= 'There\'s a new picture in it';
    }
    for (const l of fresh) {
      const r = await scan(l);
      if (r.smite && !trusted) return { no: `${r.smite} You're banned from Quackipedia.`, smite: true };
      if (r.smite || r.no) return { no: r.smite || r.no };
      if (r.look && !trusted) look ||= r.look;
    }
  }
  const out = merge(file, save);
  if (typeof out === 'string') return { no: out };
  if (!trusted) {
    if (save.text !== undefined && copies(save.text)) return { no: 'Somebody already made that exact page.' };
    if (save.text !== undefined && ++made[who] > PAGES_A_DAY) return { no: `${PAGES_A_DAY} new pages a day is the most. Try again tomorrow.` };
    if (settings.mode === 'approve') look ||= 'Every edit gets a look right now';
    if (crowded) look ||= 'There are a lot of edits right now';
    if (!look) {
      const age = Date.now() - new Date((await gh(`users/${encodeURIComponent(who)}`, 'GET', undefined, true)).created_at);
      if (age < NEW_ACCOUNT) look = 'Your GitHub account is really new';
    }
    if (look) {
      const v = await verdict(issue);
      if (v === 'no') return { no: 'Not this one, sorry.' };
      if (v === 'changed') return { no: 'This was changed after it was put up for a look. Make it again from the site.' };
      if (v === 'waiting') return { wait: '' };
      if (v === 'new') return { wait: `${look}, so it needs an OK first.\n\n${MARK}${hash(issue.body || '')} -->` };
    }
  }
  return { page: save.page, path: path(), out };
}

/** The same page under another name. */
const squeeze = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function copies(text) {
  return fs.readdirSync('edits').some(f => squeeze(JSON.parse(fs.readFileSync(`edits/${f}`, 'utf8')).text || '') === squeeze(text));
}

const todo = [];
for (let p = 1; p <= 10; p++) {
  const got = await gh(`issues?state=open&sort=created&direction=asc&per_page=100&page=${p}`);
  todo.push(...got.filter(isEdit));
  if (got.length < 100) break;
}
const hourAgo = new Date(Date.now() - 36e5).toISOString(), dayAgo = new Date(Date.now() - 864e5).toISOString();
const old = [];
const refused = [];
for (let p = 1; p <= 3; p++) {
  const got = await gh(`issues?state=closed&since=${dayAgo}&per_page=100&page=${p}`);
  refused.push(...got.filter(i => isEdit(i) && i.state_reason === 'not_planned' && i.comments > 1));
  old.push(...got.filter(i => isEdit(i) && i.created_at > dayAgo));
  if (got.length < 100) break;
}
const counts = {}, made = {};
let total = 0;
for (const i of old) {
  const who = i.user.login;
  made[who] ??= 0; counts[who] ??= 0;
  if (i.state_reason === 'completed' && readSave(i.body)?.text !== undefined) made[who]++;
  if (i.created_at > hourAgo) { counts[who]++; total++; }
}
function ban(who, on) {
  const now = lines('bot/banned.json'), rest = now.filter(u => u.toLowerCase() !== who.toLowerCase());
  if (on === (rest.length < now.length)) return;
  fs.writeFileSync('bot/banned.json', JSON.stringify(on ? [...rest, who] : rest, null, 1) + '\n');
  git('add', 'bot/banned.json');
  git('commit', '-q', '-m', `${on ? 'Ban' : 'Unban'} ${who}`);
}

const done = [];
let handled = 0;
let pinged = todo.some(i => i.comments);

// The bot said no, but the owner said ok under it: then it goes in.
const forced = new Set();
for (const issue of refused.slice(0, 30)) {
  try {
    const v = await verdict(issue);
    if (v === 'ok') { forced.add(issue.number); todo.unshift(issue); }
    if (v === 'changed') await gh(`issues/${issue.number}/comments`, 'POST', { body: `This was changed after I said no. Have another look, then say ok again.\n\n${MARK}${hash(issue.body || '')} -->` });
  } catch (e) { console.log(`#${issue.number}: ${e.message}`); }
}

for (const issue of todo) {
  if (handled >= 60) break;            // the rest get the next run
  const who = issue.user.login;
  counts[who] ??= 0; made[who] ??= 0;
  let v;
  try {
    if (forced.has(issue.number)) v = await judge(issue, false, true);
    else v = ++counts[who] > PER_HOUR && !boss(issue) ? { no: 'That\'s a lot of edits. Take a break and try again in an hour.' } : await judge(issue, ++total > CROWD);
    if (v.wait) {
      // One email for the owner, not one per edit: nobody gets pinged again
      // until everything that's waiting has been looked at.
      await gh(`issues/${issue.number}/comments`, 'POST', { body: pinged ? v.wait : `@${REPO.split('/')[0]} ${v.wait}` });
      pinged = true;
    }
  } catch (e) {
    // Can't check it right now: leave it open, the hourly run tries again.
    console.log(`#${issue.number}: ${e.message}`);
    continue;
  }
  if (v.wait !== undefined) { console.log(`#${issue.number}: waiting for an OK`); continue; }
  handled++;
  if (v.no) {
    console.log(`#${issue.number}: ${v.no}`);
    if (v.smite) ban(who, true);
    done.push([issue.number, `${v.no}\n\n${MARK}${hash(issue.body || '')} -->`, 'not_planned']);
    continue;
  }
  if (forced.has(issue.number)) ban(who, false);     // it was a mistake
  if (v.out) fs.writeFileSync(v.path, JSON.stringify(v.out, null, 1) + '\n');
  else fs.rmSync(v.path, { force: true });
  git('add', '-A', 'edits');
  if (git('diff', '--cached', '--name-only')) {
    git('commit', '-q', `--author=${who} <${issue.user.id}+${who}@users.noreply.github.com>`, '-m', `${v.page}\n\nIssue #${issue.number}`);
  }
  console.log(`#${issue.number}: saved ${v.path}`);
  done.push([issue.number, '', 'completed']);
}

if (!process.env.QUACK_NO_PUSH && git('log', '--oneline', '@{u}..HEAD')) {
  // Somebody may have pushed in the meantime.
  for (let i = 0; ; i++) {
    try { git('push', '-q'); break; } catch (e) {
      if (i >= 3) throw e;
      git('pull', '-q', '--rebase');
    }
  }
}
// Only say "saved" once it really is.
for (const [n, text, reason] of done) {
  try {
    if (text) await gh(`issues/${n}/comments`, 'POST', { body: text });   // no comment when it worked: that's one email less
    await gh(`issues/${n}`, 'PATCH', { state: 'closed', state_reason: reason });
  } catch (e) { console.log(`#${n}: ${e.message}`); }
}
