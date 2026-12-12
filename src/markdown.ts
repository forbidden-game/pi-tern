import { statSync } from 'node:fs';
import { parseRef, type FileRef } from './file.ts';

// Work on source Markdown, never the wrapped terminal grid. Protect links, code
// fences and URLs before matching conservative filename-shaped tokens in prose.
const inline = /!?\[[^\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)|<(?:[^<>\n]+)>|`+[^`\n]*`+|(?:https?|ftp):\/\/[^\s<>`]+|(?<![\w@./:-])(?:~?\/|(?:\.\.?\/)+)?(?:[\w@.+~-]+\/)*[\w@~-][\w@.~-]*\.[a-zA-Z][\w-]*(?::\d+(?:[-:]\d+)?|#L\d+(?:C\d+|-L?\d+)?)?(?![\w/])/g;

export function mapReferences(markdown: string, cwd: string, visit: (ref: FileRef) => string | undefined): string {
  let fence = '';
  let budget = 128;
  return markdown.split('\n').map(line => {
    const marker = /^\s*(?:>\s*)*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = '';
      return line;
    }
    if (marker) { fence = marker; return line; }
    if (!budget || /^(?: {4}|\t)/.test(line) || line.length > 16384) return line;
    return line.replace(inline, token => {
      if (!budget || token.length > 4096 || /^(?:!|<|https?:|ftp:)/.test(token)) return token;
      const link = /^\[(.*)\]\((.+)\)$/.exec(token);
      const target = link ? link[2].replace(/^<(.+)>$/, '$1') : token.replace(/^`+|`+$/g, '');
      if (!target || target.startsWith('#') || /^(?!file:)[a-z][\w+.-]*:[^0-9]/i.test(target)) return token;
      if (!link && !/[./]/.test(target) && !/^(?:Makefile|Dockerfile|LICENSE|README)(?::\d+)?$/.test(target)) return token;
      const ref = parseRef(target, cwd);
      if (!ref) return token;
      budget--;
      try {
        if (!statSync(ref.path, { throwIfNoEntry: false })?.isFile()) return token;
      } catch { return token; }
      const href = visit(ref);
      return href ? `[${link ? link[1] : token}](${href})` : token;
    });
  }).join('\n');
}
