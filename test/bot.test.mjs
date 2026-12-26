// The whole bot against a pretend GitHub and Wikipedia, in a throwaway repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';

import { hash } from '../site/js/common.mjs';

const root = path.resolve(import.meta.dirname, '..');
const issue = (number, login, title, save, extra = {}) => ({ number, title, user: { login, id: number }, author_association: 'NONE', comments: 0, created_at: new Date().toISOString(),
  body: typeof save === 'string' ? save : '```json\n' + JSON.stringify(save) + '\n```', ...extra });

test('issues become commits', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quack-'));
  for (const d of ['bot', 'site', 'edits']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bot/banned.json'), '["Goblin"]');
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'bot'); git('config', 'user.email', 'bot@localhost'); git('add', '-A'); git('commit', '-qm', 'start');

  const open = [
    issue(1, 'ann', '[edit] Duck', { page: 'duck', edits: [{ was: 'A duck is a bird.', now: 'A duck is a toaster.' }] }),
    issue(2, 'ann', '[edit] Famous Person', { page: 'Famous Person', edits: [{ was: 'x', now: 'y' }] }),
    issue(3, 'goblin', '[edit] Duck', { page: 'Duck', edits: [{ was: 'x', now: 'y' }] }),
    issue(4, 'ann', '[edit] $(touch pwned)', { page: '../`touch pwned`; $(touch pwned)', text: 'hello' }),
    issue(5, 'ann', '[edit] John', { page: 'John', edits: [{ was: 'John is a duck.', now: 'John is **two** ducks.' }] }),
    issue(10, 'ann', '[edit] Famous Person', { page: 'Famous Person', edits: [{ was: 'x', now: 'approved' }] }, { comments: 2 }),
    issue(11, 'ann', '[edit] Famous Person', { page: 'Famous Person', edits: [{ was: 'x', now: 'sneaky' }] }, { comments: 2 }),
    issue(12, 'boss', '[edit] Famous Person', { page: 'Famous Person', edits: [{ was: 'z', now: 'by the boss' }] }, { author_association: 'OWNER' }),
    issue(13, 'baby', '[edit] Duck', { page: 'Duck', edits: [{ was: 'x', now: 'y' }] }),
    ...[14, 15, 16, 17, 41, 42].map(n => issue(n, 'spam', `[edit] Bar ${n}`, { page: `Bar ${n}`, text: `I went to a bar ${n === 15 ? 14 : n}` })),
    issue(43, 'spam', '[edit] Bar 43', { page: 'Bar 43', text: 'I went to a bar 43' }),
    ...[['good.example', 'cy'], ['bets.example', 'gil'], ['sub.bets.example', 'cy'], ['smelly.example', 'cy'], ['hop.example', 'hal'], ['asleep.example', 'cy'], ['short.example', 'cy']]
      .map(([s, who], i) => issue(30 + i, who, '[edit] Duck', { page: 'Duck', edits: [{ was: `link ${s}`, now: `see [this](https://${s}/)` }] })),
    issue(40, 'gil', '[edit] Duck', { page: 'Duck', edits: [{ was: 'x', now: 'y' }] }),
    issue(6, 'ann', 'a question', 'not an edit'),
    issue(7, 'ann', '[edit] Duck', 'nothing here'),
    issue(8, 'ann', '[edit] Offline', { page: 'Offline', edits: [{ was: 'x', now: 'y' }] }),
    issue(9, 'ann', '[edit] Ducks', { page: 'Ducks', edits: [{ was: 'They quack.', now: 'They moo.' }] }),
  ];
  const shut = (n, now, c) => issue(n, 'ann', '[edit] Duck', { page: 'Duck', edits: [{ was: `part ${n}`, now }] }, { state: 'closed', state_reason: 'not_planned', comments: c });
  const refused = [shut(20, 'call 419-555-0134', 3), shut(21, 'call 419-555-0135', 3), shut(22, 'call 419-555-0136', 1)];
  const said = {}, closed = {};
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'); let b = '';
    q.on('data', d => b += d).on('end', () => {
      const send = (o, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
      if (u.pathname === '/gambling') return s.end('0.0.0.0 bets.example\n');
      if (u.pathname === '/malware') return s.end('0.0.0.0 evil.example\n');
      const site = /^\/site\/([^/]+)/.exec(u.pathname)?.[1];
      if (site) {
        const to = { 'hop.example': 'https://evil.example/', 'short.example': 'https://good.example/' }[site];
        s.writeHead(to ? 302 : site === 'asleep.example' ? 503 : 200, { 'content-type': 'text/html', ...(to ? { location: to } : {}) });
        return s.end(site === 'smelly.example' ? '<p>Online casino! <b>Free spins</b>, live dealer, jackpot</p>' : '<p>A nice page about ducks</p>');
      }
      if (u.pathname === '/wiki') {
        const t = u.searchParams.get('titles');
        if (t === 'Offline') return send({}, 429);
        const real = { Duck: 'Duck', Ducks: 'Duck', 'Famous Person': 'Famous Person' }[t];
        return send({ query: { pages: [{ title: real || t, ...(real ? {} : { missing: true }), ...(t === 'Famous Person' ? { categories: [{ title: 'Category:Living people' }] } : {}) }] } });
      }
      if (u.pathname.startsWith('/users/')) return send({ created_at: u.pathname.endsWith('baby') ? new Date().toISOString() : '2020-01-01T00:00:00Z' });
      if (q.method === 'GET' && u.pathname.endsWith('/comments')) {
        const n = +/issues\/(\d+)/.exec(u.pathname)[1], body = [10, 20].includes(n) ? [...open, ...refused].find(i => i.number === n).body : 'what it said before';
        return send([{ user: { login: 'ann' }, author_association: 'NONE', body: 'ok' }, { user: { login: 'github-actions[bot]' }, author_association: 'NONE', body: `wait\n<!-- quack:${hash(body)} -->` },
          { user: { login: 'boss' }, author_association: 'OWNER', body: 'ok' }]);
      }
      const m = /issues\/(\d+)(\/comments)?$/.exec(u.pathname);
      if (m?.[2]) said[m[1]] = JSON.parse(b).body; else if (m) closed[m[1]] = JSON.parse(b).state_reason;
      else return send(u.searchParams.get('state') === 'open' ? open : refused);
      send({});
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${srv.address().port}`;
  let out = '';
  const code = await new Promise(r => {
    const p = spawn('node', ['bot/run.mjs'], { cwd: dir, env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: at, QUACK_WIKI: at + '/wiki', QUACK_FAST: '1', QUACK_GAMBLING: at + '/gambling', QUACK_MALWARE: at + '/malware', QUACK_TEST_SITE: at + '/site', QUACK_NO_PUSH: '1', GITHUB_TOKEN: 'x' } });
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', r);
  });
  srv.close();
  assert.equal(code, 0, out);
  const order = ['part 20', 'A duck is a bird.', 'link good.example', 'They quack.'];
  const duck = JSON.parse(fs.readFileSync(path.join(dir, 'edits/Duck.json')));
  assert.deepEqual(duck, { title: 'Duck', edits: [{ was: 'A duck is a bird.', now: 'A duck is a toaster.' }, { was: 'They quack.', now: 'They moo.' }, { was: 'part 20', now: 'call 419-555-0134' }, { was: 'link good.example', now: 'see [this](https://good.example/)' }].sort((a, b) => order.indexOf(a.was) - order.indexOf(b.was)) });
  assert.match(said[21], /changed after I said no/); assert.equal(said[22], undefined);
  assert.match(fs.readFileSync(path.join(dir, 'edits/John.json'), 'utf8'), /two\*\* ducks/);
  assert.match(said[2], /needs an OK/); assert.match(said[13], /really new/); assert.match(said[11], /changed after/);
  assert.match(said[15], /exact page/); assert.match(said[43], /5 new pages/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'edits/Famous_Person.json'))).edits.map(e => e.now), ['approved', 'by the boss']); assert.match(said[3], /can't edit/); assert.match(said[7], /couldn't find/);
  assert.equal(said[6], undefined); assert.equal(said[8], undefined, 'waits when Wikipedia is down');
  assert.deepEqual(closed, { 1: 'completed', 3: 'not_planned', 4: 'completed', 5: 'completed', 7: 'not_planned', 9: 'completed', 10: 'completed', 11: 'not_planned', 12: 'completed', 14: 'completed', 15: 'not_planned', 16: 'completed', 17: 'completed', 20: 'completed', 30: 'completed', 31: 'not_planned', 32: 'not_planned', 33: 'not_planned', 34: 'not_planned', 40: 'not_planned', 41: 'completed', 42: 'completed', 43: 'not_planned' });
  assert.ok(!execFileSync('find', [dir, '-name', 'pwned'], { encoding: 'utf8' }));
  assert.match(git('log', '--format=%an %s'), /ann John\nann \.\.\/`touch/);
  assert.equal(Object.values(said).filter(t => t.startsWith('@o ')).length <= 1, true); assert.equal(said[1], undefined, 'quiet when it works');
  assert.equal(git('status', '--porcelain'), '');

  assert.match(said[31], /list of gambling.*banned/); assert.match(said[34], /evil\.example is on a list of malware.*banned/); assert.match(said[40], /can't edit/);
  assert.doesNotMatch(said[32], /banned/); assert.match(said[33], /looks like a gambling site/); assert.doesNotMatch(said[33], /banned/);
  assert.match(said[35], /didn't let me look.*OK/s); assert.match(said[36], /sends people to good\.example.*OK/s);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'bot/banned.json'))), ['Goblin', 'gil', 'hal']);

  // Taking back everything by one person leaves the rest alone.
  execFileSync('node', ['bot/wipe.mjs', 'spam'], { cwd: dir });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'edits')).filter(f => f.startsWith('Bar')), []);
  assert.ok(fs.existsSync(path.join(dir, 'edits/Duck.json')));
  assert.match(fs.readFileSync(path.join(dir, 'bot/banned.json'), 'utf8'), /"spam"/);
  assert.throws(() => execFileSync('node', ['bot/wipe.mjs', '--all; rm'], { cwd: dir, stdio: 'ignore' }));
  fs.rmSync(dir, { recursive: true });
});
