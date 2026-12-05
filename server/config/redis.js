import Redis from "ioredis";

export const redisConnection = {
  host: process.env.REDIS_HOST || "127.0.0.1",
  port: Number(process.env.REDIS_PORT) || 6379,
  password: process.env.REDIS_PASS || undefined,
  tls: process.env.REDIS_PASS ? {} : undefined,
  maxRetriesPerRequest: null,
};

export async function pingRedis() {
  const client = new Redis({
    ...redisConnection,
    lazyConnect: true,
    connectTimeout: 5000,
    commandTimeout: 5000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  try {
    await client.connect();
    if (await client.ping() !== "PONG") throw new Error("Unexpected Redis PING response");
  } finally {
    client.disconnect();
  }
}
