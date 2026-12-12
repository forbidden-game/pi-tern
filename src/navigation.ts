import { stat } from 'node:fs/promises';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { location, type FileRef } from './file.ts';

export type Intent = 'preview' | 'open' | 'split';
export type Navigate = (ref: FileRef, intent: Intent) => void;

export function ternOpener(pi: Pick<ExtensionAPI, 'exec'>, executable: string, signal: AbortSignal) {
  return async (file: FileRef, intent: Intent) => {
    const info = await stat(file.path).catch(() => undefined);
    if (!info?.isFile()) throw new Error(`文件不可用：${file.path}`);
    // Tern treats this suffix as a position, even when it belongs to the filename.
    if (/:\d+$/.test(file.path)) throw new Error('Tern 无法区分以 :数字 结尾的文件名和行号');
    signal.throwIfAborted();
    const flags = intent === 'preview' ? ['--preview'] : intent === 'split' ? ['--split', 'right'] : [];
    const result = await pi.exec(executable, ['open', ...flags, file.path + location(file)], {
      signal, timeout: 5000, maxBuffer: 65536,
    });
    if (result.killed || result.code !== 0) throw new Error(result.stderr.trim() || 'Tern 打开文件失败');
  };
}

// Tern owns the preview slot. Serialize launches so an older CLI cannot arrive
// after a newer one. Only transient previews can be superseded, never an open.
export class Navigation {
  private queue: Array<{ ref: FileRef; intent: Intent }> = [];
  private history = new Map<string, FileRef>();
  private busy = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private readonly launch: (ref: FileRef, intent: Intent) => Promise<void>;
  private readonly report: (message: string) => void;

  constructor(launch: Navigation['launch'], report: Navigation['report']) {
    this.launch = launch;
    this.report = report;
  }

  cancelPreview() {
    clearTimeout(this.timer);
    if (this.queue.at(-1)?.intent === 'preview') this.queue.pop();
  }

  recent() { return [...this.history.values()].reverse(); }

  resetBranch() {
    this.cancelPreview();
    this.queue.length = 0;
    this.history = new Map();
  }

  follow(ref?: FileRef) {
    this.cancelPreview();
    if (ref) this.timer = setTimeout(() => this.go(ref, 'preview'), 85);
  }

  go(ref: FileRef, intent: Intent) {
    if (this.stopped) return;
    this.cancelPreview();
    this.queue.push({ ref, intent });
    if (!this.busy) void this.drain();
  }

  private async drain() {
    this.busy = true;
    while (this.queue.length) {
      const { ref, intent } = this.queue.shift()!;
      const history = this.history;
      try {
        await this.launch(ref, intent);
        // A branch switch may have replaced the active history while Tern opened.
        if (this.stopped || history !== this.history) continue;
        const key = ref.path + '\0' + location(ref, true);
        history.delete(key);
        history.set(key, ref);
        if (history.size > 64) history.delete(history.keys().next().value!);
      } catch (err) {
        if (!this.stopped && history === this.history && (!this.queue.length || intent !== 'preview')) this.report((err as Error).message);
      }
    }
    this.busy = false;
  }

  dispose() {
    this.stopped = true;
    this.resetBranch();
  }
}
