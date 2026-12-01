import type { Request, Response } from "express";
import { createApp } from "../src/app.js";
import { connectDb } from "../src/db.js";

const app = createApp();

export default async function handler(req: Request, res: Response) {
  await connectDb();
  return app(req, res);
}
