import { Router } from "express";
import { z } from "zod";
import { Category, Coupon, HeroBanner, Product } from "../models.js";
import { AppError, calculateDiscount } from "../db.js";

export const catalogRouter = Router();

catalogRouter.get("/categories", async (_req, res, next) => {
  try {
    const categories = await Category.find({ isActive: true })
      .sort({ sortOrder: 1, name: 1 })
      .lean();
    res.json({ ok: true, data: categories });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/home", async (_req, res, next) => {
  try {
    const [heroBanners, categories, deals, featured, latest, totalCount] = await Promise.all([
      HeroBanner.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean(),
      Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
      Product.find({ isActive: true, isDeal: true })
        .sort({ updatedAt: -1 })
        .limit(12)
        .select("title titleBn slug brand categoryId subCategoryId images variants isDeal isFeatured")
        .lean(),
      Product.find({ isActive: true })
        .sort({ isFeatured: -1, createdAt: -1 })
        .limit(24)
        .select("title titleBn slug brand categoryId subCategoryId images variants isDeal isFeatured")
        .lean(),
      Product.find({ isActive: true })
        .sort({ createdAt: -1 })
        .limit(12)
        .select("title titleBn slug brand categoryId subCategoryId images variants isDeal isFeatured")
        .lean(),
      Product.countDocuments({ isActive: true }),
    ]);

    res.json({
      ok: true,
      data: {
        heroBanners,
        categories,
        deals,
        featured,
        latest,
        totalCount,
        whatsappNumber: process.env.WHATSAPP_NUMBER || "8801719618153",
      },
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/products", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const categorySlug = String(req.query.category || "").trim().toLowerCase();
    const brand = String(req.query.brand || "").trim();
    const color = String(req.query.color || "").trim();
    const size = String(req.query.size || "").trim();
    const deal = req.query.deal === "true";
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const sort = String(req.query.sort || "newest");
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));

    const filter: Record<string, unknown> = { isActive: true };

    if (categorySlug) {
      const matchedCat = await Category.findOne({ slug: categorySlug }).lean();
      if (matchedCat) {
        const childIds = await Category.find({ parentId: matchedCat._id }).distinct("_id");
        const ids = [matchedCat._id, ...childIds];
        filter.$or = [{ categoryId: { $in: ids } }, { subCategoryId: { $in: ids } }];
      } else {
        filter._id = null; // empty set
      }
    }

    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const textOr = [
        { title: regex },
        { titleBn: regex },
        { brand: regex },
        { tags: regex },
        { "variants.sku": regex },
        { "variants.barcode": q },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or as Record<string, unknown>[] }, { $or: textOr }];
        delete filter.$or;
      } else {
        filter.$or = textOr;
      }
    }

    if (brand) filter.brand = new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    if (deal) filter.isDeal = true;

    const variantMatch: Record<string, unknown> = {};
    if (color) variantMatch.color = new RegExp(`^${color}$`, "i");
    if (size) variantMatch.size = new RegExp(`^${size}$`, "i");
    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceCond: Record<string, number> = {};
      if (minPrice !== undefined && !Number.isNaN(minPrice)) priceCond.$gte = minPrice;
      if (maxPrice !== undefined && !Number.isNaN(maxPrice)) priceCond.$lte = maxPrice;
      variantMatch.$or = [{ salePrice: priceCond }, { regularPrice: priceCond }];
    }
    if (Object.keys(variantMatch).length > 0) {
      filter.variants = { $elemMatch: variantMatch };
    }

    const sortStage: Record<string, 1 | -1> =
      sort === "price_asc"
        ? { "variants.0.regularPrice": 1 }
        : sort === "price_desc"
        ? { "variants.0.regularPrice": -1 }
        : sort === "featured"
        ? { isFeatured: -1, createdAt: -1 }
        : { createdAt: -1 };

    const [items, total, facets] = await Promise.all([
      Product.find(filter)
        .populate("categoryId", "name nameBn slug")
        .populate("subCategoryId", "name nameBn slug")
        .sort(sortStage)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
      Product.aggregate([
        { $match: { isActive: true } },
        { $unwind: "$variants" },
        {
          $group: {
            _id: null,
            brands: { $addToSet: "$brand" },
            colors: { $addToSet: "$variants.color" },
            sizes: { $addToSet: "$variants.size" },
            minPrice: { $min: { $ifNull: ["$variants.salePrice", "$variants.regularPrice"] } },
            maxPrice: { $max: "$variants.regularPrice" },
          },
        },
      ]),
    ]);

    const facetRow = facets[0] || { brands: [], colors: [], sizes: [], minPrice: 0, maxPrice: 10000 };

    res.json({
      ok: true,
      data: items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        facets: {
          brands: (facetRow.brands as string[]).filter(Boolean).sort(),
          colors: (facetRow.colors as string[]).filter(Boolean).sort(),
          sizes: (facetRow.sizes as string[]).filter(Boolean).sort(),
          minPrice: facetRow.minPrice ?? 0,
          maxPrice: facetRow.maxPrice ?? 10000,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/products/:slug", async (req, res, next) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug, isActive: true })
      .populate("categoryId", "name nameBn slug")
      .populate("subCategoryId", "name nameBn slug")
      .lean();
    if (!product) throw new AppError(404, "Product not found");

    const related = await Product.find({
      _id: { $ne: product._id },
      categoryId: product.categoryId,
      isActive: true,
    })
      .limit(4)
      .select("title titleBn slug brand images variants isDeal")
      .lean();

    res.json({
      ok: true,
      data: {
        product,
        related,
        whatsappNumber: process.env.WHATSAPP_NUMBER || "8801719618153",
      },
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.post("/coupons/validate", async (req, res, next) => {
  try {
    const { code, subtotal } = z
      .object({ code: z.string().min(1), subtotal: z.number().min(0) })
      .parse(req.body);

    const coupon = await Coupon.findOne({
      code: code.trim().toUpperCase(),
      isActive: true,
    }).lean();
    if (!coupon) throw new AppError(404, "Coupon code not found");
    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      throw new AppError(400, "Coupon has expired");
    }
    if (subtotal < coupon.minOrder) {
      throw new AppError(400, `Minimum order ৳${coupon.minOrder} required`);
    }

    const { discountAmount } = calculateDiscount(subtotal, coupon.type, coupon.value);
    const capped = coupon.maxDiscount ? Math.min(discountAmount, coupon.maxDiscount) : discountAmount;

    res.json({
      ok: true,
      data: {
        code: coupon.code,
        type: coupon.type,
        value: coupon.value,
        discountAmount: capped,
      },
    });
  } catch (err) {
    next(err);
  }
});
