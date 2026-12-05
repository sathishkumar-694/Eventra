import { Router } from "express";
import { pingPostgres } from "../../database/db.js";
import { pingRedis } from "../../config/redis.js";

const router = Router();

router.get("/ready", async (_req, res) => {
  const [database, redis] = await Promise.allSettled([pingPostgres(), pingRedis()]);
  const databaseReady = database.status === "fulfilled";
  const redisReady = redis.status === "fulfilled";
  const ready = databaseReady && redisReady;

  res.set("Cache-Control", "no-store").status(ready ? 200 : 503).json({
    status: ready ? "OK" : "ERROR",
    database: databaseReady ? "CONNECTED" : "UNAVAILABLE",
    redis: redisReady ? "CONNECTED" : "UNAVAILABLE",
  });
});

export default router;
