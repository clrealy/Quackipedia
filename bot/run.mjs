// Turns "[edit] …" issues into commits. Runs in GitHub Actions (edits.yml).
// Every run goes through ALL open edit issues, so nothing is lost when a
// queued run gets replaced by a newer one.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { badSave, cleanTitle, merge, readSave, slug } from '../site/js/common.mjs';
import list from '../site/js/words.mjs';

const REPO = process.env.GITHUB_REPOSITORY;
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const WIKI = process.env.QUACK_WIKI || 'https://en.wikipedia.org/w/api.php';
const PER_HOUR = 20;
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const lines = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function gh(path, method = 'GET', body) {
  const r = await fetch(`${API}/repos/${REPO}/${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'Quackipedia' },
  });
  if (!r.ok) throw new Error(`GitHub said ${r.status} to ${method} ${path}`);
  return r.status === 204 ? null : r.json();
}

/** What Wikipedia knows about a title. Throws when it can't be asked. */
async function wiki(title) {
  const q = new URLSearchParams({ action: 'query', prop: 'categories', redirects: '1', format: 'json', formatversion: '2', titles: title,
    clcategories: 'Category:Living people|Category:Possibly living people' });
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${WIKI}?${q}`, { headers: { 'user-agent': `Quackipedia (https://github.com/${REPO})` } });
      if (!r.ok) throw new Error(`Wikipedia said ${r.status}`);
      const p = (await r.json()).query?.pages?.[0];
      if (!p) throw new Error('Wikipedia sent something odd');
      return { title: p.title, missing: !!p.missing || !!p.invalid, living: !!p.categories?.length };
    } catch (e) {
      if (i >= 3) throw e;
      await sleep((process.env.QUACK_FAST ? 1 : 4000) * 2 ** i);
    }
  }
}

async function judge(issue) {
  if (lines('bot/banned.json').some(u => u.toLowerCase() === issue.user.login.toLowerCase())) return { no: 'This account can\'t edit Quackipedia.' };
  const save = readSave(issue.body);
  if (!save) return { no: 'I couldn\'t find an edit in this issue. Use the edit button on the site, it fills this in for you.' };
  save.page = cleanTitle(save.page);
  const bad = badSave(save, list);
  if (bad) return { no: bad };
  const path = () => `edits/${slug(save.page)}.json`;
  let file = fs.existsSync(path()) ? JSON.parse(fs.readFileSync(path(), 'utf8')) : null;
  if (file?.text === undefined) {
    const w = await wiki(save.page);
    if (w.living) return { no: 'That page is about a living person, so it\'s locked.' };
    if (save.text !== undefined && !w.missing) return { no: 'That page already exists. Open it and edit it there.' };
    if (save.text === undefined) {
      if (w.missing) return { no: 'That page doesn\'t exist.' };
      save.page = w.title;
      file = fs.existsSync(path()) ? JSON.parse(fs.readFileSync(path(), 'utf8')) : null;
    }
  }
  if (lines('bot/locked.json').some(t => cleanTitle(t) === save.page)) return { no: 'That page is locked.' };
  const out = merge(file, save);
  if (typeof out === 'string') return { no: out };
  return { page: save.page, path: path(), out };
}

const all = [];
for (let p = 1; p <= 5; p++) {
  const got = await gh(`issues?state=open&sort=created&direction=asc&per_page=100&page=${p}`);
  all.push(...got);
  if (got.length < 100) break;
}
const todo = all.filter(i => !i.pull_request && /^\[edit\]/i.test(i.title));
const since = new Date(Date.now() - 36e5).toISOString();
const counts = {};
const done = [];

for (const issue of todo) {
  const who = issue.user.login;
  let v;
  try {
    counts[who] ??= (await gh(`issues?state=closed&creator=${encodeURIComponent(who)}&since=${since}&per_page=100`))
      .filter(i => /^\[edit\]/i.test(i.title) && i.created_at > since).length;
    v = ++counts[who] > PER_HOUR ? { no: 'That\'s a lot of edits. Take a break and try again in an hour.' } : await judge(issue);
  } catch (e) {
    // Can't check it right now: leave it open, the hourly run tries again.
    console.log(`#${issue.number}: ${e.message}`);
    continue;
  }
  if (v.no) {
    console.log(`#${issue.number}: ${v.no}`);
    done.push([issue.number, v.no, 'not_planned']);
    continue;
  }
  if (v.out) fs.writeFileSync(v.path, JSON.stringify(v.out, null, 1) + '\n');
  else fs.rmSync(v.path, { force: true });
  git('add', '-A', 'edits');
  if (git('diff', '--cached', '--name-only')) {
    git('commit', '-q', `--author=${who} <${issue.user.id}+${who}@users.noreply.github.com>`, '-m', `${v.page}\n\nIssue #${issue.number}`);
  }
  console.log(`#${issue.number}: saved ${v.path}`);
  done.push([issue.number, 'Saved. It\'s on the page in about a minute.', 'completed']);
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
    await gh(`issues/${n}/comments`, 'POST', { body: text });
    await gh(`issues/${n}`, 'PATCH', { state: 'closed', state_reason: reason });
  } catch (e) { console.log(`#${n}: ${e.message}`); }
}
