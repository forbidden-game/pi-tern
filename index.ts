import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { parseRef } from './src/file.ts';
import { SessionFiles } from './src/files.ts';
import { Navigation, ternOpener } from './src/navigation.ts';
import { pickFile } from './src/picker.ts';

export default function piTern(pi: ExtensionAPI) {
  const { TERN_PANE, TERN_EXE, TERM_PROGRAM } = process.env;
  if (TERM_PROGRAM !== 'tern' || !TERN_PANE || !TERN_EXE) return;

  const lifetime = new AbortController();
  let files: SessionFiles;
  let nav: Navigation | undefined;
  let picking = false;

  pi.on('session_start', (_, ctx) => {
    if (ctx.mode !== 'tui') return;
    files = new SessionFiles(ctx.cwd);
    files.restore(ctx.sessionManager.getBranch());
    nav = new Navigation(ternOpener(pi, TERN_EXE, lifetime.signal), msg => ctx.ui.notify(msg, 'warning'));
  });
  pi.on('session_tree', (_, ctx) => {
    if (!nav) return;
    nav.cancelPreview();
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
