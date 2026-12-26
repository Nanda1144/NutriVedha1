export type FreeLLMErrorKind = 'auth' | 'rate_limit' | 'server' | 'network' | 'timeout' | 'client';

export class FreeLLMError extends Error {
  constructor(
    readonly kind: FreeLLMErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
    private readonly retryableOverride?: boolean,
  ) {
    super(message);
    this.name = 'FreeLLMError';
  }

  get retryable(): boolean {
    if (this.retryableOverride !== undefined) {
      return this.retryableOverride;
    }
    return this.kind !== 'client';
  }
}

export class AllKeysUnavailableError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs = 0,
  ) {
    super(message);
    this.name = 'AllKeysUnavailableError';
  }
}
