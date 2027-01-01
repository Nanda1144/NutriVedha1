// Payment adapter. Nothing is reported as paid or refunded unless the provider says so.
import { randomUUID } from 'node:crypto';

export interface PaymentAdapter {
  name: string;
  charge(input: { orderNumber: string; amount: number; method: string }): Promise<{ status: 'PAID' | 'PENDING' | 'FAILED'; reference: string }>;
  refund(reference: string, amount: number): Promise<{ status: 'REFUNDED' | 'PENDING' | 'FAILED'; reference: string }>;
}

const reference = (prefix: string) => `${prefix}-${randomUUID()}`;

/** Development only: online payments succeed at once. */
export const mockAdapter: PaymentAdapter = {
  name: 'MOCK',
  async charge({ method }) {
    return { status: method === 'Cash on Delivery' ? 'PENDING' : 'PAID', reference: reference('MOCK') };
  },
  async refund() { return { status: 'REFUNDED', reference: reference('MOCK-RF') }; },
};

/** Production without a real provider: everything waits for manual confirmation. */
export const manualAdapter: PaymentAdapter = {
  name: 'MANUAL',
  async charge() { return { status: 'PENDING', reference: reference('MANUAL') }; },
  async refund() { return { status: 'PENDING', reference: reference('MANUAL-RF') }; },
};

let adapter: PaymentAdapter | undefined;
export const payments = (): PaymentAdapter => adapter ?? (process.env.NODE_ENV === 'production' ? manualAdapter : mockAdapter);
export const usePaymentAdapter = (next?: PaymentAdapter) => { adapter = next; };
