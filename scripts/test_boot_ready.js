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

console.log('boot overlay tests passed');
