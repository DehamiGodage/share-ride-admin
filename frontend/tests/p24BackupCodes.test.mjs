import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadBackupCodes, warnIfUnsaved } from '../src/features/admins/backupCodes.js';

function browser(t) {
  const events = new Map();
  const page = {
    timers: [], events,
    addEventListener(name, cb) { events.set(name, cb); },
    removeEventListener(name, cb) { if (events.get(name) === cb) events.delete(name); },
    setTimeout(cb) { page.timers.push(cb); },
  };
  const link = {
    click() { page.clicked = true; },
    remove() { page.removed = true; },
  };
  const doc = {
    createElement(type) { assert.equal(type, 'a'); return link; },
    body: { appendChild(a) { assert.equal(a, link); } },
  };
  globalThis.window = page;
  globalThis.document = doc;
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  t.mock.method(URL, 'createObjectURL', blob => { page.file = blob; return 'blob:test'; });
  t.mock.method(URL, 'revokeObjectURL', value => { page.revoked = value; });
  return { page, link };
}

test('download contains exactly the ten displayed codes in order and releases its URL', async t => {
  const { page, link } = browser(t);
  const codes = Array.from({ length: 10 }, (_, i) => 'demo-code-' + i);
  downloadBackupCodes(codes);
  assert.equal(link.download, 'share-ride-backup-codes.txt');
  assert.equal(link.href, 'blob:test');
  assert.equal(page.clicked, true);
  assert.equal(page.removed, true);
  assert.equal(await page.file.text(), codes.join('\r\n') + '\r\n');
  page.timers[0]();
  assert.equal(page.revoked, link.href);
});

test('failed download still cleans up and leaves the codes available', t => {
  const { page, link } = browser(t);
  link.click = () => { throw Error('Download blocked'); };
  const codes = ['demo-code'];
  assert.throws(() => downloadBackupCodes(codes), /blocked/);
  assert.deepEqual(codes, ['demo-code']);
  assert.equal(page.removed, true);
  page.timers[0]();
  assert.equal(page.revoked, 'blob:test');
});

test('browser warning is active only while codes remain unsaved', t => {
  const { page } = browser(t);
  for (const step of ['checking', 'password', 'authenticator', 'invalid']) {
    assert.equal(warnIfUnsaved(step, false), undefined);
  }
  const cleanup = warnIfUnsaved('codes', false);
  const event = { preventDefault() { this.cancelled = true; } };
  page.events.get('beforeunload')(event);
  assert.equal(event.cancelled, true);
  assert.equal(event.returnValue, true);
  downloadBackupCodes(['demo-code']);
  assert.equal(page.events.size, 1);
  cleanup();
  assert.equal(warnIfUnsaved('codes', true), undefined);
  assert.equal(page.events.size, 0);
});

test('an empty or malformed code list produces no file', t => {
  const { page } = browser(t);
  assert.throws(() => downloadBackupCodes([]));
  assert.throws(() => downloadBackupCodes(['no\nnewlines']));
  assert.equal(page.clicked, undefined);
});
