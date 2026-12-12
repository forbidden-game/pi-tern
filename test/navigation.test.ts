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
