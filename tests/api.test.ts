import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Types } from "mongoose";
import { createApp } from "../src/app.js";
import {
  calculateDiscount,
  computeEan13CheckDigit,
  normalizeBdPhone,
  slugify,
  toDhakaDateKey,
} from "../src/db.js";
import { buildProductsWorkbook, buildSalesWorkbook } from "../src/excel.js";
import type { ICategory, IProduct, ISale } from "../src/models.js";

test("EAN-13 check digit generates valid 13-digit internal barcode", () => {
  const base = "200000000001";
  const check = computeEan13CheckDigit(base);
  const full = `${base}${check}`;
  assert.equal(full.length, 13);
  assert.equal(check, "5");
});

test("BD phone normalization handles 01X, 1X, and +880 formats uniformly", () => {
  assert.equal(normalizeBdPhone("01712345678"), "+8801712345678");
  assert.equal(normalizeBdPhone("1712345678"), "+8801712345678");
  assert.equal(normalizeBdPhone("+880 1712-345678"), "+8801712345678");
});

test("POS percent & flat discount + BDT rounding math", () => {
  const pct = calculateDiscount(1055, "percent", 10);
  assert.equal(pct.discountAmount, 105.5);
  assert.equal(pct.grandTotal, 950);
  assert.equal(pct.rounding, 0.5);

  const clamped = calculateDiscount(500, "flat", 999);
  assert.equal(clamped.discountAmount, 500);
  assert.equal(clamped.grandTotal, 0);
});

test("Slugify generates clean URL slugs", () => {
  assert.equal(slugify("Cap Tawal-(36'/36')"), "cap-tawal-36-36");
  assert.equal(toDhakaDateKey("2026-11-29T18:30:00.000Z"), "2026-11-30");
});

test("ExcelJS product & valuation workbook includes links, webp images, variants, and totals", async () => {
  const catId = new Types.ObjectId();
  const subId = new Types.ObjectId();
  const categories = [
    { _id: catId, name: "Newborn Essentials", slug: "newborn-essentials", sortOrder: 1, isActive: true },
    { _id: subId, name: "Cap Towels", slug: "cap-towels", parentId: catId, sortOrder: 2, isActive: true },
  ] as unknown as ICategory[];

  const products = [
    {
      _id: new Types.ObjectId(),
      title: "Cap Tawal-(36'/36')",
      slug: "cap-tawal-36-36",
      brand: "Babyzee",
      categoryId: catId,
      subCategoryId: subId,
      tags: [],
      isFeatured: true,
      isDeal: true,
      isActive: true,
      images: [
        {
          publicId: "babyzee/products/cap-tawal",
          url: "https://res.cloudinary.com/demo/image/upload/f_webp/cap-tawal.webp",
        },
      ],
      variants: [
        {
          sku: "BZ-CAP-PNK-36",
          barcode: "2000000000015",
          color: "Pink",
          colorHex: "#F472B6",
          size: "36x36",
          costPrice: 100,
          regularPrice: 180,
          salePrice: 150,
          stock: 10,
        },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ] as unknown as IProduct[];

  const wb = await buildProductsWorkbook(products, categories, "https://babyzeebd.com");
  const sheet1 = wb.getWorksheet("All Products & Variants");
  const sheet2 = wb.getWorksheet("Category Valuation");
  assert.ok(sheet1);
  assert.ok(sheet2);
  assert.equal(sheet1.getRow(2).getCell("J").value, "BZ-CAP-PNK-36");
  assert.equal(sheet1.getRow(2).getCell("K").value, "2000000000015");
  assert.equal(sheet1.getRow(2).getCell("U").value, 1000);
  assert.equal(sheet1.getRow(2).getCell("V").value, 1500);
  assert.equal(sheet1.getRow(2).getCell("W").value, 500);

  const salesWb = await buildSalesWorkbook([] as ISale[]);
  assert.ok(salesWb.getWorksheet("Sales History"));
});

test("Express app serves /api/health and enforces 401 RBAC on /api/pos & /api/admin", async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    const healthJson = (await health.json()) as { ok: boolean; service: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, "babyzee-api");

    const posRes = await fetch(`${base}/api/pos/shift/active`);
    assert.equal(posRes.status, 401);

    const adminRes = await fetch(`${base}/api/admin/analytics`);
    assert.equal(adminRes.status, 401);

    const notFound = await fetch(`${base}/api/nonexistent-endpoint`);
    assert.equal(notFound.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});
