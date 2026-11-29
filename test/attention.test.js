'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const attention = require('../src/attention');
const { createFakeTimers } = require('./fake-timers');

function gate() {
  let now = 1_000_000;
  const g = attention.createNudgeGate({ cooldownMs: 90_000, now: () => now });
  return { g, advance: (ms) => { now += ms; } };
}

const bg = { focused: false, enabled: true };

test('the first count after launch is a baseline, never a nudge', () => {
  const { g } = gate();
  assert.equal(g.observe({ total: 9, messages: 4, ...bg }), false);
});

test('a new message while Move is in the background nudges once', () => {
  const { g } = gate();
  g.observe({ total: 2, messages: 1, ...bg });
  assert.equal(g.observe({ total: 3, messages: 2, ...bg }), true);
});

test('a new notification alone, a read, or the same count again does not nudge', () => {
  const { g } = gate();
  g.observe({ total: 2, messages: 1, ...bg });
  assert.equal(g.observe({ total: 3, messages: 1, ...bg }), false);
  assert.equal(g.observe({ total: 0, messages: 0, ...bg }), false);
  assert.equal(g.observe({ total: 0, messages: 0, ...bg }), false);
});

test('no nudge while a window has focus, or when switched off', () => {
  const { g } = gate();
  g.observe({ total: 0, messages: 0, ...bg });
  assert.equal(g.observe({ total: 1, messages: 1, focused: true, enabled: true }), false);
  assert.equal(g.observe({ total: 2, messages: 2, focused: false, enabled: false }), false);
});

test('a burst of messages nudges once per cooldown, not per message', () => {
  const { g, advance } = gate();
  g.observe({ total: 0, messages: 0, ...bg });
  assert.equal(g.observe({ total: 1, messages: 1, ...bg }), true);
  advance(10_000);
  assert.equal(g.observe({ total: 2, messages: 2, ...bg }), false);
  advance(60_000);
  assert.equal(g.observe({ total: 3, messages: 3, ...bg }), false);
  advance(21_000);
  assert.equal(g.observe({ total: 4, messages: 4, ...bg }), true);
});

test('an older site that only sends the total still nudges on a rise', () => {
  const { g } = gate();
  g.observe({ total: 3, ...bg });
  assert.equal(g.observe({ total: 4, ...bg }), true);
});

test('rotation keeps the size, leaves 0° untouched and clears the corners', () => {
  const size = 8;
  const src = Buffer.alloc(size * size * 4, 255);
  assert.deepEqual(attention.rotateBitmap(src, size, 0), src);
  const turned = attention.rotateBitmap(src, size, 30);
  assert.equal(turned.length, src.length);
  assert.equal(turned[3], 0, 'top-left corner rotates out to transparent');
  const centre = ((size / 2) * size + size / 2) * 4;
  assert.equal(turned[centre + 3], 255);
});

function fakeNative({ empty = false } = {}) {
  const img = (tag) => ({ tag, isEmpty: () => empty, resize: () => img('small'), toBitmap: () => Buffer.alloc(256 * 256 * 4, 200) });
  return { createFromPath: () => img('base'), createFromBitmap: () => img('frame') };
}

test('macOS wiggles the Dock icon through the frames, then puts the icon back', () => {
  const timers = createFakeTimers();
  const set = [];
  const bounces = [];
  const app = { dock: { setIcon: (i) => set.push(i.tag), bounce: (t) => bounces.push(t) } };
  const n = attention.createNudger({ app, nativeImage: fakeNative(), platform: 'darwin', iconPath: 'x', setTimeout: timers.setTimeout });
  assert.equal(n.nudge(null), 'wiggle');
  timers.advance(1000);
  assert.equal(set.length, attention.WIGGLE_ANGLES.length + 1);
  assert.equal(set.at(-1), 'base');
  assert.deepEqual(bounces, []);
});

test('macOS falls back to one informational bounce when the icon cannot be read', () => {
  const bounces = [];
  const app = { dock: { setIcon: () => {}, bounce: (t) => bounces.push(t) } };
  const n = attention.createNudger({ app, nativeImage: fakeNative({ empty: true }), platform: 'darwin', iconPath: 'x' });
  n.nudge(null);
  assert.deepEqual(bounces, ['informational']);
});

test('Windows and Linux flash the taskbar button instead', () => {
  for (const platform of ['win32', 'linux']) {
    const flashes = [];
    const win = { isDestroyed: () => false, flashFrame: (v) => flashes.push(v) };
    const n = attention.createNudger({ app: {}, nativeImage: fakeNative(), platform, iconPath: 'x' });
    assert.equal(n.nudge(win), 'flash');
    assert.deepEqual(flashes, [true]);
  }
});
