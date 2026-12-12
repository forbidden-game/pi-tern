import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Input, fuzzyFilter, matchesKey, sliceByColumn, truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { displayPath, existingPaths, location } from './file.ts';
import type { SessionFile } from './files.ts';
import type { Navigation } from './navigation.ts';

const labels = { edit: '修改', write: '写入', mention: '提及', read: '读取', visit: '访问' };

export async function pickFile(ctx: ExtensionContext, branch: SessionFile[], nav: Navigation, query = '') {
  const recent = nav.recent();
  const available = await existingPaths([...branch, ...recent]);
  const files = branch.filter(f => available.has(f.path));
  const history = recent.filter(f => available.has(f.path));
  const views = [
    { name: '文件', files },
    { name: '改动', files: files.filter(f => f.source === 'edit' || f.source === 'write') },
    { name: '历史', files: history.map(f => ({ ...f, source: 'visit' as const })) },
  ].filter(view => view.files.length);
  if (!views.length) {
    ctx.ui.notify('本分支暂无可浏览的文件。Ctrl+F12 可搜索项目文件。', 'info');
    return;
  }
  const rows = views.map(view => view.files.map(file => ({ file, name: displayPath(file.path, ctx.cwd) })));
  await ctx.ui.custom<void>((tui, theme, keys, done) => {
    const input = new Input();
    input.setValue(query);
    let view = 0;
    const filter = () => fuzzyFilter(rows[view], input.getValue(), row => row.name);
    let matches = filter();
    let selected = 0;
    let start = 0;
    const height = () => Math.max(1, Math.min(12, tui.terminal.rows - 7));
    function move(next: number) {
      selected = Math.max(0, Math.min(next, matches.length - 1));
      nav.follow(matches[selected]?.file);
      tui.requestRender();
    }
    function choose(action: 'open' | 'split' | 'preview' | 'quote') {
      const row = matches[selected];
      if (!row) return;
      if (action === 'preview') { nav.go(row.file, 'preview'); return; }
      done();
      if (action === 'quote') ctx.ui.pasteToEditor(`${row.name}${location(row.file, true)} `);
      else nav.go(row.file, action);
    }
    return {
      get focused() { return input.focused; },
      set focused(value: boolean) { input.focused = value; },
      invalidate() { input.invalidate(); },
      dispose() { nav.cancelPreview(); },
      handleInput(data) {
        if (keys.matches(data, 'tui.select.cancel')) return done();
        if (keys.matches(data, 'tui.select.up')) return move(selected - 1);
        if (keys.matches(data, 'tui.select.down')) return move(selected + 1);
        if (keys.matches(data, 'tui.select.pageUp')) return move(selected - height());
        if (keys.matches(data, 'tui.select.pageDown')) return move(selected + height());
        if (matchesKey(data, 'ctrl+enter')) return choose('split');
        if (keys.matches(data, 'tui.select.confirm')) return choose('open');
        if (matchesKey(data, 'space')) return choose('preview');
        if (matchesKey(data, 'shift+tab')) {
          nav.cancelPreview();
          view = (view + 1) % views.length;
          matches = filter();
          selected = 0;
          return tui.requestRender();
        }
        if (matchesKey(data, 'tab')) return choose('quote');
        const before = input.getValue();
        input.handleInput(data);
        if (before !== input.getValue()) { matches = filter(); move(0); }
        else tui.requestRender();
      },
      handleMouse(event) {
        if (event.type === 'wheel') {
          move(selected + Math.sign(event.wheelDelta ?? 0));
          return { handled: true };
        }
        const row = start + event.y - 2;
        if (event.type !== 'click' || event.button !== 'left' || event.y < 2 || event.y >= 2 + height() || !matches[row]) return;
        selected = row;
        choose(event.ctrl ? 'split' : event.clickCount === 2 ? 'open' : 'preview');
        return { handled: true };
      },
      render(width) {
        const w = Math.max(1, width - 2);
        const fit = (s: string) => truncateToWidth(s, w, '…', true);
        const border = (l: string, r: string) => theme.fg('border', l + '─'.repeat(w) + r);
        const row = (s: string) => theme.fg('border', '│') + fit(s) + theme.fg('border', '│');
        const lines = [border('╭', '╮')];
        const title = ` ${views[view].name} ${matches.length}  `;
        lines.push(row(theme.fg('accent', title) + input.render(Math.max(1, w - visibleWidth(title)))[0]));
        start = Math.max(0, Math.min(selected - Math.floor(height() / 2), matches.length - height()));
        for (const [i, { name, file }] of matches.slice(start, start + height()).entries()) {
          const active = start + i === selected;
          const label = theme.fg(file.source === 'edit' || file.source === 'write' ? 'success' : 'dim', labels[file.source]);
          const suffix = location(file, true);
          const max = Math.max(4, w - 9 - suffix.length);
          const size = visibleWidth(name);
          const path = size <= max ? name : '…' + sliceByColumn(name, size - max + 1, max - 1, true);
          const content = ` ${active ? '›' : ' '} ${label}  ${theme.fg(active ? 'accent' : 'text', path)}${theme.fg('muted', suffix)}`;
          lines.push(row(active ? theme.bg('selectedBg', fit(content)) : content));
        }
        if (!matches.length) lines.push(row(theme.fg('dim', ' 没有匹配的文件')));
        const cycle = views.length > 1 ? `  ⇧Tab ${views[(view + 1) % views.length].name}` : '';
        lines.push(row(theme.fg('dim', ` ↑↓ 预览  ↵ 打开  ^↵ 分屏  Tab 引用${cycle}  Esc 返回`)), border('╰', '╯'));
        return lines.map(line => truncateToWidth(line, width));
      },
    };
  }, { overlay: true, overlayOptions: { width: 76, margin: 1 } });
}
