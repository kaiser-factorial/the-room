// The Talkie seat: a 13B vintage model with a 2048-token window, served from
// your own hardware. Every other test in this suite runs the room in stub mode
// and never reaches an adapter's send path, so these are the only tests that
// exercise real request construction — against a stand-in for persona_server.py
// on a local port, no model involved.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fitToContext, talkieAdapter } from '../src/talkie.js';
import { buildTurnMessages } from '../src/context.js';
import { resolveCondition } from '../src/conditions.js';
import { CATALOG } from '../src/catalog.js';
import type { ChatMessage } from '../src/openrouter.js';

const sys = (n: number): ChatMessage => ({ role: 'system', content: 's'.repeat(n) });
const usr = (n: number, ch = 'u'): ChatMessage => ({ role: 'user', content: ch.repeat(n) });

test('talkie: a prompt that already fits is left exactly alone', () => {
  const messages = [sys(700), usr(1500)];
  const { messages: out, droppedChars } = fitToContext(messages, 512);
  assert.deepEqual(out, messages);
  assert.equal(droppedChars, 0);
});

test('talkie: the real room shape — ONE merged user message — is cut inside, keeping its tail', () => {
  // This is the shape that broke the first version: the room presents the whole
  // transcript as a single user message, so dropping at message boundaries has
  // nothing to drop and a 14 KB prompt sailed through untouched.
  const transcript = Array.from({ length: 60 }, (_, i) => `[round ${i}] Opus: ${'word '.repeat(40)}`).join('\n')
    + '\nYour turn to speak.';
  const { messages, droppedChars } = fitToContext([sys(735), { role: 'user', content: transcript }], 512);

  assert.equal(messages[0].role, 'system');
  assert.equal(messages[0].content.length, 735, 'the system prompt is never trimmed');
  const user = messages[1].content;
  assert.ok(user.length < transcript.length / 2, 'the transcript was actually cut');
  assert.ok(user.endsWith('Your turn to speak.'), 'the tail — recent events and the prompt to speak — survives');
  assert.ok(user.startsWith('[…earlier conversation omitted…]'), 'she is told the start is missing');
  assert.equal(user.split('\n')[1].startsWith('[round'), true, 'the cut lands on a line, not mid-sentence');
  assert.equal(droppedChars > 0, true);
  // Worst case at 3.2 chars/token must still leave room for the reply.
  const chars = messages.reduce((n, m) => n + m.content.length, 0);
  assert.ok(chars / 3.2 + 512 <= 2048, `prompt ${Math.ceil(chars / 3.2)} tok + 512 reply must fit in 2048`);
});

test('talkie: many small messages drop oldest first and keep the newest whole', () => {
  const msgs = [sys(300), ...Array.from({ length: 20 }, (_, i) => usr(400, String(i % 10)))];
  const { messages, droppedChars } = fitToContext(msgs, 512);
  const kept = messages.filter((m) => m.role !== 'system');
  assert.ok(kept.length < 20 && kept.length > 0);
  assert.deepEqual(kept.at(-1), msgs.at(-1), 'the newest message is kept intact');
  assert.ok(droppedChars > 0);
});

test('talkie: a system prompt too big to leave room for the room is an error, not a silent mangling', () => {
  assert.throws(() => fitToContext([sys(5000), usr(100)], 512), /leaves .* chars of a 2048-token window/);
  // A reply budget so large nothing is left is the same misconfiguration.
  assert.throws(() => fitToContext([sys(735), usr(100)], 2000), /Lower TALKIE_MAX_TOKENS/);
});

test('talkie: the real first-turn prompt for the talkie-guest room fits with room to spare', () => {
  const config = resolveCondition('talkie-guest');
  const agent = config.agents.find((a) => a.id === 'talkie-1930')!;
  const msgs = buildTurnMessages({ agent, config, events: [], summary: '', minutesRemaining: 30, ownJournal: '' });
  const { droppedChars } = fitToContext(msgs, 512);
  assert.equal(droppedChars, 0, 'an opening turn needs no trimming');
});

test('talkie: the seat is catalogued as a no-reasoning, talkie-adapter seat outside every roster', () => {
  const seat = CATALOG.find((a) => a.id === 'talkie-1930')!;
  assert.equal(seat.adapter, 'talkie');
  assert.equal(seat.reasoning, false);
  const control = resolveCondition('control');
  assert.ok(!control.agents.some((a) => a.id === 'talkie-1930'), 'she is not in the frozen baseline');
  const house = resolveCondition('house');
  assert.ok(!house.agents.some((a) => a.id === 'talkie-1930'), 'nor in the live room default');
});

// ── the send path, against a stand-in for the shim ────────────────────────
function shim(handler: (body: any, headers: Record<string, any>) => { status?: number; json: unknown }): Promise<{ server: Server; url: string; seen: any[] }> {
  const seen: any[] = [];
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        seen.push({ path: req.url, body, headers: req.headers });
        const out = handler(body, req.headers);
        res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out.json));
      });
    }).listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen });
    });
  });
}

test('talkie: send() builds the request Talkie can actually take, and reads what the shim returns', async () => {
  delete process.env.ROOM_STUB;
  const { server, url, seen } = await shim(() => ({
    json: { choices: [{ message: { content: '  Good evening.  ' }, finish_reason: 'stop' }], usage: { completion_tokens: 4 } },
  }));
  process.env.TALKIE_BASE_URL = url;
  delete process.env.TALKIE_API_KEY;
  try {
    const long = 'The engine hummed. '.repeat(900); // ~17 KB, far over her window
    const r = await talkieAdapter.send(
      'lewtun/talkie-1930-13b-it-hf',
      [sys(735), { role: 'user', content: long }],
      { maxTokens: 1200, sampling: { temperature: 0.8, topP: 0.9 } as any, reasoningEffort: 'high', logprobs: true,
        tools: [{ type: 'function', function: { name: 'x' } }] as any },
    );
    const req = seen[0];
    assert.equal(req.path, '/v1/chat/completions');
    assert.equal(req.body.model, 'lewtun/talkie-1930-13b-it-hf');
    assert.equal(req.body.max_tokens, 512, "the room's 1200 is clamped: every reply token is a token of room she cannot see");
    assert.equal(req.body.temperature, 0.8);
    assert.equal(req.body.top_p, 0.9);
    for (const k of ['tools', 'reasoning_effort', 'reasoning', 'logprobs']) assert.ok(!(k in req.body), `${k} must not be sent to a 1930 model`);
    assert.equal(req.body.messages[0].role, 'system');
    assert.equal(req.body.messages[0].content.length, 735, 'system prompt survives the trim');
    assert.ok(req.body.messages[1].content.length < long.length / 2, 'the transcript was trimmed before it left');
    assert.ok(!('authorization' in req.headers), 'no key configured, none sent');

    assert.equal(r.text, 'Good evening.');
    assert.equal(r.meta.provider, 'talkie-local');
    assert.equal(r.meta.finishReason, 'stop');
    assert.ok((r.meta.contextDropped ?? 0) > 0, 'the trim is recorded, so a session says how much she could see');
    assert.equal(r.thinking, undefined, 'she has no reasoning trace');
    assert.equal(r.toolCalls, undefined);
  } finally { server.close(); delete process.env.TALKIE_BASE_URL; }
});

test('talkie: a configured key is sent as a bearer token, and an untrimmed prompt records no drop', async () => {
  delete process.env.ROOM_STUB;
  const { server, url, seen } = await shim(() => ({ json: { choices: [{ message: { content: 'Quite.' }, finish_reason: 'stop' }] } }));
  process.env.TALKIE_BASE_URL = url;
  process.env.TALKIE_API_KEY = 'sekrit';
  try {
    const r = await talkieAdapter.send('m', [sys(300), usr(200)], { maxTokens: 300 });
    assert.equal(seen[0].headers.authorization, 'Bearer sekrit');
    assert.equal(seen[0].body.max_tokens, 300, 'a cap already below hers is left alone');
    assert.equal(r.meta.contextDropped, undefined, 'nothing cut, nothing recorded');
  } finally { server.close(); delete process.env.TALKIE_BASE_URL; delete process.env.TALKIE_API_KEY; }
});

test('talkie: an unreachable server fails with a message that says what to check', async () => {
  delete process.env.ROOM_STUB;
  process.env.TALKIE_BASE_URL = 'http://127.0.0.1:9/v1'; // discard port: nothing listens
  process.env.TALKIE_TIMEOUT_MS = '500';
  try {
    await assert.rejects(
      talkieAdapter.send('m', [sys(300), usr(200)], { maxTokens: 300 }),
      /Talkie unreachable at http:\/\/127\.0\.0\.1:9\/v1.*persona_server\.py.*tunnel/s,
    );
  } finally { delete process.env.TALKIE_BASE_URL; delete process.env.TALKIE_TIMEOUT_MS; }
});

test('talkie: a 4xx from the server is surfaced, not retried into a hang', async () => {
  delete process.env.ROOM_STUB;
  const { server, url, seen } = await shim(() => ({ status: 400, json: { error: { message: 'messages is required' } } }));
  process.env.TALKIE_BASE_URL = url;
  try {
    await assert.rejects(talkieAdapter.send('m', [sys(300), usr(200)], { maxTokens: 300 }), /Talkie 400: .*messages is required/);
    assert.equal(seen.length, 1, 'a client error is not retried');
  } finally { server.close(); delete process.env.TALKIE_BASE_URL; }
});

test('talkie: a server that never answers times out ONCE, with the numbers, and is not retried', async () => {
  delete process.env.ROOM_STUB;
  let requests = 0;
  const server = createServer(() => { requests++; /* accept, never respond */ });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.TALKIE_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.TALKIE_TIMEOUT_MS = '400';
  try {
    await assert.rejects(
      talkieAdapter.send('m', [sys(300), usr(200)], { maxTokens: 300 }),
      /did not answer within 0s.*2\.3 tokens\/sec.*TALKIE_TIMEOUT_MS/s,
    );
    assert.equal(requests, 1, 'a retry would queue behind the abandoned generation on the shim');
  } finally {
    server.closeAllConnections(); server.close();
    delete process.env.TALKIE_BASE_URL; delete process.env.TALKIE_TIMEOUT_MS;
  }
});
