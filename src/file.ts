import { homedir } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface FileRef {
  path: string;
  line?: number;
  column?: number;
  endLine?: number;
}

export function position(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 0x7fffffff ? value : undefined;
}

// Tool arguments are literal paths, not user-facing path:line strings.
export function localPath(input: unknown, cwd: string): string | undefined {
  if (typeof input !== 'string' || !input || /[\x00-\x1f\x7f-\x9f]/.test(input)) return;
  const path = input.replace(/^@/, '');
  if (!path || /^[a-z][\w+.-]*:\/\//i.test(path) || path.startsWith('//')) return;
  return path.startsWith('~/') ? resolve(homedir(), path.slice(2)) : resolve(cwd, path);
}

export function parseRef(input: string, cwd: string): FileRef | undefined {
  const text = input.trim().replace(/^(["'`])(.+)\1$/, '$2');
  const suffix = /(?::(\d+)(?::(\d+)|-(\d+))?|#L(\d+)(?:C(\d+)|-L?(\d+))?)$/i.exec(text);
  let name = suffix ? text.slice(0, suffix.index) : text;
  if (/^file:\/\//i.test(name)) {
    try {
      const url = new URL(name);
      if (url.host || url.search || url.hash) return;
      name = fileURLToPath(url);
    } catch { return; }
  }
  const path = localPath(name, cwd);
  if (!path) return;
  if (!suffix) return { path };
  const line = position(Number(suffix[1] ?? suffix[4]));
  const col = suffix[2] ?? suffix[5];
  const end = suffix[3] ?? suffix[6];
  if (!line || (col && !position(Number(col))) || (end && (!position(Number(end)) || Number(end) < line))) return;
  return { path, line, ...(col && { column: Number(col) }), ...(end && { endLine: Number(end) }) };
}

export function location(ref: FileRef, range = false): string {
  if (!ref.line) return '';
  if (range && ref.endLine && ref.endLine > ref.line) return `:${ref.line}-${ref.endLine}`;
  return `:${ref.line}${ref.column ? `:${ref.column}` : ''}`;
}

export function displayPath(path: string, cwd: string): string {
  const local = relative(cwd, path);
  if (local && !local.startsWith('../') && !isAbsolute(local)) return local;
  return path.startsWith(homedir() + '/') ? '~' + path.slice(homedir().length) : path;
}

export function fileLink(ref: FileRef): string {
  const url = pathToFileURL(ref.path);
  if (ref.line) url.hash = `L${ref.line}${ref.column ? `C${ref.column}` : ''}`;
  return url.href;
}
