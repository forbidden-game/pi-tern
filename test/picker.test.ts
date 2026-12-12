import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { getKeybindings, stripTerminalSequences, type Component } from '@earendil-works/pi-tui';
import { Navigation } from '../src/navigation.ts';
import { pickFile } from '../src/picker.ts';

test('picker filters stale paths in every view and keeps real temporary files', async t => {
  const cwd = await mkdtemp('/tmp/pi-tern-picker-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const removed = `${cwd}/removed.ts`;
  const visited = `${cwd}/visited.ts`;
  for (const path of [removed, visited, `${cwd}/changed.ts`, `${cwd}/read.ts`]) await writeFile(path, '');
  await symlink(removed, `${cwd}/dangling.ts`);
  const actions: string[] = [];
  const nav = new Navigation(async ref => { actions.push(ref.path); }, assert.fail);
  nav.go({ path: visited, line: 42 }, 'preview');
  nav.go({ path: removed }, 'open');
  await new Promise<void>(resolve => setImmediate(resolve));
  await unlink(removed);
  const style = (_: string, text: string) => text;
  const ctx = { cwd, ui: {
    pasteToEditor: (text: string) => actions.push(text),
    async custom(build: (...args: unknown[]) => Component) {
      const view = build({ terminal: { rows: 20 }, requestRender() {} }, { fg: style, bg: style }, getKeybindings(), () => {});
      const screen = () => stripTerminalSequences(view.render(76).join('\n'));
      assert.match(screen(), /文件 2/);
      assert.doesNotMatch(screen(), /removed|dangling/);
      view.handleInput!('\x1b[Z');
      assert.match(screen(), /改动 1/);
      assert.match(screen(), /changed.ts:5/);
      assert.doesNotMatch(screen(), /read.ts/);
      view.handleInput!('\x1b[Z');
      assert.match(screen(), /历史 1/);
      view.handleInput!('\t');
    },
  } } as unknown as ExtensionContext;
  await pickFile(ctx, [
    { source: 'edit', path: `${cwd}/changed.ts`, line: 5 },
    { source: 'write', path: removed },
    { source: 'read', path: `${cwd}/read.ts` },
    { source: 'read', path: `${cwd}/dangling.ts` },
    { source: 'read', path: cwd },
  ], nav);
  assert.deepEqual(actions, [visited, removed, 'visited.ts:42 ']);
});
