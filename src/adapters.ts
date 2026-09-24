import { openrouterAdapter, type Adapter } from './openrouter.js';
import { xaiAdapter } from './xai.js';
import { talkieAdapter } from './talkie.js';
import type { AgentConfig } from './types.js';

/** Per-seat adapter dispatch. The summarizer and the search backend stay on
 *  OpenRouter regardless — only room seats ride per-harness adapters. */
export function adapterFor(agent: Pick<AgentConfig, 'adapter'>): Adapter {
  if (agent.adapter === 'xai') return xaiAdapter;
  if (agent.adapter === 'talkie') return talkieAdapter;
  return openrouterAdapter;
}
