import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { disconnectRedis, pingRedis } from './redis.js';

describe('Redis helper wrappers', () => {
  it('returns down when client is null or ping fails', async () => {
    expect(await pingRedis(null)).toBe('down');

    const failingClient = {
      status: 'ready',
      ping: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    } as unknown as Redis;
    expect(await pingRedis(failingClient)).toBe('down');

    const notReadyClient = {
      status: 'reconnecting',
      ping: vi.fn().mockResolvedValue('PONG'),
    } as unknown as Redis;
    expect(await pingRedis(notReadyClient)).toBe('down');

    const weirdClient = {
      status: 'ready',
      ping: vi.fn().mockResolvedValue('NO'),
    } as unknown as Redis;
    expect(await pingRedis(weirdClient)).toBe('down');
  });

  it('returns up when client responds PONG and disconnects cleanly', async () => {
    const quit = vi.fn().mockResolvedValue('OK');
    const disconnect = vi.fn();
    const healthyClient = {
      status: 'ready',
      ping: vi.fn().mockResolvedValue('PONG'),
      quit,
      disconnect,
    } as unknown as Redis;

    expect(await pingRedis(healthyClient)).toBe('up');
    await disconnectRedis(healthyClient);
    expect(quit).toHaveBeenCalledOnce();

    const failingQuitClient = {
      status: 'ready',
      quit: vi.fn().mockRejectedValue(new Error('already closed')),
      disconnect,
    } as unknown as Redis;
    await disconnectRedis(failingQuitClient);
    expect(disconnect).toHaveBeenCalledOnce();
    await disconnectRedis(null);
  });
});
