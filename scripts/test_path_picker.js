#!/usr/bin/env node
/** Regression tests for the gateway-injected VueTorrent directory picker. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const picker = require(path.join(__dirname, '..', 'app', 'ui', 'gateway', 'path-picker.js'));
const inject = fs.readFileSync(path.join(__dirname, '..', 'app', 'ui', 'gateway', 'inject.js'), 'utf8');
const expectedGroups = '["myFiles","otherShare","external","remote","favorites","team"]';
assert(inject.includes(`sidebarGroup:${expectedGroups}`), 'header picker must expose all fnOS sidebar groups');

class FakeEvent {
  constructor(type, options = {}) {
    this.type = type;
    this.bubbles = !!options.bubbles;
    this.defaultPrevented = false;
    this.propagationStopped = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.propagationStopped = true; }
}

class FakeClassList {
  constructor(element) { this.element = element; }
  add(name) {
    const names = new Set(this.element.className.split(/\s+/).filter(Boolean));
    names.add(name);
    this.element.className = Array.from(names).join(' ');
  }
  contains(name) { return this.element.className.split(/\s+/).includes(name); }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentElement = null;
    this.attributes = {};
    this.className = '';
    this.id = '';
    this.textContent = '';
    this.hidden = false;
    this.disabled = false;
    this.readOnly = false;
    this.isConnected = false;
    this.listeners = {};
    this.classList = new FakeClassList(this);
  }
  appendChild(child) {
    child.parentElement = this;
    child.isConnected = this.isConnected || this === this.ownerDocument.documentElement || this === this.ownerDocument.head;
    this.children.push(child);
    return child;
  }
  after(sibling) {
    this.parentElement.appendChild(sibling);
  }
  removeChild(child) {
    this.children = this.children.filter((item) => item !== child);
    child.parentElement = null;
    child.isConnected = false;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  dispatchEvent(event) {
    for (const callback of this.listeners[event.type] || []) callback(event);
    return !event.defaultPrevented;
  }
  click() { this.dispatchEvent(new FakeEvent('click')); }
  getClientRects() { return this.hidden ? [] : [{}]; }
  matches(selector) {
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    if (selector === 'input') return this.tagName === 'INPUT';
    if (selector === "input[type='text'], input:not([type])") return this.tagName === 'INPUT' && this.type === 'text';
    if (selector === '.v-field') return this.className.split(/\s+/).includes('v-field');
    if (selector === '.v-field__field') return this.className.split(/\s+/).includes('v-field__field');
    if (selector === ".v-dialog" || selector === "[role='dialog']") {
      return this.className.split(/\s+/).includes('v-dialog') || this.attributes.role === 'dialog';
    }
    if (selector === '[data-qb-fnos-path-picker]') return this.hasAttribute('data-qb-fnos-path-picker');
    return false;
  }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); }
  closest(selector) {
    let current = this;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const result = [];
    const visit = (element) => {
      for (const child of element.children) {
        if (child.matches(selector)) result.push(child);
        visit(child);
      }
    };
    visit(this);
    return result;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

class FakeInput extends FakeElement {
  constructor(ownerDocument) {
    super('input', ownerDocument);
    this.type = 'text';
    this._value = '';
    this.labels = [];
  }
  get value() { return this._value; }
  set value(value) { this._value = String(value); }
}

class FakeDocument {
  constructor() {
    this.readyState = 'complete';
    this.listeners = {};
    this.documentElement = new FakeElement('html', this);
    this.documentElement.isConnected = true;
    this.head = new FakeElement('head', this);
    this.documentElement.appendChild(this.head);
  }
  createElement(tagName) { return new FakeElement(tagName, this); }
  getElementById(id) {
    if (this.head.id === id) return this.head;
    return this.documentElement.querySelector(`#${id}`);
  }
  addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
}

function makeWindow() {
  const doc = new FakeDocument();
  const window = {
    document: doc,
    Promise,
    Event: FakeEvent,
    CustomEvent: FakeEvent,
    HTMLInputElement: FakeInput,
    MutationObserver: class {
      constructor(callback) { this.callback = callback; window.observer = this; }
      observe() {}
    },
    setTimeout: (callback) => { callback(); return 1; },
    __qbToastCalls: [],
    __qbToast(type, message) { this.__qbToastCalls.push({ type, message }); }
  };
  doc.defaultView = window;
  return window;
}

function addField(window, label, options = {}) {
  const doc = window.document;
  const container = options.dialog ? doc.createElement('div') : doc.documentElement;
  if (options.dialog) {
    container.className = 'v-dialog';
    container.setAttribute('role', 'dialog');
    doc.documentElement.appendChild(container);
  }
  const field = doc.createElement('div');
  field.className = 'v-field';
  const holder = doc.createElement('div');
  holder.className = 'v-field__field';
  const input = new FakeInput(doc);
  input.value = options.value || '';
  input.disabled = !!options.disabled;
  input.labels = [{ textContent: label }];
  container.appendChild(field);
  field.appendChild(holder);
  holder.appendChild(input);
  return { input, field, holder };
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function main() {
  assert.strictEqual(picker.normalizeLabel('  默认保存路径（完成时）:  '), '默认保存路径(完成时)');
  assert.strictEqual(picker.isTargetLabel('Default Save Path (complete)', {}), true);
  assert.strictEqual(picker.isTargetLabel('Use Alternative WebUI', {}), true);
  assert.strictEqual(picker.isTargetLabel('使用备用 WebUI', {}), true);
  assert.strictEqual(picker.isTargetLabel('Save path', {}), false);
  assert.strictEqual(picker.isTargetLabel('Created torrent file destination', {}), false);
  assert.strictEqual(picker.isTargetLabel('Save Path', { closest: () => null }), false);
  assert.strictEqual(picker.isTargetLabel('Save Path', { closest: () => ({}) }), true);

  assert.strictEqual(picker.normalizeSelection(['/vol1/a']), '/vol1/a');
  assert.strictEqual(picker.normalizeSelection({ data: '/vol1/b' }), '/vol1/b');
  assert.strictEqual(picker.normalizeSelection({ paths: ['/vol1/c'] }), '/vol1/c');
  assert.strictEqual(picker.normalizeSelection(null), null);
  assert.strictEqual(picker.isValidPath('/vol1/下载 目录'), true);
  assert.strictEqual(picker.isValidPath('relative/path'), false);
  assert.strictEqual(picker.isValidPath('/vol1/../etc'), false);
  assert.strictEqual(picker.isValidPath('/vol1/a\u0000b'), false);

  const nativeWindow = makeWindow();
  nativeWindow.Event = function (event) { return event.type.indexOf('key'); };
  const nativeInput = new FakeInput(nativeWindow.document);
  nativeInput.className = 'pathFile';
  nativeInput.disabled = true;
  const excludedInput = new FakeInput(nativeWindow.document);
  excludedInput.className = 'pathDirectory';
  excludedInput.id = 'webui_files_location_textarea';
  nativeWindow.document.documentElement.appendChild(nativeInput);
  nativeWindow.document.documentElement.appendChild(excludedInput);
  const nativeEvents = [];
  for (const type of ['input', 'change']) {
    nativeInput.addEventListener(type, (event) => nativeEvents.push([event.type, event.bubbles]));
  }
  let directory;
  nativeWindow.__qbFnOS = { pickUserFile(options) { directory = options.directory; return '/vol1/cert.pem'; } };
  picker.install(nativeWindow);
  const nativeButtons = nativeWindow.document.querySelectorAll('[data-qb-fnos-path-picker]');
  assert.strictEqual(nativeButtons.length, 1);
  nativeButtons[0].click();
  await flush();
  assert.strictEqual(directory, false);
  assert.strictEqual(nativeInput.value, '/vol1/cert.pem');
  assert.deepStrictEqual(nativeEvents, [['input', true], ['change', true]]);
  assert.deepStrictEqual(nativeWindow.__qbToastCalls, []);
  assert.strictEqual(excludedInput.value, '');

  const vueWindow = makeWindow();
  const app = vueWindow.document.createElement('div');
  app.id = 'app';
  vueWindow.document.documentElement.appendChild(app);
  const output = addField(vueWindow, '输出文件', { value: '/old/example.torrent' });
  const move = addField(vueWindow, '移动到');
  const search = addField(vueWindow, '搜索');
  let emitted;
  const historyField = { type: { __name: 'HistoryField' } };
  app._vnode = { children: [
    { type: { __name: 'ServerPathField' }, el: output.field,
      props: { rules: [value => value.endsWith('.torrent')] },
      component: { emit(event, value) { emitted = [event, value]; } } },
    { type: { __name: 'MoveTorrentDialog' }, component: { subTree: { ...historyField, el: move.field } } },
    { ...historyField, el: search.field }
  ] };
  vueWindow.__qbFnOS = { pickUserFile: () => ['/vol1/new'] };
  picker.install(vueWindow);
  assert(move.holder.querySelector('[data-qb-fnos-path-picker]'));
  assert(!search.holder.querySelector('[data-qb-fnos-path-picker]'));
  output.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.deepStrictEqual(emitted, ['update:modelValue', '/vol1/new/example.torrent']);

  const window = makeWindow();
  let selected = '/vol1/下载 目录';
  let pickedOptions = null;
  window.__qbFnOS = { pickUserFile: (options) => { pickedOptions = options; return Promise.resolve([selected]); } };
  const target = addField(window, 'Default Save Path (complete)', { value: '/vol1/old' });
  const fileField = addField(window, 'Save path', { value: 'logs' });
  const disabled = addField(window, 'Default Download Path (incomplete torrents)', { disabled: true });
  picker.install(window);

  assert.strictEqual(target.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 1);
  const targetButton = target.holder.querySelector('[data-qb-fnos-path-picker]');
  assert.strictEqual(targetButton.getAttribute('aria-label'), '选择目录');
  assert(targetButton.innerHTML.includes('mdi-folder-open'));
  assert.strictEqual(targetButton.textContent, '');
  assert.strictEqual(fileField.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 0);
  assert.strictEqual(disabled.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 0);

  const alternativeWebUI = addField(window, 'Use Alternative WebUI', { value: '/ui/vuetorrent' });
  picker.install(window);
  window.observer.callback();
  assert.strictEqual(alternativeWebUI.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 1);

  window.observer.callback();
  assert.strictEqual(target.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 1);

  const events = [];
  target.input.addEventListener('input', (event) => events.push(event.type));
  target.input.addEventListener('change', (event) => events.push(event.type));
  target.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.strictEqual(target.input.value, selected);
  assert.deepStrictEqual(events, ['input', 'change']);
  assert.deepStrictEqual(pickedOptions.sidebarGroup, ['myFiles', 'otherShare', 'external', 'remote', 'favorites', 'team']);

  disabled.input.disabled = false;
  window.observer.callback();
  assert.strictEqual(disabled.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 1);

  const replacement = addField(window, 'Download Path (when incomplete)');
  window.observer.callback();
  assert.strictEqual(replacement.holder.querySelectorAll('[data-qb-fnos-path-picker]').length, 1);

  selected = null;
  const beforeCancel = target.input.value;
  target.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.strictEqual(target.input.value, beforeCancel);

  const desktop = makeWindow();
  const desktopField = addField(desktop, 'Default Save Path (complete)');
  desktop.__qbPickCallback = '/app/qbittorrent/__qb-pick-callback.html';
  let writable = true;
  let grants = 0;
  desktop.fetch = async () => ({ json: async () => ({ writable }) });
  desktop.__qbFnOS = {
    has: () => true,
    pickUserFile() { assert.fail('the directory picker should use pickFile'); },
    async pickFile() { return ['/vol2/shared']; },
    async authorizeUserFile(path) {
      assert.strictEqual(path, '/vol2/shared');
      grants += 1;
      return { code: 0, data: true };
    }
  };
  picker.install(desktop);
  desktopField.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.strictEqual(desktopField.input.value, '/vol2/shared');
  assert.strictEqual(grants, 0);
  writable = false;
  desktopField.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.strictEqual(grants, 1);

  const noSdkWindow = makeWindow();
  const noSdkField = addField(noSdkWindow, 'New path');
  picker.install(noSdkWindow);
  noSdkField.holder.querySelector('[data-qb-fnos-path-picker]').click();
  await flush();
  assert.strictEqual(noSdkWindow.__qbToastCalls.at(-1).type, 'error');

  const origin = 'http://nas.example';
  let url;
  let listener;
  const popup = {
    closed: false,
    location: { replace(href) { url = new URL(href); } },
    close() { this.closed = true; }
  };
  writable = true;
  const checkedPaths = [];
  const authWindow = {
    URL, Promise, crypto: require('crypto').webcrypto,
    location: { origin },
    __qbPickCallback: '/app/qbittorrent/__qb-pick-callback.html',
    __qbtToken: 'test-token',
    open(href) { url = new URL(href); popup.closed = false; return popup; },
    async fetch(endpoint, request) {
      assert.strictEqual(endpoint, '/app/qbittorrent/api/check-directory');
      assert.strictEqual(request.headers['X-Qbt-Token'], 'test-token');
      checkedPaths.push(JSON.parse(request.body).path);
      return { json: async () => ({ writable }) };
    },
    addEventListener(type, handler) { listener = handler; },
    removeEventListener() { listener = null; },
    setTimeout, clearTimeout, setInterval, clearInterval
  };
  const result = picker.pickWithAuthorization(authWindow, { directory: true, sidebarGroup: ['external'] });
  assert.strictEqual(url.pathname, '/app-auth/pick-file');
  assert.strictEqual(url.searchParams.get('directory'), 'true');
  assert.strictEqual(url.searchParams.get('redirectUri'), authWindow.__qbPickCallback);
  const data = { type: 'qb:pick', state: url.searchParams.get('state'), status: 'success', paths: ['/vol1/data'] };
  listener({ origin: 'http://other.example', source: popup, data });
  listener({ origin, source: {}, data });
  listener({ origin, source: popup, data: { ...data, state: 'wrong' } });
  assert(listener, 'unrelated messages must not consume the pending selection');
  listener({ origin, source: popup, data });
  assert.strictEqual(await result, '/vol1/data');
  assert.strictEqual(listener, null);
  assert(popup.closed);
  assert.deepStrictEqual(checkedPaths, ['/vol1/data']);

  const callbackPage = fs.readFileSync(path.join(__dirname, '..', 'app', 'ui', 'gateway', 'pick-callback.html'), 'utf8');
  const callbackScript = callbackPage.match(/<script>([\s\S]*?)<\/script>/)[1];
  function sendCallback(query) {
    const location = { origin, search: new URLSearchParams({ state: url.searchParams.get('state'), ...query }).toString() };
    const opener = {
      postMessage(data, targetOrigin) {
        assert.strictEqual(targetOrigin, origin);
        listener({ origin, source: popup, data });
      }
    };
    vm.runInNewContext(callbackScript, { location, window: { opener }, URLSearchParams });
  }
  function authorize(query, directory = true) {
    const result = picker.pickWithAuthorization(authWindow, { directory, sidebarGroup: [] });
    sendCallback(query);
    return result;
  }

  assert.strictEqual(await authorize({ status: 'success', path: JSON.stringify(['/vol1/data']) }), '/vol1/data');
  assert.strictEqual(await authorize({ status: 'cancel', error: 'access_denied' }), null);
  await assert.rejects(authorize({ status: 'error', error: 'access_denied' }), /文件选择或授权失败（access_denied）/);
  await assert.rejects(authorize({ status: 'success' }), /未返回有效的文件路径/);
  assert.strictEqual(await authorize({ status: 'success', path: JSON.stringify(['/vol1/cert.pem']) }, false), '/vol1/cert.pem');
  assert.strictEqual(url.pathname, '/app-auth/pick-user-file');

  writable = false;
  const needsGrant = picker.pickWithAuthorization(authWindow, { directory: true, sidebarGroup: [] });
  const firstState = url.searchParams.get('state');
  sendCallback({ status: 'success', path: JSON.stringify(['/vol2/共享 目录']) });
  await flush();
  assert.strictEqual(url.pathname, '/app-auth/authorize-user-file');
  assert.strictEqual(url.searchParams.get('path'), '/vol2/共享 目录');
  assert.notStrictEqual(url.searchParams.get('state'), firstState);
  assert(!popup.closed);
  sendCallback({ status: 'success', state: firstState });
  assert(!popup.closed);
  sendCallback({ status: 'success' });
  assert.strictEqual(await needsGrant, '/vol2/共享 目录');
  assert(popup.closed);

  console.log('path-picker tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
