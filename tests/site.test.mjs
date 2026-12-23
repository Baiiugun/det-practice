import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Script } from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const home = read('index.html');
const teacher = read('作答记录-老师登录版本.html');

// Read JSON literals only. IR declares STAGES on the same line as SETS.
function data(html, name) {
  const line = html.split('\n').find(s => s.startsWith('const ' + name + '=') || s.startsWith('const ' + name + ' ='));
  assert.ok(line, 'missing ' + name);
  return JSON.parse(line.slice(line.indexOf('=') + 1).replace(/, STAGES=.+$|;$/, ''));
}

const index = data(teacher, 'QUESTION_INDEX');
const rcInfo = data(teacher, 'RC_INFO');
// Catalog key, filename, total, added in the December expansion
const pages = [
  ['FB', 'fb.html', 101, 0], ['RC', 'rc.html', 90, 45],
  ['IR', 'ir.html', 80, 50], ['IRX', 'ir-custom.html', 20, 0],
  ['IW', 'iw.html', 60, 30], ['WP', 'wp.html', 60, 30], ['WS', 'ws.html', 60, 30],
];

test('published pages have valid inline JS and use the same AIDAP project', () => {
  const endpoint = 'br-cute-tahr-8eff7472.supabase.aidap-global.cn-beijing.volces.com';
  for (const file of ['index.html', ...pages.map(p => p[1]), '作答记录-老师登录版本.html']) {
    const html = read(file);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(scripts.length, file);
    for (const [, source] of scripts) new Script(source, { filename: file }); // compile only
    if (file !== 'index.html') {
      const hosts = html.match(/[-\w.]+\.supabase\.[-\w.]+/g);
      assert.deepEqual([...new Set(hosts)], [endpoint], file);
    }
  }
});

test('catalog, student links and teacher filters agree on every question', () => {
  const expected = {};
  for (const [key, file, total, added] of pages) {
    const html = read(file);
    const task = key === 'IRX' ? 'IR' : key;
    const catalog = data(home, key);
    const bank = data(html, ['IW', 'WP', 'WS'].includes(key) ? 'DATA' : 'SETS');
    assert.equal(catalog.length, total, file);
    assert.equal(bank.length, total, file);
    assert.equal(catalog.filter(q => q.added).length, added, file);
    assert.ok(home.includes(key.toLowerCase() + ': { data: ' + key + ", page: '" + file + "'"), file);
    const adapter = new RegExp("window\\.SYNC_ADAPTER = \\{\\s*task:\\s*'" + task + "'");
    assert.ok(adapter.test(html), file);
    for (const rpc of ['student_save', 'student_find', 'student_abandon', 'vocab_list', 'vocab_add', 'vocab_remove']) {
      assert.ok(html.includes("rpc('" + rpc + "'"), file + ' ' + rpc);
    }
    const byNumber = new Map(bank.map(q => [q.num ?? q.number, q]));
    assert.equal(byNumber.size, total, file);
    expected[task] ??= {};
    for (const { num, lv, added, n } of catalog) {
      const label = file + '#' + num;
      assert.ok(Number.isInteger(num) && byNumber.has(num), label);
      assert.ok(!Object.hasOwn(expected[task], num), 'duplicate ' + label);
      assert.equal(byNumber.get(num).difficulty, lv, label);
      if (task === 'FB') assert.equal(byNumber.get(num).qs.length, n, label);
      expected[task][num] = { level: lv, edition: added ? 'new' : 'existing' };
      assert.deepEqual(index[task][num], expected[task][num], label);
    }
  }
  assert.deepEqual(index, expected);
});

test('FB has 1,000 unique items with the answer at the given offset', () => {
  const questions = data(read('fb.html'), 'SETS').flatMap(s => s.qs);
  assert.equal(questions.length, 1000);
  assert.equal(new Set(questions.map(q => q.n)).size, questions.length);
  for (const { n, s, ms, w, k } of questions) {
    assert.equal(s.slice(ms, ms + w.length), w, 'FB ' + n);
    assert.ok(k > 0 && k < w.length, 'FB ' + n);
  }
});

test('RC answers match the teacher analysis, blank by blank', () => {
  let total = 0;
  for (const q of data(read('rc.html'), 'SETS')) {
    const blanks = q.tokens.filter(Array.isArray);
    const info = rcInfo[q.num];
    assert.equal(q.timer, 180);
    assert.equal(q.nblanks, blanks.length);
    assert.equal(Object.keys(info.blanks).length, blanks.length);
    assert.equal(info.title, q.title);
    blanks.forEach(([given, suffix], i) => {
      const slot = info.blanks[i + 1];
      assert.equal(slot.given, given);
      assert.equal(slot.answer, given + suffix, 'RC ' + q.num + ' blank ' + (i + 1));
    });
    total += blanks.length;
  }
  assert.equal(total, 936);
});

test('both IR banks have answerable choices and highlight spans', () => {
  for (const file of ['ir.html', 'ir-custom.html']) {
    for (const q of data(read(file), 'SETS')) {
      const gaps = q.cs_tokens.filter(t => t.t === 'gap');
      assert.equal(q.timer, 480);
      assert.ok(gaps.length);
      for (const item of [...gaps, q.cp, q.idea, q.title]) {
        assert.ok(item.answer && item.options.includes(item.answer), file + '#' + q.num);
      }
      assert.equal(q.hl.questions.length, 2);
      for (const item of q.hl.questions) {
        assert.ok(item.answer && q.passage.includes(item.answer), file + '#' + q.num);
      }
    }
  }
});

test('writing timers, prompts and all local photo assets', () => {
  for (const { part1, part2 } of data(read('iw.html'), 'DATA')) {
    assert.ok(part1.prompt && part2.prompt);
    assert.deepEqual([part1.prep_seconds, part1.timer_seconds, part2.timer_seconds], [30, 300, 180]);
  }
  for (const q of data(read('ws.html'), 'DATA')) {
    assert.ok(q.prompt);
    assert.deepEqual([q.prep, q.timer, q.minWords], [30, 300, 120]);
  }
  const photos = data(read('wp.html'), 'DATA');
  for (const q of photos) {
    assert.deepEqual([q.timer, q.minWords], [60, 30]);
    assert.equal(q.image, 'wp-images/' + q.num + '.jpg');
    const jpeg = readFileSync(new URL('../' + q.image, import.meta.url));
    assert.equal(jpeg.readUInt16BE(0), 0xffd8, q.image);
    assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9, q.image);
  }
  const files = readdirSync(new URL('../wp-images/', import.meta.url)).filter(s => s.endsWith('.jpg'));
  assert.equal(files.length, photos.length);
});

test('private files are ignored and no ignored file is tracked', () => {
  const git = (...args) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  const samples = ['.env', 'x/.env.local', 'cookie.txt', 'x/cookies.json', '.secrets/token.txt',
    'x/service-account.json', 'backup.sql.gz', 'x/01.sql', 'cert.key', 'private.dump'];
  assert.deepEqual(git('check-ignore', '--no-index', ...samples).trim().split('\n'), samples);
  assert.equal(git('ls-files', '--cached', '--ignored', '--exclude-from=.gitignore'), '');
});
