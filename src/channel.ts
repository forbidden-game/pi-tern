import { randomBytes } from 'node:crypto';
import { lstat, mkdir } from 'node:fs/promises';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { type FileRef, location } from './file.ts';

const token = () => randomBytes(16).toString('hex');

// Pi fullscreen delegates OSC 8 clicks to the desktop. Only opaque, session-
// local capabilities cross that boundary, never a path, shell or editor text.
export class Channel {
  readonly id: string;
  private readonly server = createServer(socket => this.receive(socket));
  private readonly keys = new Map<string, string>();
  private readonly refs = new Map<string, FileRef>();
  private readonly preview: (ref: FileRef) => void;
  private readonly quote: (text: string) => void;
  private closed = false;

  constructor(pane: string, preview: Channel['preview'], quote: Channel['quote']) {
    if (!/^\d+$/.test(pane)) throw new Error('无效的 Tern 面板');
    this.id = `${pane}-${process.pid}-${token()}`;
    this.preview = preview;
    this.quote = quote;
  }

  async listen(runtime: string) {
    const dir = join(runtime, 'pi-tern');
    await mkdir(dir, { mode: 0o700, recursive: true });
    const info = await lstat(dir);
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077)) throw new Error('会话目录权限不安全');
    const path = join(dir, this.id + '.sock');
    if (Buffer.byteLength(path) > 107) throw new Error('会话目录路径过长');
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(path, () => { this.server.unref(); resolve(); });
    });
  }

  link(ref: FileRef) {
    const key = ref.path + '\0' + location(ref);
    let id = this.keys.get(key);
    if (!id) {
      id = token();
      this.keys.set(key, id);
      this.refs.set(id, ref);
    }
    return `pi-tern://${this.id}/${id}`;
  }

  private receive(socket: Socket) {
    socket.setTimeout(2000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', chunk => {
      data += chunk;
      if (data.length > 65536) { socket.destroy(); return; }
      if (!data.includes('\n')) return;
      socket.removeAllListeners('data');
      if (this.closed) { socket.destroy(); return; }
      try {
        const request = JSON.parse(data);
        if (request.kind === 'preview') {
          const file = this.refs.get(request.id);
          if (!file) throw new Error('stale');
          this.preview(file);
        } else if (request.kind === 'quote' && typeof request.text === 'string' && request.text) {
          this.quote(request.text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ''));
        } else throw new Error('unknown');
        socket.end('ok');
      } catch { socket.end('rejected'); }
    });
  }

  clear() { this.keys.clear(); this.refs.clear(); }
  close() {
    this.closed = true;
    this.clear();
    this.server.close();
  }
}
