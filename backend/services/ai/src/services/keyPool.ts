import { AllKeysUnavailableError, FreeLLMError } from '../errors.js';
import type { FreeLLMKeyConfig } from '../config/env.js';
import type { Secret } from '../utils/crypto.js';

export interface KeyPoolOptions {
  maxConcurrencyPerKey: number;
  cooldownMs: number;
  rateLimitCooldownMs: number;
  authDisableMs: number;
  queueTimeoutMs: number;
}

export type KeyStateName = 'ready' | 'cooling' | 'disabled';

export interface KeyStatus {
  id: string;
  fingerprint: string;
  state: KeyStateName;
  inFlight: number;
  successes: number;
  failures: number;
  retryAfterMs: number;
  lastErrorKind?: string;
}

interface KeyEntry {
  id: string;
  secret: Secret;
  inFlight: number;
  successes: number;
  failures: number;
  cooldownUntil: number;
  disabledUntil: number;
  lastUsedAt: number;
  lastErrorKind?: string;
}

interface Waiter {
  resolve: (lease: KeyLease) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

type ReleaseOutcome = 'success' | 'failure' | 'neutral';

export class KeyLease {
  #released = false;

  constructor(
    private readonly pool: ApiKeyPool,
    readonly entry: KeyEntry,
  ) {}

  get id(): string {
    return this.entry.id;
  }

  get secret(): Secret {
    return this.entry.secret;
  }

  success(): void {
    this.#finish('success');
  }

  fail(error: unknown): void {
    this.#finish('failure', error);
  }

  release(): void {
    this.#finish('neutral');
  }

  #finish(outcome: ReleaseOutcome, error?: unknown): void {
    if (this.#released) {
      return;
    }
    this.#released = true;
    this.pool.onRelease(this.entry, outcome, error);
  }
}

export class ApiKeyPool {
  private readonly entries: KeyEntry[];
  private readonly waiters: Waiter[] = [];

  constructor(
    keys: ReadonlyArray<FreeLLMKeyConfig>,
    private readonly options: KeyPoolOptions,
  ) {
    this.entries = keys.map((key) => ({
      id: key.id,
      secret: key.secret,
      inFlight: 0,
      successes: 0,
      failures: 0,
      cooldownUntil: 0,
      disabledUntil: 0,
      lastUsedAt: 0,
    }));
  }

  get size(): number {
    return this.entries.length;
  }

  async execute<T>(operation: (lease: KeyLease) => Promise<T>): Promise<T> {
    const maxAttempts = Math.max(1, this.entries.length * 2);
    let lastError: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const lease = await this.acquire();

      try {
        const result = await operation(lease);
        lease.success();
        return result;
      } catch (error) {
        const retryable = error instanceof FreeLLMError ? error.retryable : false;

        if (!retryable) {
          lease.release();
          throw error;
        }

        lease.fail(error);
        lastError = error;
      }
    }

    if (lastError instanceof Error) {
      throw lastError;
    }

    throw new AllKeysUnavailableError('All FreeLLM API keys failed.', 0);
  }

  snapshot(): KeyStatus[] {
    const now = Date.now();

    return this.entries.map((entry) => ({
      id: entry.id,
      fingerprint: entry.secret.fingerprint(),
      state: this.stateOf(entry, now),
      inFlight: entry.inFlight,
      successes: entry.successes,
      failures: entry.failures,
      retryAfterMs: Math.max(0, Math.max(entry.disabledUntil, entry.cooldownUntil) - now),
      lastErrorKind: entry.lastErrorKind,
    }));
  }

  private async acquire(): Promise<KeyLease> {
    const now = Date.now();
    const lease = this.tryAcquire(now);
    if (lease) {
      return lease;
    }

    if (this.entries.length === 0) {
      throw new AllKeysUnavailableError('No FreeLLM API keys are configured.', 0);
    }

    const busyNow = this.entries.some(
      (entry) =>
        entry.inFlight >= this.options.maxConcurrencyPerKey &&
        entry.disabledUntil <= now &&
        entry.cooldownUntil <= now,
    );

    if (!busyNow) {
      throw new AllKeysUnavailableError(
        'All FreeLLM API keys are cooling down or disabled.',
        this.retryAfterMs(now),
      );
    }

    return this.waitForSlot();
  }

  private tryAcquire(now: number): KeyLease | null {
    const candidates = this.entries.filter(
      (entry) =>
        entry.inFlight < this.options.maxConcurrencyPerKey &&
        entry.disabledUntil <= now &&
        entry.cooldownUntil <= now,
    );

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort(
      (a, b) =>
        a.inFlight - b.inFlight ||
        a.lastUsedAt - b.lastUsedAt ||
        a.id.localeCompare(b.id),
    );

    const chosen = candidates[0];
    chosen.inFlight += 1;
    chosen.lastUsedAt = now;

    return new KeyLease(this, chosen);
  }

  private waitForSlot(): Promise<KeyLease> {
    return new Promise<KeyLease>((resolve, reject) => {
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0) {
            this.waiters.splice(index, 1);
          }
          reject(
            new AllKeysUnavailableError(
              'Timed out waiting for a free FreeLLM API key slot.',
              0,
            ),
          );
        }, this.options.queueTimeoutMs),
      };

      this.waiters.push(waiter);
    });
  }

  /** @internal */
  onRelease(entry: KeyEntry, outcome: ReleaseOutcome, error?: unknown): void {
    entry.inFlight = Math.max(0, entry.inFlight - 1);

    if (outcome === 'success') {
      entry.successes += 1;
      entry.failures = 0;
      entry.cooldownUntil = 0;
      entry.disabledUntil = 0;
      entry.lastErrorKind = undefined;
    } else if (outcome === 'failure') {
      entry.failures += 1;

      const kind = error instanceof FreeLLMError ? error.kind : 'network';
      const now = Date.now();
      entry.lastErrorKind = kind;

      if (kind === 'auth') {
        entry.disabledUntil = now + this.options.authDisableMs;
      } else if (kind === 'rate_limit') {
        const waitMs =
          error instanceof FreeLLMError && error.retryAfterMs
            ? error.retryAfterMs
            : this.options.rateLimitCooldownMs;
        entry.cooldownUntil = now + Math.max(waitMs, 1000);
      } else if (kind === 'server' || kind === 'network' || kind === 'timeout') {
        entry.cooldownUntil = now + this.options.cooldownMs;
      }
    }

    this.drainWaiters();
  }

  private drainWaiters(): void {
    while (this.waiters.length > 0) {
      const lease = this.tryAcquire(Date.now());
      if (!lease) {
        break;
      }

      const waiter = this.waiters.shift();
      if (!waiter) {
        lease.release();
        break;
      }

      clearTimeout(waiter.timer);
      waiter.resolve(lease);
    }

    if (this.waiters.length === 0) {
      return;
    }

    const now = Date.now();
    const hasBusy = this.entries.some((entry) => entry.inFlight > 0);
    const hasReady = this.entries.some(
      (entry) =>
        entry.inFlight < this.options.maxConcurrencyPerKey &&
        entry.disabledUntil <= now &&
        entry.cooldownUntil <= now,
    );

    if (!hasBusy && !hasReady) {
      const retryAfterMs = this.retryAfterMs(now);

      while (this.waiters.length > 0) {
        const waiter = this.waiters.shift();
        if (!waiter) {
          break;
        }
        clearTimeout(waiter.timer);
        waiter.reject(
          new AllKeysUnavailableError(
            'All FreeLLM API keys are cooling down or disabled.',
            retryAfterMs,
          ),
        );
      }
    }
  }

  private retryAfterMs(now: number): number {
    const times = this.entries
      .map((entry) => Math.max(entry.disabledUntil, entry.cooldownUntil))
      .filter((time) => time > now);

    if (times.length === 0) {
      return 0;
    }

    return Math.min(...times) - now;
  }

  private stateOf(entry: KeyEntry, now: number): KeyStateName {
    if (entry.disabledUntil > now) {
      return 'disabled';
    }
    if (entry.cooldownUntil > now) {
      return 'cooling';
    }
    return 'ready';
  }
}

export function createKeyPool(keys: ReadonlyArray<FreeLLMKeyConfig>, options: KeyPoolOptions): ApiKeyPool {
  return new ApiKeyPool(keys, options);
}
