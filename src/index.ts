import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { createApp } from "./app.js";
import { connectDb } from "./db.js";

const PORT = Number(process.env.PORT || 5000);

async function bootstrap() {
  await connectDb();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Babyzee API running at http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("Failed to start Babyzee server:", err);
  process.exit(1);
});
