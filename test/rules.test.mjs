import test from 'node:test';
import assert from 'node:assert/strict';
import { badSave, badText, badTitle, hash, merge, links, offLimits, pictures, readSave, slug, words } from '../site/js/common.mjs';

import { inside } from '../bot/links.mjs';

const list = new Set(['blorp', 'zonk'].map(hash));       // stand-ins for real slurs
const save = (now, was = 'A duck is a bird.') => ({ page: 'Duck', edits: [{ was, now }] });

test('ordinary nonsense is fine', () => {
  for (const t of ['A duck is a **toaster**.', 'Invented in 1987, it cost 555 dollars.', 'It weighs 1,000,000 kg [[Moon|there]].', ''])
    assert.equal(badSave(save(t), list), '', t);
});
test('blocked words, however they are dressed up', () => {
  for (const t of ['blorp', 'BLORPS', 'bl0rp!', 'b l o r p', 'b.l.o.r.p', 'blооrp'.replace('оо', 'о'), 'blo**rp**', 'blórp', 'blo\u200brp', 'z-o-n-k'])
    assert.match(badText(t, '', list), /slur/, t);
  for (const t of ['blorpington', 'the zone', 'a b c d']) assert.equal(badText(t, '', list), '', t);
});
test('a word that was already in the article can stay', () => {
  assert.equal(badText('blorp is a word, supposedly', 'blorp is a word', list), '');
  assert.match(badText('blorp blorp', 'blorp', list), /slur/);
});
test('private info and links', () => {
  for (const [t, what] of [['call 419-555-0134', 'phone'], ['(419) 555-0134', 'phone'], ['me@example.org', 'email'], ['lives at 12 Oak Hill Road', 'street'], ['go to www.x.y', 'web'], ['free at win.casino', 'web']])
    assert.match(badText(t, '', list), new RegExp(what), t);
  assert.equal(badText('call 419-555-0134 now', 'call 419-555-0134', list), '');
});
test('titles never turn into paths', () => {
  for (const t of ['../../bot/run', '/etc/passwd', '.git', 'a\\b', 'C:x', 'é/ü']) assert.match(slug(t), /^[A-Za-z0-9_~-]+$/, t);
  assert.notEqual(slug('A/B'), slug('A~2fB'));
  assert.ok(badTitle('User:Bob')); assert.ok(badTitle('a[b')); assert.ok(badTitle('x'.repeat(400)));
  assert.equal(badTitle('Avengers: Endgame'), '');
});
test('broken saves', () => {
  for (const s of [null, [], {}, { page: 'X' }, { page: 'X', edits: [] }, { page: 'X', edits: [null] }, { page: 'X', edits: [{ was: 1, now: 'a' }] }, { page: 1, text: 'a' }, { page: 'X', edits: [{ was: 'a', now: 'b', n: -1 }] }])
    assert.notEqual(badSave(s, list), '', JSON.stringify(s));
  assert.equal(readSave('hi'), null); assert.equal(readSave('```json\n{oops\n```'), null);
  assert.deepEqual(readSave('x\r\n```json\r\n{"page":"A"}\r\n```'), { page: 'A' });
});
test('pictures', () => {
  assert.deepEqual(pictures('![a duck](art/my duck (1).png)\n\n![](File:Duck.jpg)\nsee ![x](art/y.png) here'), ['art/my duck (1).png', 'File:Duck.jpg']);
  for (const s of ['![x](https://evil.example/a.png)', '![x](art/../../a.png)', '![x](art/a.html)', '![x](art/a.png?x.png)']) assert.deepEqual(pictures(s), [], s);
});
test('info boxes', () => {
  const own = { title: 'John', facts: [['Species', 'Duck']], text: 'a' }, s = { page: 'John', facts: [['Species', 'Goose'], ['Soap', 'Yes']], had: own.facts };
  assert.equal(badSave(s, list), '');
  assert.deepEqual(merge(own, s), { title: 'John', facts: s.facts, text: 'a' });
  assert.equal(merge(own, { ...s, facts: [] }).facts, undefined);
  assert.match(merge({ ...own, facts: [['x', 'y']] }, s), /Somebody changed/);
  assert.match(merge(null, s), /doesn't have/);
  assert.match(badSave({ ...s, facts: [['Phone', '419-555-0134']] }, list), /phone/);
  assert.match(badSave({ ...s, facts: [['', 'b']] }, list), /needs a name/);
  for (const f of ['x', [['a']], [[1, 2]], Array(41).fill(['a', 'b'])]) assert.match(badSave({ ...s, facts: f }, list), /broken/);
});
test('titles', () => {
  const own = { title: 'Game (VR)', text: 'a' };
  const f = merge(own, { page: 'Game (VR)', name: 'Game' });
  assert.deepEqual(f, { title: 'Game (VR)', name: 'Game', text: 'a' });
  assert.deepEqual(merge(f, { page: 'Game (VR)', name: 'Game (VR)' }), own);
  assert.deepEqual(merge(null, { page: 'Duck', name: 'Quack' }), { title: 'Duck', name: 'Quack', edits: [] });
  assert.equal(merge({ title: 'Duck', name: 'Quack', edits: [] }, { page: 'Duck', name: 'Duck' }), null);
  assert.equal(merge({ title: 'Duck', name: 'Quack', edits: [] }, save('x')).name, 'Quack');
  assert.equal(badSave({ page: 'Duck', name: 'Quack' }, list), '');
  for (const n of ['', ' ', 5, 'x'.repeat(200), 'blorp']) assert.notEqual(badSave({ page: 'Duck', name: n }, list), '', n);
});
test('links to websites', () => {
  assert.equal(badText('see [the site](https://a.example/x?y=1)', '', list), '');
  assert.match(badText('see [paypal.com](https://a.example)', '', list), /go like this/);
  assert.match(badText('[bl0rp](https://a.example)', '', list), /slur/);
  assert.match(badText('[x](http://a.com)', '', list), /go like this/);
  assert.deepEqual(links('[a](https://a.example) [b](javascript:x) [a](https://a.example)'), ['https://a.example']);
  for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '168.63.129.16', '::1', 'fd00::1', '::ffff:10.0.0.1']) assert.ok(inside(ip), ip);
  for (const ip of ['140.82.112.3', '2606:4700::1']) assert.ok(!inside(ip), ip);
});
test('pages that are off limits', () => {
  const y = 2026;
  for (const c of ['Living_people', 'Category:Living people', '2025 deaths', '2025 murders in the United States', 'School shootings in Ohio', 'Genocides in Africa', 'September 2025 crimes'])
    assert.ok(offLimits([c], y), c);
  for (const c of ['1674 deaths', '1994 deaths', 'Ducks', 'Murder in fiction', 'Films about genocide', '1888 murders in the United Kingdom', '2025 films', 'Mass media'])
    assert.ok(!offLimits([c], y), c);
});
test('merging', () => {
  let f = merge(null, save('one'));
  assert.deepEqual(f.edits, [{ was: 'A duck is a bird.', now: 'one' }]);
  f = merge(f, save('two')); assert.equal(f.edits.length, 1); assert.equal(f.edits[0].now, 'two');
  assert.equal(merge(f, save('A duck is a bird.')), null, 'putting it back removes the edit');
  const own = { title: 'John', text: 'a\n\nb\n\na', facts: [] };
  assert.equal(merge(own, { page: 'John', edits: [{ was: 'a', n: 1, now: 'c' }] }).text, 'a\n\nb\n\nc');
  assert.equal(merge(own, { page: 'John', edits: [{ was: 'b', now: '' }] }).text, 'a\n\na');
  assert.equal(typeof merge(own, { page: 'John', edits: [{ was: 'zzz', now: 'c' }] }), 'string');
  assert.equal(typeof merge(own, { page: 'John', text: 'x' }), 'string');
});
test('words() output is plain', () => assert.deepEqual(words('H3llo, W@rld'), ['hello', 'warld']));
