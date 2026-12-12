import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { Navigation, ternOpener } from '../src/navigation.ts';

test('one argv per path, position and intent, no shell or implicit new file', async () => {
  const calls: string[][] = [];
  const open = ternOpener({ exec: async (exe, args) => {
    calls.push([exe, ...args]);
    return { stdout: '', stderr: '', code: 0, killed: false, truncated: false };
  } }, 'tern', new AbortController().signal);
  const ref = { path: resolve('package.json'), line: 3, column: 2 };
  for (const mode of ['preview', 'open', 'split'] as const) await open(ref, mode);
  await assert.rejects(open({ path: '/not-a-real-file' }, 'preview'));
  const at = ref.path + ':3:2';
  assert.deepEqual(calls, [['tern','open','--preview',at], ['tern','open',at], ['tern','open','--split','right',at]]);
});

test('rapid changes supersede old previews, not explicit opens', async () => {
  const calls: string[] = [];
  const release = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const nav = new Navigation(async ({ path }) => {
    calls.push(path);
    if (path === 'first') await release.promise;
    if (path === 'last') done.resolve();
  }, assert.fail);
  nav.go({ path: 'first' }, 'preview');
  nav.go({ path: 'old' }, 'preview');
  nav.go({ path: 'keep' }, 'open');
  nav.go({ path: 'superseded' }, 'preview');
  nav.go({ path: 'last' }, 'preview');
  assert.deepEqual(calls, ['first']);
  release.resolve();
  await done.promise;
  assert.deepEqual(calls, ['first','keep','last']);
});

test('preview failures stay silent even when the last selection disappears; open and split still warn', async () => {
  const warnings: string[] = [];
  const attempted = Promise.withResolvers<void>();
  const nav = new Navigation(async (_, intent) => {
    attempted.resolve();
    throw new Error(`missing: ${intent}`);
  }, message => warnings.push(message));
  const ref = { path: 'removed.ts' };
  nav.follow(ref);
  await attempted.promise;
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(warnings, []);
  nav.go(ref, 'open');
  nav.go(ref, 'split');
  nav.go(ref, 'preview');
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(warnings, ['missing: open', 'missing: split']);
  assert.deepEqual(nav.recent(), []);
});

test('recent locations omit failures, duplicates, and late completions from other branches', async () => {
  const errors: string[] = [];
  const pending = Promise.withResolvers<void>();
  const nav = new Navigation(async ref => {
    if (ref.path === 'missing') throw new Error('missing');
    if (ref.path === 'slow') await pending.promise;
  }, message => errors.push(message));
  const tick = () => new Promise<void>(resolve => setImmediate(resolve));
  const first = { path: 'one', line: 1 };
  const second = { path: 'one', line: 14 };
  nav.go(first, 'preview');
  nav.go(second, 'open');
  nav.go(first, 'open');
  nav.go({ path: 'missing' }, 'open');
  await tick();
  assert.deepEqual(nav.recent(), [first, second]);
  assert.deepEqual(errors, ['missing']);
  nav.go({ path: 'slow' }, 'preview');
  nav.resetBranch();
  pending.resolve();
  await tick();
  assert.deepEqual(nav.recent(), []);
});
