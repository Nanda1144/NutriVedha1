import type { AiServiceConfig } from '../config/env.js';
import { FreeLLMError } from '../errors.js';
import type { ApiKeyPool } from './keyPool.js';

export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessage {
  role: ChatRole;
  content: string | ChatContentPart[];
}

export interface ChatCompletionRequest {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface ChatCompletionOptions {
  /** Extra caller cancellation signal, e.g. when an HTTP client disconnects. */
  signal?: AbortSignal;
  /** Overrides config.timeoutMs for this request; expiration is not retried. */
  timeoutMs?: number;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  keyId: string;
  routedVia?: string;
}

export interface FreeLLMClient {
  chat(request: ChatCompletionRequest, options?: ChatCompletionOptions): Promise<ChatCompletionResult>;
}

interface CompletionPayload {
  model?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
}

function extractContent(content: unknown): string | null {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    const parts = content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .filter((part) => part.length > 0);

    return parts.length > 0 ? parts.join('') : null;
  }

  return null;
}

async function readErrorBody(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.length > 4096 ? text.slice(0, 4096) : text;
  } catch {
    return '';
  }
}

function extractErrorMessage(body: string, status: number): string {
  if (body) {
    try {
      const parsed = JSON.parse(body) as { error?: { message?: unknown }; message?: unknown };
      const message = parsed.error?.message ?? parsed.message;
      if (typeof message === 'string' && message.trim() !== '') {
        return message.trim().slice(0, 500);
      }
    } catch {
      // Body is not JSON; do not echo it back because it may contain arbitrary content.
    }
  }

  return `FreeLLM responded with HTTP ${status}.`;
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }

  const date = Date.parse(header);
  if (!Number.isNaN(date)) {
    return Math.max(0, date - Date.now());
  }

  return undefined;
}

function mapHttpError(status: number, body: string, retryAfterMs?: number): FreeLLMError {
  const message = extractErrorMessage(body, status);

  if (status === 401 || status === 403) {
    return new FreeLLMError('auth', 'FreeLLM rejected the API key.', status, retryAfterMs);
  }
  if (status === 429) {
    return new FreeLLMError('rate_limit', 'FreeLLM rate limit reached.', status, retryAfterMs);
  }
  if (status >= 500) {
    return new FreeLLMError('server', message, status, retryAfterMs);
  }

  return new FreeLLMError('client', message, status, retryAfterMs);
}

export function createFreeLLMClient(pool: ApiKeyPool, config: AiServiceConfig): FreeLLMClient {
  async function chat(
    request: ChatCompletionRequest,
    options: ChatCompletionOptions = {},
  ): Promise<ChatCompletionResult> {
    return pool.execute(async (lease) => {
      const url = `${config.baseUrl}/chat/completions`;
      const body: Record<string, unknown> = {
        model: request.model ?? config.model,
        messages: request.messages,
      };

      if (typeof request.temperature === 'number') {
        body.temperature = request.temperature;
      }
      if (typeof request.maxTokens === 'number') {
        body.max_tokens = request.maxTokens;
      }

      const timeoutMs = options.timeoutMs ?? config.timeoutMs;
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      const externalSignal = options.signal;
      const onExternalAbort = (): void => controller.abort();
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort();
        } else {
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }

      // A caller-imposed budget (options.timeoutMs) or cancellation should not
      // trigger pool retries, which would exceed the caller's deadline.
      const abortIsFinal = options.timeoutMs !== undefined || externalSignal !== undefined;

      try {
        let response: Response;
        try {
          response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${lease.secret.reveal()}`,
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        } catch {
          if (controller.signal.aborted) {
            throw new FreeLLMError(
              'timeout',
              timedOut ? 'FreeLLM request timed out.' : 'FreeLLM request was aborted.',
              undefined,
              timeoutMs,
              abortIsFinal ? false : undefined,
            );
          }
          throw new FreeLLMError('network', 'FreeLLM request failed due to a network error.');
        }

        if (!response.ok) {
          const errorBody = await readErrorBody(response);
          throw mapHttpError(
            response.status,
            errorBody,
            parseRetryAfter(response.headers.get('retry-after')),
          );
        }

        let payload: CompletionPayload;
        try {
          payload = (await response.json()) as CompletionPayload;
        } catch {
          if (controller.signal.aborted) {
            throw new FreeLLMError(
              'timeout',
              timedOut ? 'FreeLLM request timed out.' : 'FreeLLM request was aborted.',
              undefined,
              timeoutMs,
              abortIsFinal ? false : undefined,
            );
          }
          throw new FreeLLMError('server', 'FreeLLM returned an invalid JSON response.', response.status);
        }

        const content = extractContent(payload.choices?.[0]?.message?.content);
        if (content === null) {
          throw new FreeLLMError('server', 'FreeLLM returned an unexpected response shape.', response.status);
        }

        return {
          content,
          model: typeof payload.model === 'string' ? payload.model : request.model ?? config.model,
          keyId: lease.id,
          routedVia: response.headers.get('x-routed-via') ?? undefined,
        };
      } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    });
  }

  return { chat };
}
