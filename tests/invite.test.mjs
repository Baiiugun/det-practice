import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const makeLink = runInNewContext(read('teacher-access.js') + '\ndetInviteURL', { URL });
const home = 'https://class.example/det-practice/';
const value = 'ABCD'.repeat(6);
const link = makeLink(value, home + 'teacher.html?view=private#old');

test('the teacher shares a full HTTPS link with a fragment-only code', () => {
  const url = new URL(link);
  assert.equal(url.hash, '#bind=' + value);
  url.hash = '';
  assert.equal(url.href, home + 'fb.html?join=1');
  assert.throws(() => makeLink('invalid', home));
  assert.throws(() => makeLink(value, 'http://class.example/'));
});

async function open(href, existing) {
  const elements = new Map();
  function el(name) {
    if (!elements.has(name)) elements.set(name, {
      dataset: {}, querySelector: el, setAttribute() {}, showModal() {}, focus() {}
    });
    return elements.get(name);
  }
  const actions = [], storage = new Map(), paths = [];
  if (existing) storage.set('det-practice.device.v1', existing);
  const sandbox = {
    URL, crypto, location: { href, replace: path => paths.push(path) },
    history: { replaceState: (_, __, path) => paths.push(path) },
    document: { createElement: el, body: { append() {} } },
    localStorage: {
      getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v),
      removeItem: k => storage.delete(k)
    }
  };
  const enter = runInNewContext(read('student-access.js') + '\nDetAccess.enter', sandbox);
  const api = async (path, opts) => {
    assert.equal(path, 'rpc/det_student');
    actions.push(JSON.parse(opts.body));
    return { id: 'example', name: 'DEMO' };
  };
  const ready = enter(api, false);
  return { ready, actions, paths, el, storage };
}

test('preview does not bind, confirmation redeems once then opens the directory', async () => {
  const { actions, paths, storage, el } = await open(link);
  assert.deepEqual(paths, ['/det-practice/fb.html']);
  assert.equal(actions.length, 0);
  assert.equal(storage.size, 0);
  assert.equal(el('input').disabled, true);
  const confirm = () => el('form').onsubmit({ preventDefault() {} });
  await Promise.all([confirm(), confirm()]);
  assert.deepEqual(actions.map(a => a.p_action), ['bind']);
  assert.equal(actions[0].p_data.code, value);
  assert.equal(storage.get('det-practice.device.v1'), actions[0].p_session);
  assert.notEqual(actions[0].p_session, value);
  assert.equal(paths.at(-1), './');
});

test('a valid existing session cannot be overwritten by an invitation', async () => {
  const { actions, paths, storage, ready } = await open(link, 'already-bound');
  await ready;
  assert.deepEqual(actions.map(a => a.p_action), ['me']);
  assert.equal(storage.get('det-practice.device.v1'), 'already-bound');
  assert.deepEqual(paths, ['/det-practice/fb.html']);
});

test('ordinary question hashes survive and broken links cannot auto-bind', async () => {
  const direct = await open(home + 'fb.html#26');
  assert.deepEqual(direct.paths, []);
  const broken = await open(home + 'fb.html?join=1#bind=bad');
  assert.deepEqual(broken.paths, ['/det-practice/fb.html']);
  assert.equal(broken.actions.length, 0);
  assert.match(broken.el('[role=status]').textContent, /链接不完整/);
});
