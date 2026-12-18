import type { ChatMessage, FreeLLMClient } from '../services/freellm.service.js';

const AI_TIMEOUT_MS = Number(process.env.AI_LLM_TIMEOUT_MS ?? 8000);

export interface LlmJsonResult<T> {
  data: T;
  model: string;
}

export interface LlmAdapter {
  available: boolean;
  chat(messages: ChatMessage[], opts?: { maxTokens?: number; temperature?: number }): Promise<{ content: string; model: string }>;
}

export function createLlmAdapter(client: FreeLLMClient, available: boolean): LlmAdapter {
  return {
    available,
    async chat(messages, opts) {
      const controller = new AbortController();
      const timeout = new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          controller.abort();
          reject(new Error('LLM timeout'));
        }, AI_TIMEOUT_MS);
        if (typeof timer.unref === 'function') timer.unref();
      });
      const request = client.chat({
        messages,
        temperature: opts?.temperature ?? 0.3,
        maxTokens: opts?.maxTokens ?? 1200,
      });
      const result = await Promise.race([request, timeout]);
      return { content: result.content, model: result.model };
    },
  };
}

export function extractJsonObject(content: string): unknown | null {
  if (!content) return null;
  let text = content.trim();
  // Strip markdown code fences.
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) text = fenceMatch[1].trim();
  // If there is leading prose, find the outermost JSON object.
  if (!text.startsWith('{') && !text.startsWith('[')) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) text = text.slice(start, end + 1);
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') return parsed;
    return null;
  } catch {
    return null;
  }
}

export async function requestJson<T>(
  adapter: LlmAdapter | null,
  messages: ChatMessage[],
  schema: { safeParse: (data: unknown) => { success: true; data: T } | { success: false } },
): Promise<LlmJsonResult<T> | null> {
  if (!adapter || !adapter.available) return null;
  try {
    const result = await adapter.chat(messages);
    const parsed = extractJsonObject(result.content);
    if (!parsed) return null;
    const validated = schema.safeParse(parsed);
    if (!validated.success) return null;
    return { data: validated.data, model: result.model || 'freellm' };
  } catch {
    return null;
  }
}
