// The seat catalog: every model a condition may seat, by id.
//
// config.ts holds the ROSTER — the six seats the control room runs, one per
// family. This file adds the rest of each family, so a condition can seat a
// room of siblings: every Claude tier, six generations of Opus, the Gemini
// flash line, and so on (EXPERIMENT_DESIGN §9.12, the same-family rooms —
// Corina 2026-09-03: "I want to see how a room goes when it's all models of
// the same type"). Conditions still reference seats by id; `resolveCondition`
// looks them up here, roster first.
//
// Rules the catalog keeps:
//  - Every slug was checked against OpenRouter's live model list on
//    2026-12-23 (488 models); README "Catalog refresh" records what left
//    and what arrived. `reasoning: false` marks the ones that expose
//    no reasoning mode at all (Qwen 2.5, DeepSeek V3) — the
//    adapters then send no reasoning parameter and no allowance, because
//    asking for thinking a model does not have can be a 400.
//  - The roster seat of each family sits in its family room under the same
//    id, so it carries a control baseline into every room it is in: the
//    Opus 5 of `family-opus` is the Opus 5 of `house`.
//  - Names stay vendor-free and first-name-basis, as in the roster. Within
//    a family the first word is shared ("Opus 4", "Opus 5"), which the
//    address metrics handle by matching the full name (analyze.ts
//    countMentions) — a bare "Opus" in an all-Opus room addresses nobody in
//    particular, and is counted for nobody.
//  - Colours are shades of the family's brand colour (Corina 2026-09-07:
//    "all Claudes different kinds of orangish"): the roster seat keeps the
//    brand itself, and its siblings take lighter and darker turns of the
//    same hue, so a mixed room still reads by family at a glance and a
//    family room still tells its seats apart. Every shade is light enough
//    to be read as text on the dark theme; the Bauhaus theme shows them as
//    swatches, where any shade works.
//  - Grok siblings ride OpenRouter even when XAI_API_KEY is set. The xai
//    adapter strips the `x-ai/` prefix and sends the bare slug, and only
//    `grok-4.6` has been verified to exist under that name on api.x.ai; an
//    older point release may well not be served there at all. So with the
//    key set, `family-grok` has ONE full-trace seat and three summary-class
//    ones — read three-channel comparisons in that room accordingly, and
//    flip a sibling's adapter here once its bare slug is verified.
//
// Being in the catalog does not seat a model in a family room: the rooms
// keep the seats they were designed with, minus any OpenRouter has dropped.
// The seats added 2026-12-23, and `opus-4.7`, are there for the picker.

import type { AgentConfig } from './types.js';
import { config } from './config.js';

export const FAMILY_SEATS: AgentConfig[] = [
  // ── Claude, by tier (the roster's Opus 5 is the fourth) ────────────────
  { id: 'haiku-4.5', name: 'Haiku 4.5', model: 'anthropic/claude-haiku-4.5', adapter: 'openrouter', color: '#F5C46F' },
  { id: 'haiku-5.5', name: 'Haiku 5.5', model: 'anthropic/claude-haiku-5.5', adapter: 'openrouter', color: '#FFDD9E' },
  { id: 'sonnet-5', name: 'Sonnet 5', model: 'anthropic/claude-sonnet-5', adapter: 'openrouter', color: '#FAB3A0' },
  { id: 'sonnet-5.5', name: 'Sonnet 5.5', model: 'anthropic/claude-sonnet-5.5', adapter: 'openrouter', color: '#FF9E80' },
  { id: 'sonnet-5.6', name: 'Sonnet 5.6', model: 'anthropic/claude-sonnet-5.6', adapter: 'openrouter', color: '#F28268' },
  { id: 'fable-5.1', name: 'Fable 5.1', model: 'anthropic/claude-fable-5.1', adapter: 'openrouter', color: '#F5741B' },
  { id: 'fable-5.2', name: 'Fable 5.2', model: 'anthropic/claude-fable-5.2', adapter: 'openrouter', color: '#FF9233' },

  // ── Opus, by generation (4.1 is the earliest served) ───────────────────
  // Opus 4.1 leaves OpenRouter on 2027-01-08.
  { id: 'opus-4.1', name: 'Opus 4.1', model: 'anthropic/claude-opus-4.1', adapter: 'openrouter', color: '#F4B48A' },
  { id: 'opus-4.5', name: 'Opus 4.5', model: 'anthropic/claude-opus-4.5', adapter: 'openrouter', color: '#EE9A6C' },
  { id: 'opus-4.6', name: 'Opus 4.6', model: 'anthropic/claude-opus-4.6', adapter: 'openrouter', color: '#E58A72' },
  { id: 'opus-4.7', name: 'Opus 4.7', model: 'anthropic/claude-opus-4.7', adapter: 'openrouter', color: '#EBAC4B' },
  { id: 'opus-4.8', name: 'Opus 4.8', model: 'anthropic/claude-opus-4.8', adapter: 'openrouter', color: '#D88484' },
  { id: 'opus-5.5', name: 'Opus 5.5', model: 'anthropic/claude-opus-5.5', adapter: 'openrouter', color: '#D9915B' },
  { id: 'opus-5.6', name: 'Opus 5.6', model: 'anthropic/claude-opus-5.6', adapter: 'openrouter', color: '#C98A3C' },

  // ── Gemini, the flash line by generation (roster: 3.7) ─────────────────
  // Gemini 3.6, and the roster's 3.7, leave OpenRouter on 2027-01-28.
  { id: 'gemini-3', name: 'Gemini 3', model: 'google/gemini-3-flash-preview', adapter: 'openrouter', color: '#93BCFF' },
  { id: 'gemini-3.5', name: 'Gemini 3.5', model: 'google/gemini-3.5-flash', adapter: 'openrouter', color: '#6EA5FF' },
  { id: 'gemini-3.6', name: 'Gemini 3.6', model: 'google/gemini-3.6-flash', adapter: 'openrouter', color: '#4FB0E8' },
  { id: 'gemini-3.8', name: 'Gemini 3.8', model: 'google/gemini-3.8-flash', adapter: 'openrouter', color: '#8F9EF0' },
  // Gemini 4 drops the Flash/Pro names for elements; every text tier served
  // is here. Helium carries no number (OpenRouter: the successor to Hydrogen).
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', model: 'google/gemini-4-hydrogen', adapter: 'openrouter', color: '#7FC8F8' },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', model: 'google/gemini-4-neon', adapter: 'openrouter', color: '#5B8DEF' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', model: 'google/gemini-4-carbon', adapter: 'openrouter', color: '#7A9CC6' },
  { id: 'gemini-4-argon', name: 'Gemini 4 Argon', model: 'google/gemini-4-argon', adapter: 'openrouter', color: '#A9B8FF' },
  { id: 'gemini-helium', name: 'Gemini Helium', model: 'google/gemini-helium', adapter: 'openrouter', color: '#CFE8FF' },

  // ── Grok, by point release (roster: 4.6) ───────────────────────────────
  { id: 'grok-4.20', name: 'Grok 4.20', model: 'x-ai/grok-4.20', adapter: 'openrouter', color: '#9E9E9E' },
  { id: 'grok-4.3', name: 'Grok 4.3', model: 'x-ai/grok-4.3', adapter: 'openrouter', color: '#BDBDBD' },
  { id: 'grok-4.5', name: 'Grok 4.5', model: 'x-ai/grok-4.5', adapter: 'openrouter', color: '#D9D9D9' },
  { id: 'grok-4.7', name: 'Grok 4.7', model: 'x-ai/grok-4.7', adapter: 'openrouter', color: '#ADB5BD' },

  // ── Qwen, by generation, at the roster seat's size class where one
  //    exists (27B dense; 3 has a 32B, 2.5 a 72B, 3.7 only Plus/Max/Flash,
  //    4 a 35B MoE and Max).
  { id: 'qwen-2.5', name: 'Qwen 2.5', model: 'qwen/qwen-2.5-72b-instruct', adapter: 'openrouter', color: '#E5CCFF', reasoning: false },
  { id: 'qwen-3', name: 'Qwen 3', model: 'qwen/qwen3-32b', adapter: 'openrouter', color: '#D2A8FF' },
  { id: 'qwen-3.5', name: 'Qwen 3.5', model: 'qwen/qwen3.5-27b', adapter: 'openrouter', color: '#A66CF0' },
  { id: 'qwen-3.6', name: 'Qwen 3.6', model: 'qwen/qwen3.6-27b', adapter: 'openrouter', color: '#8E5CD9' },
  { id: 'qwen-3.7', name: 'Qwen 3.7', model: 'qwen/qwen3.7-plus', adapter: 'openrouter', color: '#DA8FE8' },
  { id: 'qwen-4', name: 'Qwen 4', model: 'qwen/qwen4-35b-a3b', adapter: 'openrouter', color: '#B794F6' },
  { id: 'qwen-4-max', name: 'Qwen 4 Max', model: 'qwen/qwen4-max', adapter: 'openrouter', color: '#E879F9' },

  // ── DeepSeek, by release (roster: V4 Flash 0731). No provider pin on the
  //    siblings — the roster's Novita→GMICloud pin was probed for ONE slug
  //    and allow_fallbacks is off, so inheriting it could strand a seat.
  { id: 'deepseek-v3', name: 'DeepSeek V3', model: 'deepseek/deepseek-chat-v3-0324', adapter: 'openrouter', color: '#D3CBFF', reasoning: false },
  { id: 'deepseek-r1', name: 'DeepSeek R1', model: 'deepseek/deepseek-r1-0528', adapter: 'openrouter', color: '#B4A6FF' },
  { id: 'deepseek-v3.1', name: 'DeepSeek V3.1', model: 'deepseek/deepseek-chat-v3.1', adapter: 'openrouter', color: '#9E8CFF' },
  { id: 'deepseek-v3.2', name: 'DeepSeek V3.2', model: 'deepseek/deepseek-v3.2', adapter: 'openrouter', color: '#6D7BFF' },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', model: 'deepseek/deepseek-v4-pro-0813', adapter: 'openrouter', color: '#5A48D6' },
  { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', model: 'deepseek/deepseek-v4.1-flash-1214', adapter: 'openrouter', color: '#8296FF' },

  // ── Seed, by release (roster: 2.1 Turbo) ───────────────────────────────
  { id: 'seed-2.0-mini', name: 'Seed 2.0 Mini', model: 'bytedance-seed/seed-2.0-mini', adapter: 'openrouter', color: '#5FD6EA' },
  { id: 'seed-2.0-lite', name: 'Seed 2.0 Lite', model: 'bytedance-seed/seed-2.0-lite', adapter: 'openrouter', color: '#1FA9C4' },
];

/** Every seat a condition can name: the roster, then the family seats. */
export const CATALOG: AgentConfig[] = [...config.agents, ...FAMILY_SEATS];

/** Look a seat up by id — roster first, so a roster id always resolves to
 *  the seat the control room runs. */
export function catalogSeat(id: string): AgentConfig | undefined {
  return CATALOG.find((a) => a.id === id);
}

// Duplicate ids would resolve silently to whichever came first; fail at
// import instead, which is the first thing any session or test does.
{
  const seen = new Set<string>();
  for (const a of CATALOG) {
    if (seen.has(a.id)) throw new Error(`catalog: duplicate seat id '${a.id}'`);
    seen.add(a.id);
  }
}
