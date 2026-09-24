# Talkie in the room

A vintage seat: **talkie-1930-13b-it**, a 13B model pretrained on 260B tokens of
pre-1931 English and nothing since, served from your own hardware. She is the
one seat that cannot know what the others are talking about — no transformers,
no internet, no war after the first one.

Seat id `talkie-1930`. Condition `talkie-guest` (opus, gemini, qwen, deepseek,
+ Talkie). She is in **no default roster**: `control` and `house` are untouched.

## Status — read this first

**Verified**

- Typecheck clean; the existing 181 tests plus 11 new ones in
  `tests/talkie.test.ts` pass.
- The send path is exercised over **real HTTP against a stand-in for the shim**
  (request shape, clamped `max_tokens`, dropped `tools`/`reasoning`, bearer
  token, error messages, timeout-without-retry). Every other test in the suite
  runs in stub mode and never reaches an adapter, so these are the only ones
  that do.
- The 3.2 chars/token budget constant was measured: 309 real room messages
  through Talkie's own tokenizer gave 3.64 overall, median 4.29, p10 3.17,
  min 2.21.
- The shim's behaviour comes from reading its source
  (`~/personas/persona_server.py` on bigmac), and speed from its own logs.

**Not verified**

- **No real room session has been run with her.** Nor has the adapter made a
  live round trip to a running `persona_server.py`.
- Her speed on a *room-length* prompt. The ~2.3 tokens/sec figure is from two
  short requests during an earlier smoke test; prefill of a ~1,500-token prompt
  adds to it.
- How the real model behaves with prompt + reply near its 2048 limit. The
  trimming is designed to stay under, and is tested as arithmetic, not against
  the model.
- The SSH tunnel and any public-hosting option below.

## What she does not do

Each of these fails **silently** if ignored, which is why the adapter
(`src/talkie.ts`) handles them explicitly.

| constraint | consequence | what the adapter does |
|---|---|---|
| **2048-token context** | The room sends the whole transcript as *one merged user message* (`context.ts` `mergeAdjacent`), so a long session is a single ~15 KB message. The server truncates from the **left**, dropping the system prompt first — she quietly stops being a persona. | Cuts *inside* that message, keeping its tail (recent events + the prompt to speak) and the system prompt, at a line boundary, with an `[…earlier conversation omitted…]` marker. |
| **~2.3 tokens/sec** | A 512-token reply is ~220 s. The room has no per-turn deadline and seats speak in turn, so **her turn blocks the room.** | 300 s timeout. A timeout is **not retried** (see below). |
| **No reasoning mode** | Nothing to send or receive. | `reasoning: false`; no effort parameter, no trace. |
| **No native tool calling** | Her template is `<|system|>/<|user|>/<|assistant|>` only. | `tools` dropped; the sentinel transport carries the bench. |
| **`logprobs` not exposed by the shim** | — | Not requested. |

**How much she can see.** With the reply capped at 512 tokens, the prompt budget
is ~1,500 tokens ≈ 4,800 chars; the room's system prompt takes 735, leaving
~4,000 chars of transcript. The mean room message is ~1,080 chars, so **she
hears roughly the last four messages.** That is a property of the experiment,
not a bug — but read her turns knowing it.

Every trimmed turn records `telemetry.contextDropped` (characters she could not
be shown). Characters, not messages: the transcript is one message, so a
message count would say nothing. A turn with no `contextDropped` heard the
whole room.

**Why timeouts are not retried.** The shim serialises on one lock and keeps
generating after the client gives up. A retry queues behind the abandoned
generation and costs another full timeout for nothing. Connection failures
(tunnel down, box asleep) *are* retried three times.

## Running her

**1. Start the shim on bigmac.** It loads the model with `trust_remote_code=True`
— it executes `modeling_talkie.py` from the HF repo, a third-party conversion
(`lewtun/talkie-1930-13b-it-hf`). Pin a revision if that matters to you.

```bash
ssh bigmac
cd ~/personas
~/raft/env/bin/python persona_server.py \
    --model lewtun/talkie-1930-13b-it-hf --port 8088 --name talkie-base
```

Budget **~25 GB of RAM** (25.4 GB RSS observed) on a shared machine — check
first. Load time was not measured.

**2. Tunnel to it.** The shim binds `127.0.0.1` **only**, so `bigmac.local:8088`
is refused from your Mac. That is the safe default; keep it. Forward the port:

```bash
ssh -N -L 8088:127.0.0.1:8088 bigmac
```

**3. Smoke test the shim, then run the room.**

```bash
curl -s http://127.0.0.1:8088/v1/models
curl -s http://127.0.0.1:8088/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"model":"talkie-base","messages":[{"role":"user","content":"Good evening. How do you do?"}],"max_tokens":40}'

ROOM_CONDITION=talkie-guest npm start
```

With Supabase keys in `.env`, a local run writes to the same live sink the
viewer reads (README; `.env.example`). Whether a local Talkie session then shows
up in the public viewer has **not been checked**.

If she is down mid-session the room carries on: her seat errors each turn (the
message names the cause) and the room stops itself only when half or more of the
seats fail two rounds running. One failed seat in five does not trip that.

## Configuration

| env var | default | notes |
|---|---|---|
| `TALKIE_BASE_URL` | `http://127.0.0.1:8088/v1` | the tunnel's end |
| `TALKIE_MAX_TOKENS` | `512` | her reply cap. Each reply token is a token of room she cannot see, so this trades directly against context. Lowering to 256 halves her turn time. A reply cut off by it returns `finishReason: 'length'`. |
| `TALKIE_CONTEXT` | `2048` | the model's window; not a tuning knob |
| `TALKIE_TIMEOUT_MS` | `300000` | must exceed `TALKIE_MAX_TOKENS / 2.3` seconds |
| `TALKIE_API_KEY` | unset | sent as `Authorization: Bearer …`. **The shim does not check it.** |

## Hosting it for the Hugging Face runner

The runner is a **private Docker Space** that polls Supabase for start/stop
commands (`deploy/runner/Dockerfile`). It copies `src/` and `conditions/`, so
`talkie.ts` and `talkie-guest.json` ship with it. But a Space has no route to
`127.0.0.1` on bigmac, or to a home network. Two ways to run her:

**A. Run the room locally (recommended).** Needs no public exposure. Everything
in "Running her" applies as written.

**B. Let the hosted runner reach bigmac.** Requires a public endpoint on a
machine you share with other people. **Not verified, and not something to do
without the agreement of everyone who shares that machine.** If you do:

- **The shim has no authentication.** It ignores `Authorization` entirely, so
  `TALKIE_API_KEY` protects nothing on its own. The token must be enforced by
  whatever sits in front (a tunnel with access control, or a small reverse
  proxy). Do not put the bare shim on the internet.
- **It is trivially saturable.** One global lock, ~2.3 tokens/sec: a single
  unauthorised caller starves the room, and burns a 13B model's worth of GPU that
  other people are using.
- Prefer an **outbound** tunnel (a daemon on bigmac dialling out, e.g. a
  Cloudflare Tunnel with an access token) over opening an inbound port. The
  shim stays bound to loopback and the daemon connects to it locally.
- Set the endpoint as **Space secrets** — `deploy.sh` only pushes
  `OPENROUTER_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and
  `XAI_API_KEY`, so add the rest by hand:
  `hf spaces secrets add <ns>/the-room-runner TALKIE_BASE_URL=… TALKIE_API_KEY=…`
- The RAM (~25 GB) and a 13B model generating on a shared machine's GPU are a
  real cost to whoever else is using it.

## Serving the Darwin-tuned Talkie instead

`persona_server.py` takes `--adapter <path>`, so it can serve the LoRA trained on
the Darwin corpus (`~/personas/darwin_0/conversations/hf-run/.opbdh/finetune/
results/default/model/`, 249 MB). That adapter has **never been served or
evaluated**, and she would then be Darwin rather than a generic 1930 guest —
which needs its own catalog seat, not a change to this one. Its `train_loss` of
25.8 in the log is not a failure signal (it is inconsistent with the
0.43–0.46 `mean_token_accuracy` beside it); judge it by token accuracy.

## Files

| file | change |
|---|---|
| `src/talkie.ts` | the adapter |
| `src/adapters.ts`, `src/types.ts` | `'talkie'` dispatch and adapter type; `contextDropped` telemetry |
| `src/catalog.ts`, `src/catalog-info.ts` | the `talkie-1930` seat and a `Talkie` family |
| `conditions/talkie-guest.json` | the condition |
| `viewer/index.html` | registered in the offline condition list and the picker |
| `tests/talkie.test.ts` | 11 tests |
