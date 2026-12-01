import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { ZodError } from "zod";
import { authRouter } from "./auth.js";
import { AppError, connectDb } from "./db.js";
import { catalogRouter } from "./routes/catalog.js";
import { ordersRouter } from "./routes/orders.js";
import { posRouter } from "./routes/pos.js";
import { adminRouter } from "./routes/admin.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const rawOrigins = process.env.CLIENT_URL || "http://localhost:3000";
  const allowedOrigins = rawOrigins
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const helmetFn =
    ((helmet as unknown as { default?: unknown }).default ?? helmet) as (
      opts?: Record<string, unknown>
    ) => express.RequestHandler;
  app.use(helmetFn({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/+$/, "");
        if (allowedOrigins.includes(clean) || clean.endsWith(".vercel.app")) {
          return callback(null, true);
        }
        return callback(new Error("CORS origin not allowed"));
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "2mb" }));
  if (process.env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
  }

  app.get("/", (_req, res) => {
    res.json({ ok: true, service: "babyzee-api", health: "/api/health" });
  });

  app.get("/favicon.ico", (_req, res) => {
    res.status(204).end();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "babyzee-api", timestamp: new Date().toISOString() });
  });

  // Ensure MongoDB is connected for all data routes (serverless cold-start safe)
  app.use("/api", async (_req, _res, next) => {
    if (!process.env.MONGODB_URI) return next();
    try {
      await connectDb();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api/catalog", catalogRouter);
  app.use("/api/orders", ordersRouter);
  app.use("/api/pos", posRouter);
  app.use("/api/admin", adminRouter);

  app.use((_req, _res, next) => {
    next(new AppError(404, "API route not found"));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ ok: false, error: err.message });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({
        ok: false,
        error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    }
    const e = err as { code?: number; message?: string };
    if (e?.code === 11000) {
      return res.status(409).json({ ok: false, error: "Duplicate SKU, barcode, email, phone, or slug" });
    }
    console.error("[API Error]", err);
    res.status(500).json({ ok: false, error: e?.message || "Internal server error" });
  });

  return app;
}

const defaultApp = createApp();
export default defaultApp;
