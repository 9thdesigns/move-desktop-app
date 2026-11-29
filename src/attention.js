'use strict';

// A small nudge on the app icon when a new message arrives while Move is in
// the background — the calm alternative to Slack's bouncing Dock icon.
//
// The site pushes its unread counts across the bridge (src/badge.js draws
// them); this module watches the same push and decides whether it is worth a
// nudge:
//
//   - only when the unread *message* count goes up (a read, a cleared
//     notification or a page reload never nudges),
//   - only while no Move window has focus (you are already looking),
//   - at most once per COOLDOWN_MS, however many messages arrive,
//   - and never when the user turned it off (Settings → "Nudge Icon on New
//     Messages", stored by src/settings.js).
//
// What a nudge looks like per OS:
//
//   macOS   — the Dock icon wiggles: a handful of slightly rotated copies of
//             the icon (±6°, easing out) shown for ~50 ms each through
//             app.dock.setIcon, then the original icon is put back. No bounce,
//             no sound. If the frames can't be built, one informational
//             `dock.bounce` (a single hop, never the repeating "critical" one).
//   Windows — the taskbar button flashes (`flashFrame`) until Move is focused.
//   Linux   — `flashFrame` sets the window's urgency hint, which most docks
//             and taskbars show as a highlight.

const COOLDOWN_MS = 90 * 1000;

// Angles in degrees for the wiggle, then back to upright. Small on purpose.
const WIGGLE_ANGLES = [-6, 5, -3.5, 2, -1, 0];
const FRAME_MS = 50;
const FRAME_SIZE = 256;

function toCount(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

// Pure decision state: feed it every count push, it answers "nudge now?".
function createNudgeGate({ cooldownMs = COOLDOWN_MS, now = Date.now } = {}) {
  let lastMessages = null;
  let lastTotal = null;
  let lastNudgeAt = -Infinity;

  return {
    // `messages` may be missing when an older version of the site only sends
    // the combined total; the total going up stands in for it then.
    observe({ total, messages, focused, enabled }) {
      const t = toCount(total) ?? 0;
      const m = toCount(messages);

      let rose;
      if (m !== null) {
        rose = lastMessages !== null && m > lastMessages;
        lastMessages = m;
      } else {
        rose = lastTotal !== null && t > lastTotal;
      }
      lastTotal = t;

      if (!rose || focused || !enabled) return false;
      const at = now();
      if (at - lastNudgeAt < cooldownMs) return false;
      lastNudgeAt = at;
      return true;
    },
  };
}

// Rotate a square RGBA/BGRA bitmap about its centre (bilinear, transparent
// outside). Channel order does not matter: every channel is treated alike.
function rotateBitmap(src, size, degrees) {
  const out = Buffer.alloc(size * size * 4);
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const c = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Inverse-map each output pixel back into the source.
      const dx = x - c;
      const dy = y - c;
      const sx = cos * dx + sin * dy + c;
      const sy = -sin * dx + cos * dy + c;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < -1 || y0 < -1 || x0 >= size || y0 >= size) continue;
      const fx = sx - x0;
      const fy = sy - y0;
      const o = (y * size + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        let acc = 0;
        for (let j = 0; j < 2; j++) {
          const yy = y0 + j;
          if (yy < 0 || yy >= size) continue;
          const wy = j ? fy : 1 - fy;
          for (let i = 0; i < 2; i++) {
            const xx = x0 + i;
            if (xx < 0 || xx >= size) continue;
            const wx = i ? fx : 1 - fx;
            acc += src[(yy * size + xx) * 4 + ch] * wx * wy;
          }
        }
        out[o + ch] = Math.round(acc);
      }
    }
  }
  return out;
}

// The wiggle frames for the Dock, built once from the app icon and cached.
function buildWiggleFrames(nativeImage, iconPath) {
  const base = nativeImage.createFromPath(iconPath);
  if (!base || base.isEmpty()) return null;
  const small = base.resize({ width: FRAME_SIZE, height: FRAME_SIZE, quality: 'best' });
  const bitmap = small.toBitmap();
  if (!bitmap || bitmap.length !== FRAME_SIZE * FRAME_SIZE * 4) return null;
  const frames = WIGGLE_ANGLES.map((angle) =>
    angle === 0
      ? small
      : nativeImage.createFromBitmap(rotateBitmap(bitmap, FRAME_SIZE, angle), { width: FRAME_SIZE, height: FRAME_SIZE })
  );
  return { frames, restore: base };
}

function createNudger({ app, nativeImage, platform = process.platform, iconPath, setTimeout: later = setTimeout }) {
  let wiggle; // undefined = not built yet, null = could not be built
  let running = false;

  function macWiggle() {
    const dock = app.dock;
    if (!dock) return;
    if (wiggle === undefined) {
      try {
        wiggle = buildWiggleFrames(nativeImage, iconPath);
      } catch (_) {
        wiggle = null;
      }
    }
    if (!wiggle) {
      dock.bounce('informational');
      return;
    }
    if (running) return;
    running = true;
    const { frames, restore } = wiggle;
    frames.forEach((frame, i) => {
      later(() => {
        try {
          dock.setIcon(frame);
        } catch (_) {
          // Ignore: the restore below still runs.
        }
      }, i * FRAME_MS);
    });
    later(() => {
      running = false;
      try {
        dock.setIcon(restore);
      } catch (_) {
        // Nothing else to do; the next launch shows the bundle icon anyway.
      }
    }, frames.length * FRAME_MS);
  }

  return {
    nudge(win) {
      if (platform === 'darwin') {
        macWiggle();
        return 'wiggle';
      }
      if (win && !win.isDestroyed()) {
        win.flashFrame(true);
        return 'flash';
      }
      return null;
    },
  };
}

module.exports = { createNudgeGate, createNudger, rotateBitmap, buildWiggleFrames, COOLDOWN_MS, WIGGLE_ANGLES, FRAME_MS };
