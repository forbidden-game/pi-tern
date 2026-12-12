import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { getCapabilities, getOsc8LinkAtColumn, type Component, type TuiMouseEvent } from '@earendil-works/pi-tui';
import { fileLink, type FileRef } from './file.ts';
import { toolFile, type SessionFiles } from './files.ts';
import { mapReferences } from './markdown.ts';
import type { Navigate } from './navigation.ts';

interface Links {
  files: SessionFiles;
  href: (ref: FileRef) => string;
  go: Navigate;
}

// Decorate Pi's existing link, not its text. Other renderers (e.g. tool timers)
// retain their state, layout, diff previews, mouse handlers and cached lines.
export class ToolLink implements Component {
  readonly child: Component;
  private readonly ref: FileRef;
  private readonly callId: string;
  private readonly links: Links;
  private lines: readonly string[] = [];
  private target = '';
  private file: FileRef;

  constructor(child: Component, ref: FileRef, callId: string, links: Links) {
    this.child = child;
    this.ref = this.file = ref;
    this.callId = callId;
    this.links = links;
  }

  render(width: number) {
    const lines = this.child.render(width);
    const line = this.links.files.editLine(this.callId);
    this.file = line ? { ...this.ref, line } : this.ref;
    this.target = this.links.href(this.file);
    const original = `\x1b]8;;${fileLink({ path: this.ref.path })}\x1b\\`;
    const replacement = `\x1b]8;;${this.target}\x1b\\`;
    const output = lines.map(text => text.replaceAll(original, () => replacement));
    this.lines = output;
    return output;
  }

  handleMouse(event: TuiMouseEvent) {
    // Intercept modified presses only. Pi owns ordinary clicks, drags & copy.
    if (event.ctrl && event.button === 'left' && (event.type === 'press' || event.type === 'click') &&
        this.target && getOsc8LinkAtColumn(this.lines[event.y] ?? '', event.x) === this.target) {
      if (event.type === 'click') this.links.go(this.file, 'open');
      return { handled: true };
    }
    return this.child.handleMouse?.(event);
  }

  invalidate() { this.child.invalidate(); }
}

export function registerLinks(pi: ExtensionAPI, current: () => Links | undefined) {
  pi.registerMarkdownTransformer((text, { isStreaming }) => {
    if (isStreaming || !getCapabilities().hyperlinks) return text;
    const links = current();
    return links ? mapReferences(text, links.files.cwd, links.href) : text;
  }, { messageTypes: ['assistant'] });

  pi.registerToolRenderer((name, next) => {
    const base = next();
    const render = base?.renderCall;
    if (!render || !['read', 'write', 'edit'].includes(name)) return base;
    return { ...base, renderCall(args, theme, context) {
      const last = context.lastComponent;
      const child = render(args, theme, { ...context, lastComponent: last instanceof ToolLink ? last.child : last });
      const links = current();
      const ref = links && toolFile(name, args, context.cwd);
      return links && ref ? new ToolLink(child, ref, context.toolCallId, links) : child;
    } };
  });
}
