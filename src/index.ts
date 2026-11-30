import "dotenv/config";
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
