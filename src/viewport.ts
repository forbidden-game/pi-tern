import { stripTerminalSequences, TuiAltScreen, type Component, type TUI } from '@earendil-works/pi-tui';

// A wrapped OSC 8 link can occupy several consecutive rows. Count occurrences,
// not rows: the same file may have been mentioned much earlier in the chat.
function occurrences(lines: readonly string[], matches: (line: string) => boolean) {
  const starts: number[] = [];
  let inside = false;
  for (const [i, line] of lines.entries()) {
    const hit = matches(line);
    if (hit && !inside) starts.push(i);
    inside = hit;
  }
  return starts;
}

function readingAnchor(tui: TuiAltScreen, href: string, scrollbar: boolean) {
  // Pi mounts the transcript first, separately from the editor and overlays.
  const document = tui.children[0];
  if (!document || tui.isFollowingOutput) return;
  const lines = (width: number) => document.render(Math.max(1, width - Number(scrollbar)));
  const top = tui.viewportTop;
  const before = lines(tui.terminal.columns);
  const link = `\x1b]8;;${href}\x1b\\`;
  const offset = tui.getScreenLines().findIndex(line => line.includes(link));
  let row = top + Math.max(0, offset);
  let matches = (line: string) => line.includes(link);
  if (offset < 0) {
    // For a picker or slash command anchor the first readable line, not the overlay.
    const limit = Math.min(before.length, top + tui.terminal.rows);
    while (row < limit && !stripTerminalSequences(before[row]).trim()) row++;
    if (row >= limit) return;
    const prefix = stripTerminalSequences(before[row]).trim().slice(0, 16);
    matches = line => stripTerminalSequences(line).includes(prefix);
  }
  if (!before[row] || !matches(before[row])) return;
  // Don't scan the transcript when Tern just reuses a preview pane.
  let old: number[] | undefined;
  let expectedTop = top;
  return (width: number) => {
    if (!(tui instanceof TuiAltScreen) || tui.children[0] !== document || tui.isFollowingOutput ||
        tui.viewportTop !== expectedTop || tui.terminal.columns !== width) return;
    old ??= occurrences(before, matches);
    const next = occurrences(lines(width), matches);
    if (next.length !== old.length) return;
    const index = old.findLastIndex(start => start <= row);
    const target = next[index] - (old[index] - top);
    const delta = target - expectedTop;
    if (delta) {
      tui.scrollBy(delta);
      expectedTop = tui.viewportTop;
      tui.renderNow();
    }
  };
}

// Pi keeps a physical row number when a split narrows the terminal. This
// zero-height widget observes only the resize immediately following an open.
export class ReadingPosition implements Component {
  private readonly tui: TUI;
  private pending?: { width: number; restore: (width: number) => void };
  private timeout?: ReturnType<typeof setTimeout>;

  constructor(tui: TUI) { this.tui = tui; }

  capture(href: string, scrollbar: boolean) {
    this.cancel();
    if (!(this.tui instanceof TuiAltScreen)) return;
    const restore = readingAnchor(this.tui, href, scrollbar);
    if (!restore) return;
    this.pending = { width: this.tui.terminal.columns, restore };
  }

  // The PTY resize can arrive just after the CLI exits.
  settle() {
    clearTimeout(this.timeout);
    if (this.pending) this.timeout = setTimeout(() => this.cancel(), 150).unref();
  }

  render(width: number) {
    const pending = this.pending;
    if (pending && width > pending.width) this.cancel();
    if (pending && width < pending.width) {
      // Tern can halve the pane in several steps. Wait for Pi to lay out each
      // new document before scrolling past what used to be its last row.
      pending.width = width;
      this.settle();
      queueMicrotask(() => {
        if (this.pending === pending && width === pending.width) pending.restore(width);
      });
    }
    return [];
  }

  invalidate() {}
  cancel() {
    clearTimeout(this.timeout);
    this.pending = undefined;
  }
  dispose() { this.cancel(); }
}
