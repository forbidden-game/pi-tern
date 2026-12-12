import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { localPath, position, type FileRef } from './file.ts';
import { mapReferences } from './markdown.ts';

export type Source = 'edit' | 'write' | 'mention' | 'read';
export type SessionFile = FileRef & { source: Source };
const rank = { edit: 0, write: 0, mention: 1, read: 2 };

export function toolFile(name: string, input: unknown, cwd: string, details?: unknown): SessionFile | undefined {
  if (name !== 'read' && name !== 'edit' && name !== 'write') return;
  const args = input as { path?: unknown; file_path?: unknown; offset?: unknown } | undefined;
  const path = localPath(args?.path ?? args?.file_path, cwd);
  if (!path) return;
  const line = name === 'read' ? position(args?.offset) : position((details as { firstChangedLine?: unknown })?.firstChangedLine);
  return { path, source: name, ...(line && { line }) };
}

export class SessionFiles {
  private files = new Map<string, SessionFile>();
  private edits = new Map<string, number>();
  readonly cwd: string;

  constructor(cwd: string) { this.cwd = cwd; }

  private record(file: SessionFile) {
    const previous = this.files.get(file.path);
    if (previous && rank[previous.source] < rank[file.source]) return;
    this.files.delete(file.path);
    this.files.set(file.path, file);
  }

  tool(id: string, name: string, args: unknown, details?: unknown) {
    const file = toolFile(name, args, this.cwd, details);
    if (!file) return;
    if (name === 'edit' && file.line) this.edits.set(id, file.line);
    this.record(file);
  }

  editLine(id: string) { return this.edits.get(id); }

  mentions(text: string) {
    mapReferences(text, this.cwd, ref => { this.record({ ...ref, source: 'mention' }); return undefined; });
  }

  list() {
    return [...this.files.values()].reverse().sort((a, b) => rank[a.source] - rank[b.source]);
  }

  restore(branch: readonly SessionEntry[]) {
    this.files.clear();
    this.edits.clear();
    const calls = new Map<string, unknown>();
    for (const entry of branch) {
      if (entry.type !== 'message') continue;
      const msg = entry.message;
      if (msg.role === 'assistant') {
        for (const block of msg.content) {
          if (block.type === 'toolCall') calls.set(block.id, block.arguments);
          if (block.type === 'text') this.mentions(block.text);
        }
      } else if (msg.role === 'toolResult') {
        // A script may fail after several successful, already-applied edits.
        for (const call of msg.nestedCalls?.calls ?? []) {
          if (call.status === 'ok') this.tool(call.id, call.name, call.arguments);
        }
        if (!msg.isError) this.tool(msg.toolCallId, msg.toolName, calls.get(msg.toolCallId), msg.details);
        calls.delete(msg.toolCallId);
      }
    }
  }
}
