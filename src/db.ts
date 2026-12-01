import mongoose, { ClientSession } from "mongoose";
import { Counter, DEFAULT_SITE_MEDIA, ISiteConfig, Product, SiteConfig } from "./models.js";

let connectPromise: Promise<typeof mongoose> | null = null;

export async function connectDb(uri?: string) {
  const mongoUri = uri || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI environment variable is missing.");
  }
  if (mongoose.connection.readyState === 1) return;
  if (!connectPromise) {
    // Tuned for MongoDB Atlas M0 Free Tier (100 connection limit) & Vercel serverless reuse
    connectPromise = mongoose
      .connect(mongoUri, {
        maxPoolSize: 10,
        minPoolSize: 2,
        serverSelectionTimeoutMS: 5000,
      })
      .finally(() => {
        connectPromise = null;
      });
  }
  await connectPromise;
}

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizeBdPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return undefined;
  if (digits.startsWith("8801") && digits.length === 13) return `+${digits}`;
  if (digits.startsWith("01") && digits.length === 11) return `+88${digits}`;
  if (digits.startsWith("1") && digits.length === 10) return `+880${digits}`;
  return `+${digits}`;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function computeEan13CheckDigit(twelveDigits: string): string {
  const sum = [...twelveDigits].reduce(
    (acc, ch, idx) => acc + Number(ch) * (idx % 2 === 0 ? 1 : 3),
    0
  );
  return String((10 - (sum % 10)) % 10);
}

export async function nextBarcode(): Promise<string> {
  const doc = await Counter.findByIdAndUpdate(
    "barcode",
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );
  const body = `200${String(doc.seq).padStart(9, "0")}`.slice(0, 12);
  return `${body}${computeEan13CheckDigit(body)}`;
}

export function toDhakaDateKey(date: Date | string | number = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
}

export function startOfDhakaDay(date: Date = new Date()): Date {
  return new Date(`${toDhakaDateKey(date)}T00:00:00+06:00`);
}

export function getDhakaHour(date: Date | string | number): number {
  const hr = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Dhaka",
      hour: "numeric",
      hour12: false,
    }).format(new Date(date))
  );
  return hr === 24 ? 0 : hr;
}

export async function getSiteConfig(): Promise<ISiteConfig> {
  const doc = await SiteConfig.findById("main").lean();
  return {
    _id: "main",
    showOutOfStockProducts: doc?.showOutOfStockProducts ?? true,
    media: {
      ...DEFAULT_SITE_MEDIA,
      ...(doc?.media || {}),
    },
  };
}

export async function nextInvoiceNo(prefix = "BZ"): Promise<string> {
  const ymd = toDhakaDateKey().replace(/-/g, "");
  const doc = await Counter.findByIdAndUpdate(
    `invoice:${ymd}`,
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );
  return `${prefix}-${ymd}-${String(doc.seq).padStart(4, "0")}`;
}

/**
 * Runs callback inside a MongoDB transaction on replica sets (Atlas M0),
 * automatically falling back to non-transactional mode if connected to a local standalone mongod.
 */
export async function withTransaction<T>(
  fn: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Transaction numbers are only allowed on a replica set")) {
      return await fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

/**
 * Atomically decrements variant stock with conditional `stock >= qty` guard.
 * Rolls back previously deducted items if running without transactions.
 */
export async function deductVariantStock(
  items: Array<{ productId: string; sku: string; qty: number }>,
  session: ClientSession | null
) {
  const deducted: Array<{ productId: string; sku: string; qty: number }> = [];
  for (const item of items) {
    const updated = await Product.findOneAndUpdate(
      {
        _id: item.productId,
        variants: { $elemMatch: { sku: item.sku, stock: { $gte: item.qty } } },
      },
      { $inc: { "variants.$.stock": -item.qty } },
      { new: true, session: session ?? undefined }
    );
    if (!updated) {
      if (!session) {
        for (const prev of deducted) {
          await Product.updateOne(
            { _id: prev.productId, "variants.sku": prev.sku },
            { $inc: { "variants.$.stock": prev.qty } }
          );
        }
      }
      throw new AppError(409, `Insufficient stock for SKU ${item.sku}`);
    }
    deducted.push(item);
  }
}

export async function restoreVariantStock(
  items: Array<{ productId: unknown; sku: string; qty: number }>,
  session: ClientSession | null
) {
  for (const item of items) {
    await Product.updateOne(
      { _id: item.productId, "variants.sku": item.sku },
      { $inc: { "variants.$.stock": item.qty } },
      { session: session ?? undefined }
    );
  }
}

export function calculateDiscount(
  subtotal: number,
  discountType: "percent" | "flat",
  discountValue: number
) {
  const safeVal = Math.max(0, discountValue);
  const raw = discountType === "percent" ? (subtotal * Math.min(100, safeVal)) / 100 : safeVal;
  const discountAmount = Math.min(subtotal, roundMoney(raw));
  const net = subtotal - discountAmount;
  const grandTotal = Math.max(0, Math.round(net));
  const rounding = roundMoney(grandTotal - net);
  return { discountAmount, rounding, grandTotal };
}
