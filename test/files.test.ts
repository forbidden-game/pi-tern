import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { fileLink, parseRef, location } from '../src/file.ts';
import { SessionFiles, toolFile } from '../src/files.ts';
import { mapReferences } from '../src/markdown.ts';

test('locations round-trip through Tern file URLs, including escaped names', () => {
  const ref = { path: '/project/图 #1.ts', line: 42, column: 3 };
  assert.deepEqual(parseRef('图 #1.ts:42:3', '/project'), ref);
  assert.deepEqual(parseRef(fileLink(ref), '/project'), ref);
  assert.equal(location(parseRef('a.ts#L7-L12', '/')!, true), ':7-12');
  for (const bad of ['file://bad.example/a', 'https://example/a', 'a:0', 'a:4-2', 'a\x1b[2J']) assert.equal(parseRef(bad, '/'), undefined);
  assert.equal(toolFile('read', { path: '@a:32', offset: 7 }, '/')?.path, '/a:32');
});

test('only link existing local file references outside code blocks, images and web URLs', () => {
  const text = '看 `src/file.ts:5:2`，还有 src/files.ts:8 和 [文档](AGENTS.md)。\n';
  const ignored = '```ts\nsrc/file.ts\n```\nhttps://example.com/src/file.ts [web](https://a.b) ![pic](AGENTS.md) `src/missing.ts`';
  const linked = mapReferences(text + ignored, process.cwd(), fileLink);
  assert.ok(linked.includes('[`src/file.ts:5:2`](file:'));
  assert.ok(linked.includes('file.ts#L5C2)'));
  assert.ok(linked.includes('files.ts#L8)'));
  assert.ok(linked.includes('[文档](file:'));
  assert.ok(linked.endsWith(ignored));
});

test('branch rebuild pairs out-of-order tools and preserves successful nested operations', () => {
  const files = new SessionFiles(process.cwd());
  const messages = [
    { role: 'assistant', content: [
      { type: 'text', text: '`AGENTS.md:3`' },
      { type: 'toolCall', id: 'a', name: 'edit', arguments: { path: 'src/file.ts' } },
      { type: 'toolCall', id: 'b', name: 'read', arguments: { path: 'gone' } },
    ] },
    { role: 'toolResult', toolCallId: 'b', toolName: 'read', isError: true },
    { role: 'toolResult', toolCallId: 'a', toolName: 'edit', details: { firstChangedLine: 19 } },
    { role: 'toolResult', toolCallId: 'c', toolName: 'codemode', isError: true, nestedCalls: { calls: [
      { id: 'c/1', name: 'read', arguments: { path: 'src/files.ts', offset: 9 }, status: 'ok' },
      { id: 'c/2', name: 'write', arguments: { path: 'ignored' }, status: 'unfinished' },
      { id: 'c/3', name: 'edit', status: 'ok' },
    ] } },
  ];
  files.restore(messages.map(message => ({ type: 'message', message })) as SessionEntry[]);
  files.tool('later', 'read', { path: 'src/file.ts' });
  assert.deepEqual(files.list().map(f => [f.path, f.line]), [
    [resolve('src/file.ts'), 19], [resolve('AGENTS.md'), 3], [resolve('src/files.ts'), 9],
  ]);
  assert.equal(files.editLine('a'), 19);
  files.restore([]);
  assert.deepEqual(files.list(), []);
  assert.equal(files.editLine('a'), undefined);
});
