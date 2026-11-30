import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { AuthedRequest, requireAdmin } from "../auth.js";
import {
  AppError,
  deductVariantStock,
  getDhakaHour,
  getSiteConfig,
  nextBarcode,
  normalizeBdPhone,
  restoreVariantStock,
  roundMoney,
  slugify,
  startOfDhakaDay,
  toDhakaDateKey,
  withTransaction,
} from "../db.js";
import { buildProductsWorkbook, buildSalesWorkbook } from "../excel.js";
import { destroyCloudinaryAsset, uploadBufferToWebp, uploadMiddleware } from "../media.js";
import {
  Category,
  Coupon,
  DEFAULT_SITE_MEDIA,
  Expense,
  HeroBanner,
  Product,
  Sale,
  Shift,
  SiteConfig,
  User,
} from "../models.js";

export const adminRouter = Router();
adminRouter.use(requireAdmin);

// ---------- Media (Cloudinary WebP) ----------
adminRouter.post("/upload", uploadMiddleware.array("images", 8), async (req, res, next) => {
  try {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) throw new AppError(400, "No image files uploaded");
    const uploaded = await Promise.all(files.map((f) => uploadBufferToWebp(f.buffer)));
    res.status(201).json({ ok: true, data: uploaded });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/upload", async (req, res, next) => {
  try {
    const { publicId } = z.object({ publicId: z.string().min(1) }).parse(req.body);
    await destroyCloudinaryAsset(publicId);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ---------- Hero Banners (Admin Editable) ----------
const heroSchema = z.object({
  title: z.string().min(1).max(120),
  imageUrl: z.string().min(1),
  publicId: z.string().optional(),
  linkUrl: z.string().default("/shop"),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

adminRouter.get("/hero", async (_req, res, next) => {
  try {
    const banners = await HeroBanner.find().sort({ sortOrder: 1, createdAt: 1 }).lean();
    res.json({ ok: true, data: banners });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/hero", async (req, res, next) => {
  try {
    const body = heroSchema.parse(req.body);
    const banner = await HeroBanner.create(body);
    res.status(201).json({ ok: true, data: banner });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/hero/:id", async (req, res, next) => {
  try {
    const body = heroSchema.partial().parse(req.body);
    const existing = await HeroBanner.findById(req.params.id);
    if (!existing) throw new AppError(404, "Hero banner not found");
    if (body.publicId && existing.publicId && body.publicId !== existing.publicId) {
      await destroyCloudinaryAsset(existing.publicId);
    }
    Object.assign(existing, body);
    await existing.save();
    res.json({ ok: true, data: existing });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/hero/:id", async (req, res, next) => {
  try {
    const banner = await HeroBanner.findById(req.params.id);
    if (!banner) throw new AppError(404, "Hero banner not found");
    if (banner.publicId) await destroyCloudinaryAsset(banner.publicId);
    await banner.deleteOne();
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ---------- Storefront Settings & Static Media ----------
const settingsSchema = z.object({
  showOutOfStockProducts: z.boolean().optional(),
  media: z
    .object({
      headerLogoUrl: z.string().optional(),
      winterDealsUrl: z.string().optional(),
      babyBoySetUrl: z.string().optional(),
      newbornComboUrl: z.string().optional(),
      retailStoreUrl: z.string().optional(),
      newArrivalsUrl: z.string().optional(),
      letsPlayUrl: z.string().optional(),
      seasonalLookbookUrl: z.string().optional(),
    })
    .optional(),
});

adminRouter.get("/settings", async (_req, res, next) => {
  try {
    const config = await getSiteConfig();
    res.json({ ok: true, data: config });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/settings", async (req, res, next) => {
  try {
    const body = settingsSchema.parse(req.body);
    const current = await getSiteConfig();
    const nextMedia = {
      ...DEFAULT_SITE_MEDIA,
      ...current.media,
      ...(body.media || {}),
    };
    const updated = await SiteConfig.findByIdAndUpdate(
      "main",
      {
        $set: {
          showOutOfStockProducts:
            body.showOutOfStockProducts ?? current.showOutOfStockProducts,
          media: nextMedia,
        },
      },
      { upsert: true, new: true }
    ).lean();
    res.json({ ok: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// ---------- Categories ----------
const categorySchema = z.object({
  name: z.string().min(1).max(80),
  nameBn: z.string().max(80).optional(),
  slug: z.string().optional(),
  parentId: z.string().nullable().optional(),
  imagePublicId: z.string().optional(),
  imageUrl: z.string().optional(),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

adminRouter.get("/categories", async (_req, res, next) => {
  try {
    const cats = await Category.find().sort({ sortOrder: 1, name: 1 }).lean();
    res.json({ ok: true, data: cats });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/categories", async (req, res, next) => {
  try {
    const body = categorySchema.parse(req.body);
    const slug = slugify(body.slug || body.name);
    const cat = await Category.create({ ...body, slug, parentId: body.parentId || null });
    res.status(201).json({ ok: true, data: cat });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/categories/:id", async (req, res, next) => {
  try {
    const body = categorySchema.partial().parse(req.body);
    const existing = await Category.findById(req.params.id);
    if (!existing) throw new AppError(404, "Category not found");
    if (body.imagePublicId && existing.imagePublicId && body.imagePublicId !== existing.imagePublicId) {
      await destroyCloudinaryAsset(existing.imagePublicId);
    }
    const update = { ...body };
    if (body.name && !body.slug) update.slug = slugify(body.name);
    Object.assign(existing, update);
    await existing.save();
    res.json({ ok: true, data: existing });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/categories/:id", async (req, res, next) => {
  try {
    const hasProducts = await Product.exists({
      $or: [{ categoryId: req.params.id }, { subCategoryId: req.params.id }],
    });
    if (hasProducts) {
      throw new AppError(409, "Cannot delete category that still has products assigned");
    }
    await Category.findByIdAndDelete(req.params.id);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ---------- Products, Discounts & Barcodes ----------
const productSchema = z.object({
  title: z.string().min(2).max(160),
  titleBn: z.string().max(180).optional(),
  slug: z.string().optional(),
  brand: z.string().max(80).optional(),
  categoryId: z.string().min(1),
  subCategoryId: z.string().nullable().optional(),
  description: z.string().optional(),
  shippingInfo: z.string().optional(),
  tags: z.array(z.string()).default([]),
  isFeatured: z.boolean().default(false),
  isDeal: z.boolean().default(false),
  isActive: z.boolean().default(true),
  images: z
    .array(
      z.object({
        publicId: z.string().min(1),
        url: z.string().min(1),
        alt: z.string().optional(),
        color: z.string().optional(),
      })
    )
    .default([]),
  variants: z
    .array(
      z.object({
        sku: z.string().min(1),
        barcode: z.string().optional(),
        color: z.string().optional(),
        colorHex: z.string().optional(),
        size: z.string().optional(),
        costPrice: z.number().min(0),
        regularPrice: z.number().min(0),
        salePrice: z.number().min(0).nullable().optional(),
        stock: z.number().int().min(0),
      })
    )
    .min(1),
});

adminRouter.get("/products", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const categoryId = String(req.query.categoryId || "").trim();
    const stockFilter = String(req.query.stock || "").trim();
    const filter: Record<string, unknown> = {};
    if (categoryId) {
      filter.$or = [{ categoryId }, { subCategoryId: categoryId }];
    }
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const textOr = [
        { title: regex },
        { "variants.sku": regex },
        { "variants.barcode": regex },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or as Record<string, unknown>[] }, { $or: textOr }];
        delete filter.$or;
      } else {
        filter.$or = textOr;
      }
    }
    if (stockFilter === "out") {
      filter.variants = { $not: { $elemMatch: { stock: { $gt: 0 } } } };
    } else if (stockFilter === "in") {
      filter.variants = { $elemMatch: { stock: { $gt: 0 } } };
    } else if (stockFilter === "low") {
      filter.variants = { $elemMatch: { stock: { $lte: 5 } } };
    }

    const products = await Product.find(filter)
      .populate("categoryId", "name slug")
      .populate("subCategoryId", "name slug")
      .sort({ updatedAt: -1 })
      .lean();

    res.json({ ok: true, data: products });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/products", async (req, res, next) => {
  try {
    const body = productSchema.parse(req.body);
    let baseSlug = slugify(body.slug || body.title);
    if (!baseSlug) baseSlug = `product-${Date.now()}`;
    const existsSlug = await Product.exists({ slug: baseSlug });
    const slug = existsSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

    const variants = [];
    for (const v of body.variants) {
      variants.push({
        ...v,
        sku: v.sku.trim().toUpperCase(),
        salePrice: v.salePrice ?? undefined,
        barcode: v.barcode?.trim() || (await nextBarcode()),
      });
    }

    const product = await Product.create({
      ...body,
      slug,
      subCategoryId: body.subCategoryId || null,
      variants,
    });
    res.status(201).json({ ok: true, data: product });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/products/:id", async (req, res, next) => {
  try {
    const body = productSchema.partial().parse(req.body);
    const existing = await Product.findById(req.params.id);
    if (!existing) throw new AppError(404, "Product not found");

    if (body.images) {
      const nextIds = new Set(body.images.map((img) => img.publicId));
      const removed = existing.images.filter((img: { publicId: string }) => !nextIds.has(img.publicId));
      await Promise.all(removed.map((img: { publicId: string }) => destroyCloudinaryAsset(img.publicId)));
    }

    const variants = body.variants
      ? await Promise.all(
          body.variants.map(async (v) => ({
            ...v,
            sku: v.sku.trim().toUpperCase(),
            salePrice: v.salePrice ?? undefined,
            barcode: v.barcode?.trim() || (await nextBarcode()),
          }))
        )
      : undefined;

    Object.assign(existing, {
      ...body,
      ...(variants ? { variants } : {}),
    });
    await existing.save();

    res.json({ ok: true, data: existing });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/products/:id", async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) throw new AppError(404, "Product not found");

    await Promise.all(
      product.images.map((img: { publicId: string }) => destroyCloudinaryAsset(img.publicId))
    );
    await product.deleteOne();
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/products/bulk-discount", async (req, res, next) => {
  try {
    const { categoryId, discountPercent, clearDiscount } = z
      .object({
        categoryId: z.string().optional(),
        discountPercent: z.number().min(0).max(90).default(0),
        clearDiscount: z.boolean().default(false),
      })
      .parse(req.body);

    const filter: Record<string, unknown> = {};
    if (categoryId) filter.$or = [{ categoryId }, { subCategoryId: categoryId }];

    const products = await Product.find(filter);
    for (const prod of products) {
      for (const v of prod.variants) {
        if (clearDiscount || discountPercent === 0) {
          v.salePrice = undefined;
        } else {
          v.salePrice = Math.max(1, Math.round(v.regularPrice * (1 - discountPercent / 100)));
        }
      }
      prod.isDeal = !clearDiscount && discountPercent > 0;
      await prod.save();
    }
    res.json({ ok: true, data: { updatedProducts: products.length } });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/products/generate-barcode", async (_req, res, next) => {
  try {
    const barcode = await nextBarcode();
    res.json({ ok: true, data: { barcode } });
  } catch (err) {
    next(err);
  }
});

// ---------- Coupons ----------
adminRouter.get("/coupons", async (_req, res, next) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 }).lean();
    res.json({ ok: true, data: coupons });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/coupons", async (req, res, next) => {
  try {
    const body = z
      .object({
        code: z.string().min(2).max(30),
        type: z.enum(["percent", "flat"]),
        value: z.number().min(1),
        minOrder: z.number().min(0).default(0),
        maxDiscount: z.number().min(0).optional(),
        expiresAt: z.string().optional(),
      })
      .parse(req.body);

    const coupon = await Coupon.create({
      ...body,
      code: body.code.trim().toUpperCase(),
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
    });
    res.status(201).json({ ok: true, data: coupon });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/coupons/:id", async (req, res, next) => {
  try {
    await Coupon.findByIdAndDelete(req.params.id);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ---------- Sales History (POS + Online + WhatsApp) ----------
adminRouter.get("/sales", async (req, res, next) => {
  try {
    const channel = String(req.query.channel || "").trim();
    const status = String(req.query.status || "").trim();
    const q = String(req.query.q || "").trim();
    const from = req.query.from ? new Date(String(req.query.from)) : null;
    const to = req.query.to ? new Date(String(req.query.to)) : null;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));

    const filter: Record<string, unknown> = {};
    if (channel && ["pos", "online", "whatsapp"].includes(channel)) filter.channel = channel;
    if (status) filter.status = status;
    if (from || to) {
      const range: Record<string, Date> = {};
      if (from && !Number.isNaN(from.getTime())) range.$gte = from;
      if (to && !Number.isNaN(to.getTime())) range.$lte = to;
      if (Object.keys(range).length) filter.createdAt = range;
    }
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [
        { invoiceNo: regex },
        { "customerSnapshot.name": regex },
        { "customerSnapshot.phone": regex },
      ];
    }

    const [sales, total] = await Promise.all([
      Sale.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Sale.countDocuments(filter),
    ]);

    res.json({
      ok: true,
      data: sales,
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/sales/:id/status", async (req, res, next) => {
  try {
    const { status, deliveryFee, notes } = z
      .object({
        status: z.enum([
          "pending",
          "confirmed",
          "packed",
          "shipped",
          "delivered",
          "completed",
          "cancelled",
          "returned",
        ]),
        deliveryFee: z.number().min(0).optional(),
        notes: z.string().max(400).optional(),
      })
      .parse(req.body);

    const updated = await withTransaction(async (session) => {
      const sale = await Sale.findById(req.params.id).session(session ?? null);
      if (!sale) throw new AppError(404, "Sale record not found");

      const prevStatus = sale.status;
      const deductedStates = new Set(["confirmed", "packed", "shipped", "delivered", "completed"]);

      // WhatsApp leads start as pending without stock deduction; deduct when confirmed/completed
      if (sale.channel === "whatsapp" && prevStatus === "pending" && deductedStates.has(status)) {
        await deductVariantStock(
          sale.items.map((i: { productId: unknown; sku: string; qty: number }) => ({
            productId: String(i.productId),
            sku: i.sku,
            qty: i.qty,
          })),
          session
        );
      }

      // If cancelling or returning an order that already deducted stock, restore stock cleanly
      const wasDeducted =
        sale.channel !== "whatsapp"
          ? prevStatus !== "cancelled" && prevStatus !== "returned"
          : deductedStates.has(prevStatus);

      if (wasDeducted && (status === "cancelled" || status === "returned")) {
        await restoreVariantStock(sale.items, session);
      }

      if (deliveryFee !== undefined) {
        sale.deliveryFee = deliveryFee;
        sale.grandTotal = Math.max(0, Math.round(sale.subtotal - sale.discountAmount + deliveryFee));
      }
      if (status === "completed" || status === "delivered") {
        sale.payments.paidTotal = sale.grandTotal;
        sale.payments.dueAmount = 0;
      }
      if (notes !== undefined) sale.notes = notes;
      sale.status = status;
      await sale.save({ session: session ?? undefined });
      return sale;
    });

    res.json({ ok: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// ---------- Total & Category-Wise Valuation ----------
async function computeValuation() {
  const [categories, products] = await Promise.all([
    Category.find().lean(),
    Product.find({ isActive: true }).lean(),
  ]);
  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));
  const buckets = new Map<
    string,
    {
      categoryId: string;
      categoryName: string;
      skuCount: number;
      totalUnits: number;
      costValuation: number;
      retailValuation: number;
      potentialProfit: number;
    }
  >();

  let totalCostValuation = 0;
  let totalRetailValuation = 0;
  let totalUnits = 0;
  let totalSkus = 0;
  const lowStockItems: Array<{
    productId: string;
    title: string;
    sku: string;
    color?: string;
    size?: string;
    stock: number;
  }> = [];

  for (const prod of products) {
    const catId = prod.categoryId.toString();
    const catName = catMap.get(catId)?.name || "Uncategorized";
    const bucket = buckets.get(catId) || {
      categoryId: catId,
      categoryName: catName,
      skuCount: 0,
      totalUnits: 0,
      costValuation: 0,
      retailValuation: 0,
      potentialProfit: 0,
    };

    for (const v of prod.variants) {
      const effectivePrice =
        v.salePrice !== undefined && v.salePrice !== null && v.salePrice < v.regularPrice
          ? v.salePrice
          : v.regularPrice;
      const costVal = roundMoney(v.stock * v.costPrice);
      const retailVal = roundMoney(v.stock * effectivePrice);

      totalSkus += 1;
      totalUnits += v.stock;
      totalCostValuation = roundMoney(totalCostValuation + costVal);
      totalRetailValuation = roundMoney(totalRetailValuation + retailVal);

      bucket.skuCount += 1;
      bucket.totalUnits += v.stock;
      bucket.costValuation = roundMoney(bucket.costValuation + costVal);
      bucket.retailValuation = roundMoney(bucket.retailValuation + retailVal);
      bucket.potentialProfit = roundMoney(bucket.retailValuation - bucket.costValuation);

      if (v.stock <= 5) {
        lowStockItems.push({
          productId: prod._id.toString(),
          title: prod.title,
          sku: v.sku,
          color: v.color,
          size: v.size,
          stock: v.stock,
        });
      }
    }
    buckets.set(catId, bucket);
  }

  const potentialProfit = roundMoney(totalRetailValuation - totalCostValuation);
  const marginPercent =
    totalRetailValuation > 0
      ? Math.round((potentialProfit / totalRetailValuation) * 1000) / 10
      : 0;

  return {
    summary: {
      totalProducts: products.length,
      totalSkus,
      totalUnits,
      totalCostValuation,
      totalRetailValuation,
      potentialProfit,
      marginPercent,
      lowStockCount: lowStockItems.length,
    },
    byCategory: [...buckets.values()].sort((a, b) => b.retailValuation - a.retailValuation),
    lowStockItems: lowStockItems.sort((a, b) => a.stock - b.stock).slice(0, 25),
  };
}

adminRouter.get("/valuation", async (_req, res, next) => {
  try {
    const data = await computeValuation();
    res.json({ ok: true, data });
  } catch (err) {
    next(err);
  }
});

// ---------- Excel Downloads ----------
adminRouter.get("/export/products", async (_req, res, next) => {
  try {
    const [products, categories] = await Promise.all([
      Product.find().sort({ createdAt: -1 }).lean(),
      Category.find().lean(),
    ]);
    const wb = await buildProductsWorkbook(
      products,
      categories,
      process.env.STOREFRONT_URL || "https://babyzeebd.com"
    );
    const filename = `babyzee-products-valuation-${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/export/sales", async (_req, res, next) => {
  try {
    const sales = await Sale.find().sort({ createdAt: -1 }).limit(5000).lean();
    const wb = await buildSalesWorkbook(sales);
    const filename = `babyzee-sales-${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

// ---------- Accounting, Expenses, Dues & Graphs Analytics ----------
adminRouter.get("/expenses", async (_req, res, next) => {
  try {
    const expenses = await Expense.find().sort({ date: -1 }).limit(200).lean();
    res.json({ ok: true, data: expenses });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/expenses", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().min(2).max(120),
        category: z.enum([
          "rent",
          "salary",
          "courier",
          "packaging",
          "marketing",
          "inventory_purchase",
          "utility",
          "other",
        ]),
        amount: z.number().min(0.01),
        paymentMethod: z.enum(["cash", "bkash", "nagad", "card"]).default("cash"),
        date: z.string().optional(),
        note: z.string().max(300).optional(),
      })
      .parse(req.body);

    const expense = await Expense.create({
      ...body,
      date: body.date ? new Date(body.date) : new Date(),
      createdBy: req.user!.userId,
    });
    res.status(201).json({ ok: true, data: expense });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/expenses/:id", async (req, res, next) => {
  try {
    await Expense.findByIdAndDelete(req.params.id);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/customers/dues", async (_req, res, next) => {
  try {
    const customers = await User.find({ dueBalance: { $gt: 0 } })
      .sort({ dueBalance: -1 })
      .select("name phone email dueBalance")
      .lean();
    res.json({ ok: true, data: customers });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/customers/:id/collect-due", async (req: AuthedRequest, res, next) => {
  try {
    const { amount, paymentMethod } = z
      .object({
        amount: z.number().min(1),
        paymentMethod: z.enum(["cash", "bkash", "nagad", "card"]).default("cash"),
      })
      .parse(req.body);

    const customer = await User.findById(req.params.id);
    if (!customer) throw new AppError(404, "Customer not found");
    const payAmt = Math.min(customer.dueBalance, roundMoney(amount));
    if (payAmt <= 0) throw new AppError(400, "Customer has no due balance");

    customer.dueBalance = roundMoney(customer.dueBalance - payAmt);
    await customer.save();

    // Record collection in Shift if one is open
    const shift = await Shift.findOne({ status: "open" });
    if (shift) {
      shift.totals[paymentMethod] = roundMoney(shift.totals[paymentMethod] + payAmt);
      shift.totals.dueCollected = roundMoney(shift.totals.dueCollected + payAmt);
      await shift.save();
    }

    res.json({ ok: true, data: { customer, collected: payAmt } });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/analytics", async (req, res, next) => {
  try {
    const now = new Date();
    const startOfToday = startOfDhakaDay(now);
    const thirtyDaysAgo = new Date(startOfToday.getTime() - 29 * 86400000);

    const rangeParam = String(req.query.range || "month");
    const fromParam = String(req.query.from || "");
    const toParam = String(req.query.to || "");

    let rangeStart = startOfToday;
    let rangeEnd = new Date(startOfToday.getTime() + 86400000 - 1);

    if (rangeParam === "yesterday") {
      rangeStart = new Date(startOfToday.getTime() - 86400000);
      rangeEnd = new Date(startOfToday.getTime() - 1);
    } else if (rangeParam === "week") {
      rangeStart = new Date(startOfToday.getTime() - 6 * 86400000);
    } else if (rangeParam === "month") {
      const todayKey = toDhakaDateKey(now);
      const monthStartStr = `${todayKey.slice(0, 7)}-01T00:00:00+06:00`;
      rangeStart = new Date(monthStartStr);
    } else if (rangeParam === "custom" && fromParam) {
      rangeStart = new Date(`${fromParam}T00:00:00+06:00`);
      rangeEnd = toParam
        ? new Date(`${toParam}T23:59:59.999+06:00`)
        : new Date(rangeStart.getTime() + 86400000 - 1);
    }

    const queryStart = rangeStart < thirtyDaysAgo ? rangeStart : thirtyDaysAgo;

    const [valuation, activeShift, sales30d, expenses30d, pendingCounts, totalDuesAgg] =
      await Promise.all([
        computeValuation(),
        Shift.findOne({ status: "open" }).lean(),
        Sale.find({
          createdAt: { $gte: queryStart },
          status: { $nin: ["cancelled", "returned"] },
        })
          .select("channel status grandTotal deliveryFee payments profitSnapshot items createdAt")
          .lean(),
        Expense.find({ date: { $gte: thirtyDaysAgo } }).lean(),
        Sale.aggregate([
          { $match: { status: "pending", channel: { $in: ["online", "whatsapp"] } } },
          { $group: { _id: "$channel", count: { $sum: 1 } } },
        ]),
        User.aggregate([
          { $match: { dueBalance: { $gt: 0 } } },
          { $group: { _id: null, totalDue: { $sum: "$dueBalance" } } },
        ]),
      ]);

    const dayMap = new Map<
      string,
      {
        date: string;
        revenue: number;
        profit: number;
        pos: number;
        online: number;
        whatsapp: number;
      }
    >();
    for (let i = 0; i < 30; i++) {
      const d = toDhakaDateKey(new Date(thirtyDaysAgo.getTime() + i * 86400000));
      dayMap.set(d, { date: d, revenue: 0, profit: 0, pos: 0, online: 0, whatsapp: 0 });
    }

    const rangeDays = Math.max(
      1,
      Math.round((rangeEnd.getTime() - rangeStart.getTime() + 1) / 86400000)
    );
    const isHourly = rangeParam === "today" || rangeParam === "yesterday" || rangeDays <= 1;

    const rangeHourlyMap = Array.from({ length: 24 }, (_, h) => ({
      label: String(h).padStart(2, "0"),
      revenue: 0,
      cost: 0,
      profit: 0,
    }));

    const rangeDailyMap = new Map<
      string,
      { label: string; revenue: number; cost: number; profit: number }
    >();
    if (!isHourly) {
      const cappedDays = Math.min(rangeDays, 90);
      for (let i = 0; i < cappedDays; i++) {
        const key = toDhakaDateKey(new Date(rangeStart.getTime() + i * 86400000));
        rangeDailyMap.set(key, { label: key.slice(5), revenue: 0, cost: 0, profit: 0 });
      }
    }

    let rangeRevenue = 0;
    let rangeCost = 0;
    let rangeProfit = 0;
    const rangePayments = { cash: 0, bkash: 0, nagad: 0, card: 0 };

    let todaySales = 0;
    let todayProfit = 0;
    let todayOrders = 0;
    let todayPos = 0;
    let todayOnline = 0;
    let todayWhatsapp = 0;
    let revenue30d = 0;
    let grossProfit30d = 0;
    let cogs30d = 0;

    const paymentTotals = { cash: 0, bkash: 0, nagad: 0, card: 0, cod: 0, due: 0 };
    const hourlyBuckets = Array.from({ length: 24 }, (_, h) => ({
      hour: `${String(h).padStart(2, "0")}:00`,
      sales: 0,
      orders: 0,
    }));
    const productStats = new Map<string, { title: string; qty: number; revenue: number }>();

    for (const s of sales30d) {
      // Exclude unconfirmed WhatsApp link clicks from recognized revenue until confirmed/completed
      const isRecognized = s.channel !== "whatsapp" || s.status !== "pending";
      const created = new Date(s.createdAt);
      const dayKey = toDhakaDateKey(created);
      const dayRow = dayMap.get(dayKey);

      if (isRecognized) {
        const rev = s.grandTotal;
        const prof = s.profitSnapshot?.grossProfit || 0;
        const cost = s.profitSnapshot?.totalCost || 0;

        if (created >= thirtyDaysAgo) {
          revenue30d = roundMoney(revenue30d + rev);
          grossProfit30d = roundMoney(grossProfit30d + prof);
          cogs30d = roundMoney(cogs30d + cost);
        }

        if (created >= rangeStart && created <= rangeEnd) {
          rangeRevenue = roundMoney(rangeRevenue + rev);
          rangeCost = roundMoney(rangeCost + cost);
          rangeProfit = roundMoney(rangeProfit + prof);
          rangePayments.cash = roundMoney(rangePayments.cash + (s.payments?.cash || 0));
          rangePayments.bkash = roundMoney(rangePayments.bkash + (s.payments?.bkash || 0));
          rangePayments.nagad = roundMoney(rangePayments.nagad + (s.payments?.nagad || 0));
          rangePayments.card = roundMoney(rangePayments.card + (s.payments?.card || 0));

          if (isHourly) {
            const hr = getDhakaHour(created);
            rangeHourlyMap[hr].revenue = roundMoney(rangeHourlyMap[hr].revenue + rev);
            rangeHourlyMap[hr].cost = roundMoney(rangeHourlyMap[hr].cost + cost);
            rangeHourlyMap[hr].profit = roundMoney(rangeHourlyMap[hr].profit + prof);
          } else {
            const rRow = rangeDailyMap.get(dayKey);
            if (rRow) {
              rRow.revenue = roundMoney(rRow.revenue + rev);
              rRow.cost = roundMoney(rRow.cost + cost);
              rRow.profit = roundMoney(rRow.profit + prof);
            }
          }
        }

        if (created >= startOfToday) {
          todaySales = roundMoney(todaySales + rev);
          todayProfit = roundMoney(todayProfit + prof);
          todayOrders += 1;
          if (s.channel === "pos") todayPos = roundMoney(todayPos + rev);
          else if (s.channel === "online") todayOnline = roundMoney(todayOnline + rev);
          else if (s.channel === "whatsapp") todayWhatsapp = roundMoney(todayWhatsapp + rev);
        }

        if (dayRow) {
          dayRow.revenue = roundMoney(dayRow.revenue + rev);
          dayRow.profit = roundMoney(dayRow.profit + prof);
          dayRow[s.channel] = roundMoney(dayRow[s.channel] + rev);
        }

        if (created >= thirtyDaysAgo) {
          paymentTotals.cash = roundMoney(paymentTotals.cash + (s.payments?.cash || 0));
          paymentTotals.bkash = roundMoney(paymentTotals.bkash + (s.payments?.bkash || 0));
          paymentTotals.nagad = roundMoney(paymentTotals.nagad + (s.payments?.nagad || 0));
          paymentTotals.card = roundMoney(paymentTotals.card + (s.payments?.card || 0));
          paymentTotals.cod = roundMoney(paymentTotals.cod + (s.payments?.cod || 0));
          paymentTotals.due = roundMoney(paymentTotals.due + (s.payments?.dueAmount || 0));

          const hr = getDhakaHour(created);
          hourlyBuckets[hr].sales = roundMoney(hourlyBuckets[hr].sales + rev);
          hourlyBuckets[hr].orders += 1;

          for (const item of s.items) {
            const p = productStats.get(item.sku) || { title: item.title, qty: 0, revenue: 0 };
            p.qty += item.qty;
            p.revenue = roundMoney(p.revenue + item.lineTotal);
            productStats.set(item.sku, p);
          }
        }
      }
    }

    const totalCollectedRange = roundMoney(
      rangePayments.cash + rangePayments.bkash + rangePayments.nagad + rangePayments.card
    );

    const totalExpenses30d = roundMoney(expenses30d.reduce((acc, e) => acc + e.amount, 0));
    const netProfit30d = roundMoney(grossProfit30d - totalExpenses30d);

    const pendingOnline = pendingCounts.find((x) => x._id === "online")?.count || 0;
    const pendingWhatsapp = pendingCounts.find((x) => x._id === "whatsapp")?.count || 0;

    res.json({
      ok: true,
      data: {
        rangeReport: {
          range: rangeParam,
          from: toDhakaDateKey(rangeStart),
          to: toDhakaDateKey(rangeEnd),
          isHourly,
          salesRevenue: rangeRevenue,
          purchaseCost: rangeCost,
          grossProfit: rangeProfit,
          series: isHourly ? rangeHourlyMap : [...rangeDailyMap.values()],
          payments: {
            ...rangePayments,
            totalCollected: totalCollectedRange,
          },
        },
        kpis: {
          todaySales,
          todayProfit,
          todayOrders,
          todayPos,
          todayOnline,
          todayWhatsapp,
          revenue30d,
          cogs30d,
          grossProfit30d,
          expenses30d: totalExpenses30d,
          netProfit30d,
          pendingOnline,
          pendingWhatsapp,
          outstandingCustomerDue: totalDuesAgg[0]?.totalDue || 0,
          activeShiftCash: activeShift
            ? roundMoney(activeShift.openingFloat + activeShift.totals.cash)
            : 0,
          activeShiftOpen: Boolean(activeShift),
          valuation: valuation.summary,
        },
        graphs: {
          dailyTrend: [...dayMap.values()],
          paymentSplit: [
            { name: "Cash", value: paymentTotals.cash },
            { name: "bKash", value: paymentTotals.bkash },
            { name: "Nagad", value: paymentTotals.nagad },
            { name: "Card", value: paymentTotals.card },
            { name: "COD", value: paymentTotals.cod },
            { name: "Due", value: paymentTotals.due },
          ].filter((x) => x.value > 0),
          categoryValuation: valuation.byCategory,
          hourlyTraffic: hourlyBuckets.filter((h, idx) => idx >= 9 && idx <= 22 || h.orders > 0),
          topProducts: [...productStats.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8),
        },
        lowStockItems: valuation.lowStockItems,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ==================== CUSTOMER & USER MANAGEMENT ====================
adminRouter.get("/users", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const filter: Record<string, unknown> = {};
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { phone: { $regex: q, $options: "i" } },
        { email: { $regex: q, $options: "i" } },
      ];
    }

    const [users, salesAgg] = await Promise.all([
      User.find(filter).select("-passwordHash").sort({ createdAt: -1 }).lean(),
      Sale.aggregate([
        { $match: { customerId: { $ne: null }, status: { $nin: ["cancelled", "returned"] } } },
        {
          $group: {
            _id: "$customerId",
            orderCount: { $sum: 1 },
            totalSpent: { $sum: "$grandTotal" },
          },
        },
      ]),
    ]);

    const statsMap = new Map<string, { orderCount: number; totalSpent: number }>();
    for (const s of salesAgg) {
      if (s._id) {
        statsMap.set(s._id.toString(), {
          orderCount: Number(s.orderCount || 0),
          totalSpent: roundMoney(Number(s.totalSpent || 0)),
        });
      }
    }

    const data = users.map((u) => {
      const st = statsMap.get(u._id.toString()) || { orderCount: 0, totalSpent: 0 };
      return {
        ...u,
        orderCount: st.orderCount,
        totalSpent: st.totalSpent,
      };
    });

    res.json({ ok: true, data });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/users/:id/history", async (req, res, next) => {
  try {
    const targetUser = await User.findById(req.params.id).select("-passwordHash").lean();
    if (!targetUser) throw new AppError(404, "User not found");

    const orConds: Record<string, unknown>[] = [{ customerId: targetUser._id }];
    if (targetUser.phone) {
      orConds.push({ "customerSnapshot.phone": targetUser.phone });
    }

    const sales = await Sale.find({ $or: orConds })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({ ok: true, data: { user: targetUser, sales } });
  } catch (err) {
    next(err);
  }
});

adminRouter.post("/users", async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      phone: z.string().min(10).max(20).optional().or(z.literal("")),
      email: z.string().email().optional().or(z.literal("")),
      password: z.string().min(6).max(100),
      role: z.enum(["customer", "admin"]).default("customer"),
    });
    const body = schema.parse(req.body);
    const normalizedPhone = body.phone ? normalizeBdPhone(body.phone) : undefined;
    const cleanEmail = body.email ? body.email.trim().toLowerCase() : undefined;
    if (!normalizedPhone && !cleanEmail) {
      throw new AppError(400, "Provide at least a phone number or email");
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const created = await User.create({
      name: body.name.trim(),
      phone: normalizedPhone,
      email: cleanEmail,
      passwordHash,
      role: body.role,
    });

    const userObj = created.toObject();
    delete (userObj as { passwordHash?: string }).passwordHash;
    res.status(201).json({ ok: true, data: userObj });
  } catch (err) {
    next(err);
  }
});

adminRouter.delete("/users/:id", async (req: AuthedRequest, res, next) => {
  try {
    if (req.user?.userId === req.params.id) {
      throw new AppError(400, "You cannot delete your own admin account");
    }
    const deleted = await User.findByIdAndDelete(req.params.id).lean();
    if (!deleted) throw new AppError(404, "User not found");
    res.json({ ok: true, data: { deletedId: req.params.id } });
  } catch (err) {
    next(err);
  }
});
