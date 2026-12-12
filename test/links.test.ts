import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Text, getOsc8LinkAtColumn, hyperlink, stripTerminalSequences } from '@earendil-works/pi-tui';
import { fileLink } from '../src/file.ts';
import { ToolLink } from '../src/links.ts';
import { SessionFiles } from '../src/files.ts';

test('file target changes, Pi header, other URLs and downstream rendering do not', () => {
  const files = new SessionFiles('/tmp');
  const ref = { path: '/tmp/代码.ts' };
  const call = new Text(`edit ${hyperlink('代码.ts', fileLink(ref))} ${hyperlink('docs', 'https://example.org')}`, 0, 0);
  const before = call.render(48);
  const header = new ToolLink(call, ref, 'one', { files, href: fileLink, go: assert.fail });
  files.tool('one', 'edit', ref, { firstChangedLine: 42 });
  const after = header.render(48);
  assert.equal(stripTerminalSequences(after[0]), stripTerminalSequences(before[0]));
  assert.equal(getOsc8LinkAtColumn(after[0], 6), fileLink({ ...ref, line: 42 }));
  assert.equal(getOsc8LinkAtColumn(before[0], 6), fileLink(ref));
  assert.equal(getOsc8LinkAtColumn(after[0], 14), 'https://example.org');
});
