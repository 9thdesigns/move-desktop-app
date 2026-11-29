'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../src/settings');

function memFs(initial) {
  const files = new Map(initial ? [['/u/settings.json', initial]] : []);
  return {
    files,
    readFileSync: (f) => { if (!files.has(f)) throw new Error('ENOENT'); return files.get(f); },
    writeFileSync: (f, d) => files.set(f, d),
    mkdirSync: () => {},
  };
}
const app = { getPath: () => '/u' };

test('the nudge is on by default and survives junk on disk', () => {
  assert.equal(settings.load({ app, fsImpl: memFs() }).get('nudgeOnNewMessage'), true);
  assert.equal(settings.load({ app, fsImpl: memFs('{nope') }).get('nudgeOnNewMessage'), true);
  assert.equal(settings.load({ app, fsImpl: memFs('{"nudgeOnNewMessage":"no"}') }).get('nudgeOnNewMessage'), true);
});

test('turning it off is remembered across launches', () => {
  const fsImpl = memFs();
  assert.equal(settings.load({ app, fsImpl }).set('nudgeOnNewMessage', false), true);
  assert.equal(settings.load({ app, fsImpl }).get('nudgeOnNewMessage'), false);
});

test('unknown keys and wrong types are refused', () => {
  const s = settings.load({ app, fsImpl: memFs() });
  assert.equal(s.set('somethingElse', true), false);
  assert.equal(s.set('nudgeOnNewMessage', 'yes'), false);
  assert.equal(s.get('nudgeOnNewMessage'), true);
});
