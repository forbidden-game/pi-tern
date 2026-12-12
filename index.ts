import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Channel } from './src/channel.ts';
import { fileLink, parseRef, type FileRef } from './src/file.ts';
import { registerLinks } from './src/links.ts';
import { SessionFiles } from './src/files.ts';
import { Navigation, ternOpener } from './src/navigation.ts';
import { pickFile } from './src/picker.ts';
import { ReadingPosition } from './src/viewport.ts';

export default function piTern(pi: ExtensionAPI) {
  const { TERN_PANE, TERN_EXE, TERM_PROGRAM } = process.env;
  if (TERM_PROGRAM !== 'tern' || !TERN_PANE || !TERN_EXE) return;

  const lifetime = new AbortController();
  let files: SessionFiles;
  let nav: Navigation | undefined;
  let position: ReadingPosition | undefined;
  let picking = false;
  let channel: Channel | undefined;
  let desktopLinks = false;
  const href = (ref: FileRef) => desktopLinks && channel ? channel.link(ref) : fileLink(ref);
  registerLinks(pi, () => nav && { files, href, go: (ref, action) => nav?.go(ref, action) });

  pi.on('session_start', async (_, ctx) => {
    if (ctx.mode !== 'tui') return;
    files = new SessionFiles(ctx.cwd);
    files.restore(ctx.sessionManager.getBranch());
    ctx.ui.setWidget('pi-tern:position', tui => (position = new ReadingPosition(tui)));
    const open = ternOpener(pi, TERN_EXE, lifetime.signal);
    nav = new Navigation(async (ref, intent) => {
      position?.capture(href(ref), pi.getSettings().fullscreenScrollbar === 'always');
      try { await open(ref, intent); }
      catch (err) { position?.cancel(); throw err; }
      position?.settle();
    }, msg => ctx.ui.notify(msg, 'warning'));
    const runtime = process.env.XDG_RUNTIME_DIR;
    if (process.platform !== 'linux' || !runtime) return;
    try {
      channel = new Channel(TERN_PANE, ref => nav?.go(ref, 'preview'), text => ctx.ui.pasteToEditor(text));
      await channel.listen(runtime);
      const data = process.env.XDG_DATA_HOME || join(homedir(), '.local/share');
      const mode = process.argv.indexOf('--tui-mode');
      const fullscreen = (mode < 0 ? pi.getSettings().tuiMode : process.argv[mode + 1]) !== 'regular';
      desktopLinks = fullscreen && existsSync(join(data, 'applications/pi-tern.desktop'));
    } catch (err) {
      ctx.ui.notify(`Pi × Tern 仅启用文件导航：${(err as Error).message}`, 'warning');
    }
  });
  pi.on('session_tree', (_, ctx) => {
    if (!nav) return;
    position?.cancel();
    nav.resetBranch();
    channel?.clear();
    files.restore(ctx.sessionManager.getBranch());
  });
  pi.on('tool_result', event => {
    if (nav && !event.isError) files.tool(event.toolCallId, event.toolName, event.input, event.details);
  });
  pi.on('message_end', ({ message }) => {
    if (!nav || message.role !== 'assistant') return;
    for (const part of message.content) if (part.type === 'text') files.mentions(part.text);
  });
  pi.on('session_shutdown', () => {
    position?.cancel();
    channel?.close();
    nav?.dispose();
    nav = undefined;
    lifetime.abort();
  });

  async function browse(ctx: ExtensionContext, query = '') {
    if (!nav || picking) return;
    picking = true;
    try { await pickFile(ctx, files.list(), nav, query); }
    finally { picking = false; }
  }
  pi.registerShortcut('alt+o', { description: '浏览本分支的文件', handler: ctx => browse(ctx) });
  pi.registerCommand('files', {
    description: '浏览本分支的文件（Alt+O），可附搜索词',
    handler: (query, ctx) => browse(ctx, query),
  });
  const commands = { preview: '预览', open: '打开', split: '独立分屏打开' } as const;
  for (const intent of Object.keys(commands) as Array<keyof typeof commands>) {
    pi.registerCommand(intent, {
      description: `在 Tern 中${commands[intent]}文件：/${intent} 路径[:行[:列]]`,
      handler: async (args, ctx) => {
        if (!nav) return;
        const ref = parseRef(args, ctx.cwd);
        if (!ref) return ctx.ui.notify(`用法：/${intent} 路径[:行[:列]]`, 'warning');
        nav.go(ref, intent);
      },
    });
  }
}
