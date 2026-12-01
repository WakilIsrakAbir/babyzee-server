import { Router } from "express";
import { z } from "zod";
import { Category, Coupon, HeroBanner, Product, Sale } from "../models.js";
import { AppError, calculateDiscount, getSiteConfig } from "../db.js";

export const catalogRouter = Router();

catalogRouter.get("/site-config", async (_req, res, next) => {
  try {
    const config = await getSiteConfig();
    res.json({ ok: true, data: config });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/categories", async (_req, res, next) => {
  try {
    const siteConfig = await getSiteConfig();
    const stockGuard: Record<string, unknown> = siteConfig.showOutOfStockProducts
      ? {}
      : { variants: { $elemMatch: { stock: { $gt: 0 } } } };

    const [categories, catCounts, subCounts] = await Promise.all([
      Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
      Product.aggregate([
        { $match: { isActive: true, ...stockGuard } },
        { $group: { _id: "$categoryId", count: { $sum: 1 } } },
      ]),
      Product.aggregate([
        { $match: { isActive: true, subCategoryId: { $ne: null }, ...stockGuard } },
        { $group: { _id: "$subCategoryId", count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map<string, number>();
    for (const row of [...catCounts, ...subCounts]) {
      if (row._id) {
        const key = row._id.toString();
        countMap.set(key, (countMap.get(key) || 0) + Number(row.count || 0));
      }
    }

    const enriched = categories.map((c) => ({
      ...c,
      productCount: countMap.get(c._id.toString()) || 0,
    }));

    res.set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    res.json({ ok: true, data: enriched });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/home", async (_req, res, next) => {
  try {
    const siteConfig = await getSiteConfig();
    const stockGuard: Record<string, unknown> = siteConfig.showOutOfStockProducts
      ? {}
      : { variants: { $elemMatch: { stock: { $gt: 0 } } } };

    const activeProductFilter = { isActive: true, ...stockGuard };
    const productSelect = "title slug brand categoryId subCategoryId images variants isDeal isFeatured";

    const [heroBanners, categories, deals, featured, latest, totalCount, bestSellerAgg] =
      await Promise.all([
        HeroBanner.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean(),
        Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
        Product.find({ ...activeProductFilter, isDeal: true })
          .sort({ updatedAt: -1 })
          .limit(12)
          .select(productSelect)
          .lean(),
        Product.find(activeProductFilter)
          .sort({ isFeatured: -1, createdAt: -1 })
          .limit(24)
          .select(productSelect)
          .lean(),
        Product.find(activeProductFilter)
          .sort({ createdAt: -1 })
          .limit(12)
          .select(productSelect)
          .lean(),
        Product.countDocuments(activeProductFilter),
        Sale.aggregate([
          {
            $match: {
              status: { $nin: ["cancelled", "returned"] },
              $or: [{ channel: { $ne: "whatsapp" } }, { status: { $ne: "pending" } }],
            },
          },
          { $unwind: "$items" },
          {
            $group: {
              _id: "$items.productId",
              soldCount: { $sum: "$items.qty" },
              revenue: { $sum: "$items.lineTotal" },
            },
          },
          { $sort: { soldCount: -1, revenue: -1 } },
          { $limit: 24 },
        ]),
      ]);

    const soldIds = bestSellerAgg.map((r) => r._id);
    const soldDocs = soldIds.length
      ? await Product.find({ _id: { $in: soldIds }, ...activeProductFilter })
          .select(productSelect)
          .lean()
      : [];
    const soldDocMap = new Map(soldDocs.map((p) => [p._id.toString(), p]));
    const bestSelling = bestSellerAgg
      .map((row) => {
        const prod = soldDocMap.get(String(row._id));
        return prod ? { ...prod, soldCount: Number(row.soldCount || 0) } : null;
      })
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .slice(0, 12);

    res.json({
      ok: true,
      data: {
        heroBanners,
        categories,
        deals,
        featured,
        latest,
        bestSelling,
        siteConfig,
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

    const siteConfig = await getSiteConfig();
    const visibleBase: Record<string, unknown> = { isActive: true };
    if (!siteConfig.showOutOfStockProducts) {
      visibleBase.variants = { $elemMatch: { stock: { $gt: 0 } } };
    }

    const baseContext: Record<string, unknown> = { ...visibleBase };
    const andClauses: Record<string, unknown>[] = [];
    if (!siteConfig.showOutOfStockProducts) {
      andClauses.push({ variants: { $elemMatch: { stock: { $gt: 0 } } } });
      delete baseContext.variants;
    }

    if (categorySlug) {
      const matchedCat = await Category.findOne({ slug: categorySlug }).lean();
      if (matchedCat) {
        const childIds = await Category.find({ parentId: matchedCat._id }).distinct("_id");
        const ids = [matchedCat._id, ...childIds];
        andClauses.push({ $or: [{ categoryId: { $in: ids } }, { subCategoryId: { $in: ids } }] });
      } else {
        andClauses.push({ _id: null });
      }
    }

    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      andClauses.push({
        $or: [
          { title: regex },
          { brand: regex },
          { tags: regex },
          { "variants.sku": regex },
          { "variants.barcode": q },
        ],
      });
    }

    if (andClauses.length > 0) {
      baseContext.$and = andClauses;
    }

    const filter: Record<string, unknown> = {
      isActive: true,
      $and: [...andClauses],
    };

    if (brand) filter.brand = new RegExp(`^${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    if (deal) filter.isDeal = true;

    const variantMatch: Record<string, unknown> = {};
    if (!siteConfig.showOutOfStockProducts) {
      variantMatch.stock = { $gt: 0 };
    }
    if (color) variantMatch.color = new RegExp(`^${color.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    if (size) variantMatch.size = new RegExp(`^${size.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceCond: Record<string, number> = {};
      if (minPrice !== undefined && !Number.isNaN(minPrice)) priceCond.$gte = minPrice;
      if (maxPrice !== undefined && !Number.isNaN(maxPrice)) priceCond.$lte = maxPrice;
      variantMatch.$or = [
        { $and: [{ salePrice: { $type: "number" } }, { salePrice: priceCond }] },
        {
          $and: [
            { $or: [{ salePrice: null }, { salePrice: { $exists: false } }] },
            { regularPrice: priceCond },
          ],
        },
      ];
    }
    if (Object.keys(variantMatch).length > 0) {
      (filter.$and as Record<string, unknown>[]).push({ variants: { $elemMatch: variantMatch } });
    }
    if ((filter.$and as Record<string, unknown>[]).length === 0) {
      delete filter.$and;
    }

    const sortStage: Record<string, 1 | -1> =
      sort === "price_asc"
        ? { "variants.0.regularPrice": 1 }
        : sort === "price_desc"
        ? { "variants.0.regularPrice": -1 }
        : sort === "featured"
        ? { isFeatured: -1, createdAt: -1 }
        : { createdAt: -1 };

    const variantUnwindMatch = siteConfig.showOutOfStockProducts
      ? {}
      : { "variants.stock": { $gt: 0 } };

    const [items, total, facets, activeCategoryAgg, soldRankAgg] = await Promise.all([
      sort === "best_selling"
        ? Product.find(filter)
            .populate("categoryId", "name slug")
            .populate("subCategoryId", "name slug")
            .lean()
        : Product.find(filter)
            .populate("categoryId", "name slug")
            .populate("subCategoryId", "name slug")
            .sort(sortStage)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
      Product.countDocuments(filter),
      Product.aggregate([
        { $match: baseContext },
        { $unwind: "$variants" },
        ...(Object.keys(variantUnwindMatch).length ? [{ $match: variantUnwindMatch }] : []),
        {
          $group: {
            _id: null,
            brands: { $addToSet: "$brand" },
            colors: { $addToSet: "$variants.color" },
            sizes: { $addToSet: "$variants.size" },
            dealsCount: { $sum: { $cond: ["$isDeal", 1, 0] } },
            minPrice: { $min: { $ifNull: ["$variants.salePrice", "$variants.regularPrice"] } },
            maxPrice: { $max: "$variants.regularPrice" },
          },
        },
      ]),
      Product.aggregate([
        { $match: visibleBase },
        {
          $group: {
            _id: null,
            catIds: { $addToSet: "$categoryId" },
            subCatIds: { $addToSet: "$subCategoryId" },
          },
        },
      ]),
      sort === "best_selling"
        ? Sale.aggregate([
            {
              $match: {
                status: { $nin: ["cancelled", "returned"] },
                $or: [{ channel: { $ne: "whatsapp" } }, { status: { $ne: "pending" } }],
              },
            },
            { $unwind: "$items" },
            { $group: { _id: "$items.productId", soldQty: { $sum: "$items.qty" } } },
          ])
        : Promise.resolve([]),
    ]);

    let finalItems = items;
    if (sort === "best_selling") {
      const soldMap = new Map(soldRankAgg.map((r) => [String(r._id), Number(r.soldQty || 0)]));
      finalItems = [...items]
        .map((p) => ({ ...p, soldCount: soldMap.get(p._id.toString()) || 0 }))
        .sort((a, b) => (b.soldCount || 0) - (a.soldCount || 0))
        .slice((page - 1) * limit, page * limit);
    }

    const facetRow = facets[0] || {
      brands: [],
      colors: [],
      sizes: [],
      dealsCount: 0,
      minPrice: 0,
      maxPrice: 0,
    };
    const catRow = activeCategoryAgg[0] || { catIds: [], subCatIds: [] };
    const categoryIds = Array.from(
      new Set(
        [...(catRow.catIds || []), ...(catRow.subCatIds || [])]
          .filter(Boolean)
          .map((id) => String(id))
      )
    );

    res.set("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    res.json({
      ok: true,
      data: finalItems,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        facets: {
          categories: categoryIds,
          brands: (facetRow.brands as string[]).filter(Boolean).sort(),
          colors: (facetRow.colors as string[]).filter(Boolean).sort(),
          sizes: (facetRow.sizes as string[]).filter(Boolean).sort(),
          hasDeals: Number(facetRow.dealsCount || 0) > 0,
          minPrice: facetRow.minPrice ?? 0,
          maxPrice: facetRow.maxPrice ?? 0,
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
      .populate("categoryId", "name slug")
      .populate("subCategoryId", "name slug")
      .lean();
    if (!product) throw new AppError(404, "Product not found");

    const related = await Product.find({
      _id: { $ne: product._id },
      categoryId: product.categoryId,
      isActive: true,
    })
      .limit(4)
      .select("title slug brand images variants isDeal")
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
