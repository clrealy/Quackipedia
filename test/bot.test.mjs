// The whole bot against a pretend GitHub and Wikipedia, in a throwaway repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const issue = (number, login, title, save, extra = {}) => ({ number, title, user: { login, id: number }, created_at: new Date().toISOString(),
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
    issue(6, 'ann', 'a question', 'not an edit'),
    issue(7, 'ann', '[edit] Duck', 'nothing here'),
    issue(8, 'ann', '[edit] Offline', { page: 'Offline', edits: [{ was: 'x', now: 'y' }] }),
    issue(9, 'ann', '[edit] Ducks', { page: 'Ducks', edits: [{ was: 'They quack.', now: 'They moo.' }] }),
  ];
  const said = {}, closed = {};
  const srv = http.createServer((q, s) => {
    const u = new URL(q.url, 'http://x'); let b = '';
    q.on('data', d => b += d).on('end', () => {
      const send = (o, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
      if (u.pathname === '/wiki') {
        const t = u.searchParams.get('titles');
        if (t === 'Offline') return send({}, 429);
        const real = { Duck: 'Duck', Ducks: 'Duck', 'Famous Person': 'Famous Person' }[t];
        return send({ query: { pages: [{ title: real || t, ...(real ? {} : { missing: true }), ...(t === 'Famous Person' ? { categories: [{ title: 'Category:Living people' }] } : {}) }] } });
      }
      const m = /issues\/(\d+)(\/comments)?$/.exec(u.pathname);
      if (m?.[2]) said[m[1]] = JSON.parse(b).body; else if (m) closed[m[1]] = JSON.parse(b).state_reason;
      else return send(u.searchParams.get('state') === 'open' ? open : []);
      send({});
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${srv.address().port}`;
  let out = '';
  const code = await new Promise(r => {
    const p = spawn('node', ['bot/run.mjs'], { cwd: dir, env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: at, QUACK_WIKI: at + '/wiki', QUACK_FAST: '1', QUACK_NO_PUSH: '1', GITHUB_TOKEN: 'x' } });
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', r);
  });
  srv.close();
  assert.equal(code, 0, out);
  const duck = JSON.parse(fs.readFileSync(path.join(dir, 'edits/Duck.json')));
  assert.deepEqual(duck, { title: 'Duck', edits: [{ was: 'A duck is a bird.', now: 'A duck is a toaster.' }, { was: 'They quack.', now: 'They moo.' }] });
  assert.match(fs.readFileSync(path.join(dir, 'edits/John.json'), 'utf8'), /two\*\* ducks/);
  assert.match(said[2], /page is locked/); assert.match(said[3], /can't edit/); assert.match(said[7], /couldn't find/);
  assert.equal(said[6], undefined); assert.equal(said[8], undefined, 'waits when Wikipedia is down');
  assert.deepEqual(closed, { 1: 'completed', 2: 'not_planned', 3: 'not_planned', 4: 'completed', 5: 'completed', 7: 'not_planned', 9: 'completed' });
  assert.ok(!execFileSync('find', [dir, '-name', 'pwned'], { encoding: 'utf8' }));
  assert.match(git('log', '--format=%an %s'), /^ann Duck\nann John\nann \.\.\/`touch/);
  assert.equal(git('status', '--porcelain'), '');
  fs.rmSync(dir, { recursive: true });
});
