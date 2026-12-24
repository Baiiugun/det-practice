import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('all seven practice pages enter through the binding check before their timers start', () => {
  for (const page of ['fb', 'rc', 'ir', 'ir-custom', 'iw', 'wp', 'ws']) {
    const html = read(page + '.html');
    assert.match(html.slice(0, 1024), /<meta charset="utf-8">/i, page);
    assert.ok(html.includes('<script src="student-access.js">'), page);
    assert.ok(html.includes('const SB = await buildSync();'), page);
    assert.ok(html.includes('await DetAccess.enter(api, teacherPreview)'), page);
    assert.ok(html.includes('const rpc = profile.call;'), page);
    assert.ok(!html.includes("api('rpc/' + fn"), page);
    assert.ok(!html.includes("localStorage.getItem(NAME_KEY)"), page);
    if (!['wp', 'ws'].includes(page)) assert.ok(html.includes('const teacherPreview = false;'), page);
  }
});

function sync(store) {
  const localStorage = new Proxy(store, {
    get(target, name) {
      if (name === 'getItem') return key => target[key];
      if (name === 'removeItem') return key => delete target[key];
      if (name === 'setItem') return (key, value) => { target[key] = value; };
      return target[name];
    }
  });
  const context = {
    setTimeout, clearTimeout, structuredClone, localStorage,
    window: { SYNC_ADAPTER: { task: 'IR' } }
  };
  return runInNewContext(read('student-access.js') + '\nDetAccess.saver', context);
}

test('only the same student can retry a queued submission, with server acknowledgment', async () => {
  const store = {};
  const saver = sync(store);
  const offline = saver(async () => { throw new Error('session_expired'); }, () => {}, 'studentA');
  offline({ id: 'first', status: 'submitted' }, { now: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(offline.lastOk, undefined);
  assert.equal(Object.keys(store).length, 1);
  const received = [];
  const send = async row => { received.push(row.id); return { ok: true }; };
  saver(send, () => {}, 'studentB').resume();
  assert.deepEqual(received, []);
  const again = saver(send, () => {}, 'studentA');
  again.resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(received, ['first']);
  assert.equal(again.lastOk, 'first');
  assert.deepEqual(store, {});
});

test('a delayed draft response cannot discard a final submission', async () => {
  const sent = [];
  let finishDraft;
  const draft = new Promise(resolve => { finishDraft = resolve; });
  const done = Promise.withResolvers();
  const save = sync({})(async row => {
    sent.push(row.status);
    if (row.status === 'in_progress') await draft;
    else done.resolve();
    return { ok: true };
  }, () => {}, 'studentA');
  save({ id: 'one', status: 'in_progress' }, { now: true });
  save({ id: 'one', status: 'submitted' }, { now: true });
  save({ id: 'one', status: 'in_progress' }, { now: true });
  finishDraft();
  await done.promise;
  assert.deepEqual(sent, ['in_progress', 'submitted']);
});
