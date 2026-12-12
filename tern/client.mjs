// One-shot local client. The desktop entry accepts only preview URLs. Only
// the Tern window command invokes the separate stdin-only quote mode.
import { createConnection } from 'node:net';
import { join } from 'node:path';

const [mode, target] = process.argv.slice(2);
const runtime = process.env.XDG_RUNTIME_DIR;
const match = /^pi-tern:\/\/(\d+-\d+-[a-f0-9]{32})\/([a-f0-9]{32})$/.exec(target);
const fromDesktop = mode === 'preview' && match;
const fromTern = mode === 'quote' && /^\d+-\d+-[a-f0-9]{32}$/.test(target);
if (!runtime || !(fromDesktop || fromTern)) process.exit(1);

const session = fromDesktop ? match[1] : target;
const payload = fromDesktop ? { kind: 'preview', id: match[2] } : { kind: 'quote', text: await readQuote() };
const socket = createConnection(join(runtime, 'pi-tern', session + '.sock'));
process.exitCode = 1;
socket.setTimeout(1800, () => socket.destroy());
socket.on('error', () => socket.destroy());
socket.on('connect', () => socket.write(JSON.stringify(payload) + '\n'));
let response = '';
socket.on('data', chunk => { response += chunk; });
socket.on('end', () => { if (response === 'ok') process.exitCode = 0; });

async function readQuote() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 32768) process.exit(1);
  }
  return text;
}
