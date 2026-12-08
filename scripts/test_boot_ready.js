#!/usr/bin/env node
/** Regression tests for the gateway boot overlay on VueTorrent and native WebUI. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app', 'ui', 'gateway', 'boot.html'), 'utf8');
const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
assert.strictEqual(scripts.length, 1, 'boot.html must contain one bootstrap script');
const source = scripts[0][1];

function runBoot(initial) {
  const elements = new Map();
  for (const [id, value] of Object.entries(initial)) {
    elements.set(id, value);
  }

  const boot = {
    id: 'qb-boot',
    style: { opacity: '0' },
    parentNode: { removeChild() { boot.removed = true; } }
  };
  elements.set('qb-boot', boot);

  const document = {
    readyState: 'complete',
    body: { id: 'body' },
    getElementById(id) { return elements.get(id) || null; },
    addEventListener() {}
  };

  const timeouts = [];
  const intervals = [];
  const clearedIntervals = [];
  const observations = [];
  let observerCallback = null;

  class MutationObserver {
    constructor(callback) { observerCallback = callback; }
    observe(target) { observations.push(target); }
    disconnect() {}
  }

  const window = {
    MutationObserver,
    setTimeout(callback, delay) { timeouts.push({ callback, delay }); return timeouts.length; },
    setInterval(callback, delay) { intervals.push({ callback, delay }); return intervals.length; },
    clearInterval(id) { clearedIntervals.push(id); }
  };

  vm.runInNewContext(source, { window, document, MutationObserver, setTimeout: window.setTimeout, setInterval: window.setInterval, clearInterval: window.clearInterval });

  return {
    boot,
    elements,
    timeouts,
    intervals,
    clearedIntervals,
    observations,
    mutate() { if (observerCallback) observerCallback(); }
  };
}

const vue = runBoot({ app: { children: [{}] } });
assert.strictEqual(vue.boot.style.opacity, '0', 'VueTorrent ready state must hide the overlay');
assert.strictEqual(vue.timeouts.at(-1).delay, 400, 'VueTorrent overlay removal should be scheduled');

const native = runBoot({ desktop: {} });
assert.strictEqual(native.boot.style.opacity, '0', 'native WebUI ready state must hide the overlay');
assert.strictEqual(native.timeouts.at(-1).delay, 400, 'native overlay removal should be scheduled');

const dynamic = runBoot({});
assert.strictEqual(dynamic.observations[0].id, 'body', 'native loading should observe the document body');
dynamic.elements.set('desktop', {});
dynamic.mutate();
assert.strictEqual(dynamic.boot.style.opacity, '0', 'dynamically inserted native UI must hide the overlay');

const loading = runBoot({});
loading.timeouts.find((timer) => timer.delay === 250).callback();
assert.strictEqual(loading.boot.style.opacity, '1', 'loading overlay should remain visible before either UI is ready');

const injection = fs.readFileSync(path.join(root, 'app', 'ui', 'gateway', 'inject.js'), 'utf8');
const frameScript = Array.from(injection.matchAll(/<script>([\s\S]*?)<\/script>/g))
  .find(([, script]) => script.includes('__QB_UPDATE_CHECK__'))[1];

function runFrame(route, { embedded = true, vue = false, blocked = false } = {}) {
  const location = new URL(route, 'http://fnos.test/app/qbittorrent/');
  const opened = [];
  const buttons = [];
  const window = {
    location,
    frameElement: { closest() { return null; } },
    __qbPickCallback: '/app/qbittorrent/__qb-pick-callback.html',
    addEventListener() {},
    open(href) {
      opened.push(href);
      return blocked ? null : {};
    }
  };
  window.self = window;
  window.top = embedded ? {} : window;
  const document = {
    readyState: 'complete',
    getElementById(id) { return vue && id === 'app' ? {} : null; },
    createElement() { return { style: {} }; },
    body: { appendChild(button) { buttons.push(button); } }
  };
  vm.runInNewContext(frameScript, {
    document, location, window, setTimeout() {}, setInterval() {},
    fetch: async () => ({ json: async () => ({}) }),
    console: { warn(...message) { assert.fail(message.join(' ')); } }
  });
  return { buttons, opened };
}

assert.strictEqual(runFrame('./').opened.length, 1, 'the fnOS desktop frame opens the native homepage in a tab');
assert.strictEqual(runFrame('index.html?test=1').opened.length, 1, 'index.html is also a homepage');
assert.strictEqual(runFrame('./', { blocked: true }).buttons.length, 1, 'blocked popups leave the manual button');
assert.strictEqual(runFrame('./', { vue: true }).opened.length, 0, 'VueTorrent stays in the desktop frame');
assert.strictEqual(runFrame('./', { embedded: false }).opened.length, 0, 'a standalone homepage stays in its tab');
assert.deepStrictEqual(runFrame('download.html'), { buttons: [], opened: [] }, 'the magnet link dialog stays inside WebUI');
assert.deepStrictEqual(runFrame('addtorrent.html?source=test'), { buttons: [], opened: [] }, 'the confirmation dialog stays inside WebUI');

console.log('boot overlay and browser tab tests passed');
