// Sends OTP and reset codes to a webhook that fronts whichever email or SMS provider is chosen.
import { logger } from '@nutrivedha/shared';

export type Message = {
  channel: 'email' | 'sms';
  to: string;
  template: 'otp' | 'password_reset';
  code: string;
  link?: string;
  expiresInMinutes: number;
};

function webhookUrl(): URL | null {
  try {
    const url = new URL(process.env.AUTH_DELIVERY_WEBHOOK_URL ?? '');
    // Codes must not cross a network unencrypted in production.
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

/** Never throws and never logs the code or the recipient. */
export async function send(message: Message, userId: string): Promise<boolean> {
  const url = webhookUrl();
  const context = { userId, channel: message.channel, template: message.template };
  if (!url) {
    logger.warn('no delivery adapter configured', context);
    return false;
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.AUTH_DELIVERY_WEBHOOK_TOKEN
          ? { authorization: `Bearer ${process.env.AUTH_DELIVERY_WEBHOOK_TOKEN}` }
          : {}),
      },
      body: JSON.stringify(message),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) logger.warn('delivery rejected', { ...context, status: response.status });
    return response.ok;
  } catch {
    logger.warn('delivery failed', context);
    return false;
  }
}
