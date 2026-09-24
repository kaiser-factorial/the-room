// Talkie adapter — a vintage seat served from your own hardware.
//
// talkie-1930-13b-it is a 13B model pretrained on 260B tokens of pre-1931
// English. It is not an assistant with a period accent: it has never read
// anything written after 1930, so it is the one seat in the room that cannot
// know what the others are talking about. That is the point of putting her in.
//
// She is served over an OpenAI-compatible shim (persona_server.py), so the
// wire format is ordinary. The work here is in three things she does not do,
// each of which fails silently if ignored. See TALKIE.md for the full story.
//
//   1. 2048-token context. The room presents the WHOLE transcript as a single
//      merged user message (context.ts mergeAdjacent), so a long session is
//      one 15 KB message, not many small ones. Nothing errors when that is too
//      long: the server truncates from the LEFT, the system prompt falls off,
//      and the seat quietly stops being a persona. So we trim here, inside the
//      transcript, keeping its tail (the recent events and the prompt to
//      speak) and the system prompt.
//   2. No reasoning mode. Nothing to send, nothing to receive: reasoning false.
//   3. No native tool calling. Her chat template is <|system|>/<|user|>/
//      <|assistant|> and nothing else, so tools are dropped and the sentinel
//      transport has to carry the bench.

import { stubSend, toWireMessages, type Adapter, type ChatMessage } from './openrouter.js';

/** Talkie's hard context window. The model's limit, not a tuning knob. */
const DEFAULT_CONTEXT_TOKENS = 2048;

/**
 * Chars per token used to budget the window. Measured, not guessed: 309 real
 * room messages through Talkie's own tokenizer gave 3.64 overall, median 4.29,
 * p10 3.17, min 2.21. 3.2 sits at about the 10th percentile — pessimistic on
 * purpose, since over-estimating costs a slightly shorter prompt and
 * under-estimating costs the silent left-truncation this file exists to stop.
 */
const CHARS_PER_TOKEN = 3.2;

/** Headroom for the chat template's special tokens (<|system|>, <|end|>, ...). */
const TEMPLATE_SLACK_TOKENS = 32;

/** Marker left where the transcript was cut, so she is not misled into
 *  reading the middle of a conversation as its start. */
const OMITTED = '[…earlier conversation omitted…]\n';

/** Never shrink the transcript below this many chars; below it the seat has
 *  nothing to respond to and the configuration is wrong, not merely tight. */
const MIN_TRANSCRIPT_CHARS = 400;

export interface Fitted {
  messages: ChatMessage[];
  /** Characters of prompt she could not be shown. 0 = she heard everything. */
  droppedChars: number;
}

/**
 * Fit a conversation into what she can hold, given how many tokens are
 * reserved for her reply.
 *
 * System messages are kept whole: without one the seat is not a persona, and a
 * system prompt too big to leave room for a transcript is a configuration
 * error, so it throws rather than trimming her into nonsense.
 *
 * Everything else is walked newest-first. A message that fits is kept; the
 * first one that does not is cut from its START (its end is kept, at a line
 * boundary where one is near) and the walk stops. That one rule handles both
 * shapes the room produces — many small messages, and one giant merged one.
 */
export function fitToContext(messages: ChatMessage[], replyTokens: number, contextTokens = DEFAULT_CONTEXT_TOKENS): Fitted {
  const budgetChars = Math.floor((contextTokens - replyTokens - TEMPLATE_SLACK_TOKENS) * CHARS_PER_TOKEN);
  const system = messages.filter((m) => m.role === 'system');
  const rest = messages.filter((m) => m.role !== 'system');
  const systemChars = system.reduce((n, m) => n + m.content.length, 0);
  const room = budgetChars - systemChars;
  if (room < MIN_TRANSCRIPT_CHARS) {
    throw new Error(
      `Talkie: the system prompt (${systemChars} chars) leaves ${Math.max(0, room)} chars of a ${contextTokens}-token ` +
      `window for the room once ${replyTokens} tokens are reserved for her reply. Lower TALKIE_MAX_TOKENS or shorten the prompt.`,
    );
  }

  let used = 0;
  let droppedChars = 0;
  const kept: ChatMessage[] = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const m = rest[i];
    if (used + m.content.length <= room) {
      kept.unshift(m);
      used += m.content.length;
      continue;
    }
    // Does not fit whole: keep its tail if there is meaningful room, and stop.
    const remaining = room - used - OMITTED.length;
    if (remaining >= MIN_TRANSCRIPT_CHARS / 2) {
      let cut = m.content.length - remaining;
      const nl = m.content.indexOf('\n', cut);
      if (nl !== -1 && nl - cut < 300) cut = nl + 1; // start on a line, not mid-sentence
      kept.unshift({ ...m, content: OMITTED + m.content.slice(cut) });
      droppedChars += cut;
    } else {
      droppedChars += m.content.length;
    }
    for (let j = i - 1; j >= 0; j--) droppedChars += rest[j].content.length;
    break;
  }
  return { messages: [...system, ...kept], droppedChars };
}

/** Read at call time, so the environment can change between calls and tests
 *  can point the adapter at a stand-in server without reloading the module. */
function settings() {
  const base = (process.env.TALKIE_BASE_URL ?? 'http://127.0.0.1:8088/v1').replace(/\/$/, '');
  return {
    url: `${base}/chat/completions`,
    key: process.env.TALKIE_API_KEY,
    contextTokens: Number(process.env.TALKIE_CONTEXT ?? DEFAULT_CONTEXT_TOKENS),
    // Every token of reply is a token of room she cannot see, so her cap is
    // deliberately below the room's general 1200. A reply cut off by it comes
    // back with finishReason 'length', which the room already records.
    maxTokens: Number(process.env.TALKIE_MAX_TOKENS ?? 512),
    // Measured on bigmac: ~2.3 tokens/sec (28 tok in 12.3s, 68 tok in 29.0s),
    // so a full 512-token reply takes ~220s before prefill. 300s covers it.
    timeoutMs: Number(process.env.TALKIE_TIMEOUT_MS ?? 300_000),
  };
}

export const talkieAdapter: Adapter = {
  async send(model, messages, opts) {
    if (process.env.ROOM_STUB === '1') return stubSend(model, opts);
    const cfg = settings();

    const replyTokens = Math.min(opts.maxTokens, cfg.maxTokens);
    const { messages: fitted, droppedChars } = fitToContext(messages, replyTokens, cfg.contextTokens);

    const body: Record<string, unknown> = {
      model,
      messages: toWireMessages(fitted),
      max_tokens: replyTokens,
    };
    if (opts.sampling) {
      body.temperature = opts.sampling.temperature;
      if (opts.sampling.topP !== undefined) body.top_p = opts.sampling.topP;
    }
    // Deliberately NOT forwarded: opts.tools (no native tool calling),
    // opts.reasoningEffort (no reasoning mode), opts.logprobs (the shim does
    // not expose them).

    for (let attempt = 1; attempt <= 3; attempt++) {
      let res: Response;
      try {
        res = await fetch(cfg.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}),
          },
          body: JSON.stringify(body),
          // 13B on a laptop's GPU is slow; the room's default timeout is not.
          signal: AbortSignal.timeout(cfg.timeoutMs),
        });
      } catch (err) {
        // A timeout is NOT a connection failure and must not be retried: the
        // shim serialises on one lock and keeps generating after the client
        // gives up, so a retry would queue behind the abandoned generation and
        // cost another full timeout for nothing.
        const name = (err as Error).name ?? '';
        if (name === 'TimeoutError' || name === 'AbortError') {
          throw new Error(
            `Talkie did not answer within ${Math.round(cfg.timeoutMs / 1000)}s at ${cfg.url}. ` +
            `Generation runs at ~2.3 tokens/sec on bigmac, so ${replyTokens} tokens needs ~${Math.round(replyTokens / 2.3)}s. ` +
            `Raise TALKIE_TIMEOUT_MS or lower TALKIE_MAX_TOKENS.`,
          );
        }
        // A local box can be asleep, off the network, or the SSH tunnel down.
        // That is a different failure from a 500 and worth saying plainly.
        if (attempt === 3) {
          throw new Error(
            `Talkie unreachable at ${cfg.url} (${(err as Error).message}). ` +
            `Is persona_server.py running, and is the tunnel to it up? See TALKIE.md.`,
          );
        }
        await new Promise((r) => setTimeout(r, 2000 * attempt));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
        continue;
      }
      if (!res.ok) throw new Error(`Talkie ${res.status}: ${(await res.text()).slice(0, 200)}`);

      const data = (await res.json()) as {
        choices?: { message?: { content?: string | null }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = data.choices?.[0];
      return {
        text: choice?.message?.content?.trim() ?? '',
        meta: {
          provider: 'talkie-local',
          finishReason: choice?.finish_reason,
          attempts: attempt,
          usage: { prompt: data.usage?.prompt_tokens, completion: data.usage?.completion_tokens },
          // Recorded so a session says how much of the room this seat could
          // actually see. Without it, a vintage voice that heard the last few
          // messages looks the same as one that heard everything.
          ...(droppedChars > 0 ? { contextDropped: droppedChars } : {}),
        },
      };
    }
    throw new Error(`Talkie: retries exhausted for ${model}`);
  },
};
