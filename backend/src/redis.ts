import { createClient } from 'redis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const redisClient = createClient({ url: redisUrl });
export const redisPub = createClient({ url: redisUrl });
export const redisSub = createClient({ url: redisUrl });

redisClient.on('error', (err) => console.error('Redis Client Error', err));
redisPub.on('error', (err) => console.error('Redis Pub Error', err));
redisSub.on('error', (err) => console.error('Redis Sub Error', err));

let isConnected = false;

export async function connectRedis() {
  if (isConnected) return;
  try {
    await Promise.all([
      redisClient.connect(),
      redisPub.connect(),
      redisSub.connect()
    ]);
    isConnected = true;
    console.log('Successfully connected to Redis');
  } catch (error) {
    console.error('Failed to connect to Redis:', error);
    throw error;
  }
}

export async function disconnectRedis() {
  if (!isConnected) return;
  await Promise.all([
    redisClient.disconnect(),
    redisPub.disconnect(),
    redisSub.disconnect()
  ]);
  isConnected = false;
}
