// External channels have no real providers yet. Nothing here sends or claims delivery.
export type ChannelState = 'DELIVERED' | 'MOCKED' | 'NOT_CONFIGURED';

export function dispatchChannels(channels: string[]): Record<string, ChannelState> {
  const offline: ChannelState = process.env.NODE_ENV === 'production' ? 'NOT_CONFIGURED' : 'MOCKED';
  return Object.fromEntries(
    channels.map((channel) => [channel, /^in[\s_-]?app$/i.test(channel) ? 'DELIVERED' : offline]),
  );
}
