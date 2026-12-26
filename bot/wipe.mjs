// Takes back everything one person did: node bot/wipe.mjs <github name>
// Also bans them. Runs from the Actions tab (quack > Run workflow > wipe).
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const who = (process.env.WIPE || process.argv[2] || '').trim().replace(/^@/, '');
if (!/^[A-Za-z0-9-]{1,39}$/.test(who)) { console.error('That\'s not a GitHub name.'); process.exit(1); }
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const mine = c => git('show', '-s', '--format=%ae', c).toLowerCase().endsWith(`+${who.toLowerCase()}@users.noreply.github.com`);

const banned = JSON.parse(fs.readFileSync('bot/banned.json', 'utf8'));
if (!banned.some(b => b.toLowerCase() === who.toLowerCase())) fs.writeFileSync('bot/banned.json', JSON.stringify([...banned, who], null, 1) + '\n');

// Each page goes back to how it was before they first touched it, unless
// somebody else has edited it since: then only their latest stuff goes.
let n = 0;
for (const f of new Set(git('log', '--format=', '--name-only', '--', 'edits').split('\n').filter(Boolean))) {
  const log = git('log', '--format=%H', '--', f).split('\n');
  const good = log.find(c => !mine(c));
  if (good === log[0]) { if (log.some(mine)) console.log(`${f}: edited by somebody else since, have a look at it`); continue; }
  if (good && git('ls-tree', '--name-only', good, '--', f)) git('checkout', good, '--', f);
  else fs.rmSync(f, { force: true });
  console.log(`${f}: put back`);
  n++;
}
git('add', '-A', 'edits', 'bot/banned.json');
if (git('diff', '--cached', '--name-only')) git('commit', '-q', '-m', `Take back everything by ${who}`);
console.log(`${n} pages put back, ${who} is banned.`);
