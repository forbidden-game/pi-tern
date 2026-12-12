import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { hyperlink, ScrollView, stripTerminalSequences, Text, TuiAltScreen, VStack, type Terminal } from '@earendil-works/pi-tui';
import { ReadingPosition } from '../src/viewport.ts';

const href = 'pi-tern://session/ref';

function fullscreen(t: TestContext) {
  const terminal = {
    columns: 100, rows: 8, kittyProtocolActive: false,
    start() {}, stop() {}, async drainInput() {}, write() {}, moveBy() {}, hideCursor() {}, showCursor() {},
    clearLine() {}, clearFromCursor() {}, clearScreen() {}, setTitle() {}, setProgress() {}, setProgramStatus() {},
  } satisfies Terminal;
  const tui = new TuiAltScreen(terminal);
  const messages = Array.from({ length: 40 }, (_, i) =>
    `Message number ${i}: ${'word '.repeat(15)}\n${i} ${hyperlink('文件.ts', href)}`);
  const document = new Text(messages.join('\n'), 0, 0);
  const transcript = new ScrollView(document, { primary: true, follow: 'end' });
  const position = new ReadingPosition(tui);
  tui.addChild(document);
  tui.setLayoutRoot(new VStack([{ component: transcript, basis: 0, grow: 1 }, position]));
  tui.start();
  t.after(() => { position.dispose(); tui.stop({ preserveScreen: true }); });
  tui.renderNow();
  transcript.scrollTo(56);
  tui.renderNow();
  const line = (row: number) => stripTerminalSequences(tui.getScreenLines()[row]).trim();
  const resize = async (width: number) => {
    terminal.columns = width;
    tui.renderNow();
    await Promise.resolve();
  };
  return { tui, position, line, resize };
}

test('the same occurrence of a clicked file stays on its screen row through a multi-step split', async t => {
  const { tui, position, line, resize } = fullscreen(t);
  assert.equal(line(1), '28 文件.ts');
  position.capture(href, false);
  for (const width of [98, 65, 38]) {
    await resize(width);
    assert.equal(line(1), '28 文件.ts');
    assert.equal(tui.isFollowingOutput, false);
  }
});

test('opening from a picker without a visible link preserves the text at the top', async t => {
  const { position, line, resize } = fullscreen(t);
  assert.match(line(0), /^Message number 28:/);
  position.capture('pi-tern://session/other', false);
  await resize(43);
  assert.match(line(0), /^Message number 28:/);
});

test('no correction for preview reuse, manual scroll, a cancelled open, or following the end', async t => {
  const { tui, position, resize } = fullscreen(t);
  position.capture(href, false);
  await resize(100);
  assert.equal(tui.viewportTop, 56);
  tui.scrollBy(-6);
  await resize(64);
  assert.equal(tui.viewportTop, 50);
  position.capture(href, false);
  position.cancel();
  await resize(40);
  assert.equal(tui.viewportTop, 50);
  tui.scrollToBottom();
  tui.renderNow();
  position.capture(href, false);
  await resize(30);
  assert.equal(tui.isFollowingOutput, true);
});
