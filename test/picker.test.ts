import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { getKeybindings, stripTerminalSequences, type Component } from '@earendil-works/pi-tui';
import { Navigation } from '../src/navigation.ts';
import { pickFile } from '../src/picker.ts';

test('one overlay cycles branch files, changes and recent locations without opening anything', async () => {
  const actions: string[] = [];
  const nav = new Navigation(async ref => { actions.push(ref.path); }, assert.fail);
  nav.go({ path: '/p/visited.ts', line: 42 }, 'preview');
  await new Promise<void>(resolve => setImmediate(resolve));
  const style = (_: string, text: string) => text;
  const ctx = { cwd: '/p', ui: {
    pasteToEditor: (text: string) => actions.push(text),
    async custom(build: (...args: unknown[]) => Component) {
      const view = build({ terminal: { rows: 20 }, requestRender() {} }, { fg: style, bg: style }, getKeybindings(), () => {});
      const screen = () => stripTerminalSequences(view.render(76).join('\n'));
      assert.match(screen(), /文件 2/);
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
    { source: 'edit', path: '/p/changed.ts', line: 5 },
    { source: 'read', path: '/p/read.ts' },
  ], nav);
  assert.deepEqual(actions, ['/p/visited.ts', 'visited.ts:42 ']);
});
