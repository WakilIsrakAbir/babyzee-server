import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import mongoose from "mongoose";
import { connectDb, nextBarcode, roundMoney, slugify } from "./db.js";
import { Category, Product } from "./models.js";

interface WcCategory {
  id: number;
  name: string;
  slug: string;
  parent: number;
  count: number;
  image?: { src?: string } | null;
}

interface WcProduct {
  id: number;
  name: string;
  slug: string;
  sku?: string;
  short_description?: string;
  description?: string;
  is_in_stock?: boolean;
  prices?: {
    price?: string;
    regular_price?: string;
    sale_price?: string;
    currency_minor_unit?: number;
    price_range?: { min_amount?: string; max_amount?: string } | null;
  };
  images?: Array<{ id: number; src: string; alt?: string }>;
  categories?: Array<{ id: number; name: string; slug: string }>;
  tags?: Array<{ id: number; name: string; slug: string }>;
  attributes?: Array<{
    name: string;
    terms?: Array<{ name: string; slug: string }>;
  }>;
}

function decodeHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&#8211;|&#8212;|&ndash;|&mdash;/g, "-")
    .replace(/&#038;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

async function fetchAllWc<T>(endpoint: string): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= 20; page++) {
    const sep = endpoint.includes("?") ? "&" : "?";
    const url = `https://babyzeebd.com/wp-json/wc/store/v1/${endpoint}${sep}per_page=100&page=${page}`;
    const res = await fetch(url);
    if (!res.ok) break;
    const chunk = (await res.json()) as T[];
    if (!Array.isArray(chunk) || chunk.length === 0) break;
    all.push(...chunk);
    if (chunk.length < 100) break;
  }
  return all;
}

async function importBabyzee() {
  await connectDb();

  console.log("Fetching categories from babyzeebd.com...");
  const wcCats = await fetchAllWc<WcCategory>("products/categories");
  console.log(`Fetched ${wcCats.length} categories.`);

  const wcIdToMongoId = new Map<number, string>();
  const wcIdToParentWcId = new Map<number, number>();
  for (const c of wcCats) {
    wcIdToParentWcId.set(c.id, c.parent || 0);
  }

  // 1. Upsert top-level categories
  const topCats = wcCats.filter((c) => !c.parent && c.slug !== "uncategorized");
  for (let i = 0; i < topCats.length; i++) {
    const c = topCats[i];
    const cleanName = decodeHtml(c.name);
    const imgUrl = c.image?.src || "";
    const doc = await Category.findOneAndUpdate(
      { slug: c.slug },
      {
        $set: { name: cleanName, slug: c.slug, isActive: true },
        $setOnInsert: { sortOrder: i + 1, ...(imgUrl ? { imageUrl: imgUrl } : {}) },
      },
      { upsert: true, new: true }
    );
    if (!doc.imageUrl && imgUrl) {
      doc.imageUrl = imgUrl;
      await doc.save();
    }
    wcIdToMongoId.set(c.id, doc._id.toString());
  }

  // 2. Upsert subcategories
  const subCats = wcCats.filter((c) => c.parent && c.slug !== "uncategorized");
  for (let i = 0; i < subCats.length; i++) {
    const c = subCats[i];
    const parentMongoId = wcIdToMongoId.get(c.parent) || null;
    const cleanName = decodeHtml(c.name);
    const imgUrl = c.image?.src || "";
    const doc = await Category.findOneAndUpdate(
      { slug: c.slug },
      {
        $set: {
          name: cleanName,
          slug: c.slug,
          ...(parentMongoId ? { parentId: parentMongoId } : {}),
          isActive: true,
        },
        $setOnInsert: { sortOrder: i + 1, ...(imgUrl ? { imageUrl: imgUrl } : {}) },
      },
      { upsert: true, new: true }
    );
    if (!doc.imageUrl && imgUrl) {
      doc.imageUrl = imgUrl;
      await doc.save();
    }
    wcIdToMongoId.set(c.id, doc._id.toString());
  }

  // Ensure a fallback category exists
  let fallbackCat = await Category.findOne({ slug: "newborn-essentials" }).lean();
  if (!fallbackCat) {
    fallbackCat = await Category.findOne({ parentId: null }).lean();
  }

  console.log("Fetching products from babyzeebd.com...");
  const wcProducts = await fetchAllWc<WcProduct>("products");
  console.log(`Fetched ${wcProducts.length} products. Importing into MongoDB...`);

  let createdCount = 0;
  let updatedCount = 0;

  for (const p of wcProducts) {
    const title = decodeHtml(p.name);
    const slug = p.slug || slugify(title);
    const desc = decodeHtml(p.description || p.short_description || title);

    const divisor = Math.pow(10, p.prices?.currency_minor_unit ?? 2);
    const rawReg = Number(p.prices?.regular_price || p.prices?.price || p.prices?.price_range?.max_amount || 0);
    const rawSale = Number(p.prices?.sale_price || p.prices?.price || p.prices?.price_range?.min_amount || 0);
    const regularPrice = roundMoney(rawReg / divisor) || 500;
    const salePriceParsed = roundMoney(rawSale / divisor);
    const salePrice = salePriceParsed > 0 && salePriceParsed < regularPrice ? salePriceParsed : undefined;
    const effective = salePrice ?? regularPrice;
    const costPrice = roundMoney(effective * 0.7);

    // Resolve categoryId (top-level) & subCategoryId (child)
    let categoryId: string | undefined;
    let subCategoryId: string | undefined;

    for (const catRef of p.categories || []) {
      const mongoId = wcIdToMongoId.get(catRef.id);
      if (!mongoId) continue;
      const parentWc = wcIdToParentWcId.get(catRef.id) || 0;
      if (parentWc === 0) {
        if (!categoryId) categoryId = mongoId;
      } else {
        if (!subCategoryId) subCategoryId = mongoId;
        if (!categoryId) categoryId = wcIdToMongoId.get(parentWc);
      }
    }
    if (!categoryId && fallbackCat) {
      categoryId = fallbackCat._id.toString();
    }
    if (!categoryId) continue;

    const images = (p.images || [])
      .filter((img) => Boolean(img.src))
      .slice(0, 6)
      .map((img) => ({
        publicId: `wc/${img.id}`,
        url: img.src,
        alt: img.alt || title,
      }));

    if (images.length === 0) {
      images.push({
        publicId: `wc/default-${p.id}`,
        url: "https://babyzeebd.com/wp-content/uploads/2025/11/Newborn-Essentials-315x394.jpg",
        alt: title,
      });
    }

    const colorAttr = p.attributes?.find((a) => /color|colour/i.test(a.name))?.terms || [];
    const sizeAttr = p.attributes?.find((a) => /size|age|weight/i.test(a.name))?.terms || [];
    const stockQty = p.is_in_stock === false ? 0 : 20;

    const existing = await Product.findOne({ slug });
    if (existing) {
      existing.title = title;
      existing.description = desc;
      existing.categoryId = new mongoose.Types.ObjectId(categoryId);
      existing.subCategoryId = subCategoryId ? new mongoose.Types.ObjectId(subCategoryId) : null;
      existing.images = images;
      existing.isDeal = Boolean(salePrice);
      await existing.save();
      updatedCount++;
      continue;
    }

    const variantsToCreate: Array<{
      sku: string;
      barcode: string;
      color?: string;
      size?: string;
      costPrice: number;
      regularPrice: number;
      salePrice?: number;
      stock: number;
    }> = [];

    const colors = colorAttr.length > 0 ? colorAttr.slice(0, 4) : [null];
    const sizes = sizeAttr.length > 0 ? sizeAttr.slice(0, 4) : [null];

    let vIdx = 0;
    for (const c of colors) {
      for (const s of sizes) {
        vIdx++;
        const baseSku = p.sku ? `${p.sku}` : `BZ-${p.id}`;
        const sku = vIdx === 1 ? baseSku : `${baseSku}-${vIdx}`;
        variantsToCreate.push({
          sku,
          barcode: await nextBarcode(),
          ...(c ? { color: decodeHtml(c.name) } : {}),
          ...(s ? { size: decodeHtml(s.name) } : {}),
          costPrice,
          regularPrice,
          ...(salePrice ? { salePrice } : {}),
          stock: stockQty,
        });
      }
    }

    await Product.create({
      title,
      slug,
      brand: "Babyzee",
      categoryId,
      subCategoryId: subCategoryId || null,
      description: desc,
      tags: (p.tags || []).map((t) => t.slug).slice(0, 8),
      isFeatured: true,
      isDeal: Boolean(salePrice),
      isActive: true,
      images,
      variants: variantsToCreate,
    });
    createdCount++;
  }

  console.log(`Import complete: ${createdCount} created, ${updatedCount} updated.`);
  process.exit(0);
}

importBabyzee().catch((err) => {
  console.error("Import failed:", err);
  process.exit(1);
});
