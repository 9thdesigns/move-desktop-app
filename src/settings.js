'use strict';

// The shell's own preferences, kept next to window-state.json in userData.
// Only things the website cannot decide for itself live here — today that is
// whether the app icon nudges when a new message arrives.

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = Object.freeze({ nudgeOnNewMessage: true });

function settingsFile(app) {
  return path.join(app.getPath('userData'), 'settings.json');
}

function parse(text) {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ...DEFAULTS };
    return {
      nudgeOnNewMessage: typeof data.nudgeOnNewMessage === 'boolean' ? data.nudgeOnNewMessage : DEFAULTS.nudgeOnNewMessage,
    };
  } catch (_) {
    return { ...DEFAULTS };
  }
}

function load({ app, fsImpl = fs }) {
  const file = settingsFile(app);
  let current;
  try {
    current = parse(fsImpl.readFileSync(file, 'utf8'));
  } catch (_) {
    current = { ...DEFAULTS };
  }

  return {
    get: (key) => current[key],
    set(key, value) {
      if (!(key in DEFAULTS) || typeof value !== typeof DEFAULTS[key]) return false;
      current = { ...current, [key]: value };
      try {
        fsImpl.mkdirSync(path.dirname(file), { recursive: true });
        fsImpl.writeFileSync(file, JSON.stringify(current, null, 2));
      } catch (_) {
        // Kept in memory for this session even if the disk write fails.
      }
      return true;
    },
  };
}

module.exports = { load, parse, DEFAULTS };
