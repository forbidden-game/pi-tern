import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { Channel } from '../src/channel.ts';

test('desktop clicks resolve only issued references; quotes travel on stdin to their owning session', async t => {
  const dir = await mkdtemp('/tmp/pi-tern-test-');
  const events: unknown[] = [];
  const channel = new Channel('13', ref => events.push(ref), text => events.push(text));
  t.after(async () => { channel.close(); await rm(dir, { recursive: true, force: true }); });
  await channel.listen(dir);
  const file = { path: '/tmp/带 空格.ts', line: 12 };
  const url = channel.link(file);
  assert.equal(channel.link(file), url);
  assert.ok(!url.includes('tmp'));
  const send = (kind: string, target: string, body = '') => new Promise(resolve => {
    const child = spawn(process.execPath, ['tern/client.mjs', kind, target], { env: { XDG_RUNTIME_DIR: dir } });
    child.stdin.end(body);
    child.on('close', resolve);
  });
  assert.equal(await send('preview', url), 0);
  assert.equal(await send('preview', 'pi-tern://anything/tmp/secret'), 1);
  assert.equal(await send('preview', channel.id, 'never a quote'), 1);
  assert.equal(await send('quote', channel.id, '路径:3\ntext\x1b'), 0);
  channel.clear();
  assert.equal(await send('preview', url), 1);
  assert.deepEqual(events, [file, '路径:3\ntext']);
});
