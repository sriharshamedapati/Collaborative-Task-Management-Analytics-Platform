import Redis from 'ioredis';
import { logger } from './logger';

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      logger.error({ message: 'Redis error', errorMessage: err.message });
    });
  }
  return redisClient;
}

export async function publishEvent(channel: string, payload: unknown) {
  const client = getRedisClient();
  await client.publish(channel, JSON.stringify(payload));
}
