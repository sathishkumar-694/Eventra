import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import authRoutes from "./features/auth/auth.routes.js";
import errorMiddleware from "./middleware/error.middleware.js";
import eventRoutes from "./features/events/event.routes.js";
import adminRoutes from "./features/admin/admin.routes.js";
import bookingRoutes from "./features/bookings/booking.routes.js";
import roleRoutes from "./features/role/role.routes.js";
import reviewRoutes from "./features/reviews/review.routes.js";
import waitlistRoutes from "./features/waitlist/waitlist.routes.js";
import notificationRoutes from "./features/notifications/notification.routes.js";
import assistantRoutes from "./features/assistant/assistant.routes.js";
import "./queues/email.queue.js";
import "./queues/seat-hold.queue.js";
import "./queues/waitlist.queue.js";
import { initScheduler } from "./queues/cron.queue.js";
import fs from "fs";
import swaggerUi from "swagger-ui-express";
import { pingPostgres } from "./database/db.js";
import healthRoutes from "./features/health/health.routes.js";
import { runMigrations } from "./database/migrate.js";

dotenv.config();

const swaggerDocument = JSON.parse(
  fs.readFileSync(new URL("./config/swagger.json", import.meta.url))
);

await runMigrations();

initScheduler().
catch(err => console.error("Scheduler initialization failed:", err));

const PORT = process.env.PORT;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10000,
  message: {
    success: false,
    message: "Too many requests, please try again later",
  },
  skip: () => process.env.NODE_ENV === "test",
});

const app = express();
app.set("trust proxy", 1);

app.use(express.json());
app.use(cookieParser());
app.use(
  cors({
    origin: process.env.FRONTEND_URL,
  }),
);
app.use(helmet());

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/waitlist", waitlistRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/assistant", assistantRoutes);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
app.use("/api/health", healthRoutes);

app.get("/api/health", async (req, res) => {
  try {
    await pingPostgres();
    res.status(200).json({ status: "OK", database: "CONNECTED" });
  } catch (err) {
    res.status(500).json({ status: "ERROR", database: err.message });
  }
});

app.use(errorMiddleware);

app.listen(PORT, () => {
  console.log("Server is running successfully on port", PORT);
});
