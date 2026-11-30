import { Router } from "express";
import { z } from "zod";
import { AuthedRequest, requireAdmin } from "../auth.js";
import {
  AppError,
  calculateDiscount,
  deductVariantStock,
  nextInvoiceNo,
  normalizeBdPhone,
  roundMoney,
  withTransaction,
} from "../db.js";
import { Expense, HeldCart, Product, Sale, Shift, User } from "../models.js";

export const posRouter = Router();
posRouter.use(requireAdmin);

posRouter.get("/shift/active", async (req: AuthedRequest, res, next) => {
  try {
    const shift = await Shift.findOne({ status: "open" }).sort({ openedAt: -1 }).lean();
    res.json({ ok: true, data: shift });
  } catch (err) {
    next(err);
  }
});

posRouter.get("/shifts", async (_req, res, next) => {
  try {
    const shifts = await Shift.find().sort({ openedAt: -1 }).limit(30).lean();
    res.json({ ok: true, data: shifts });
  } catch (err) {
    next(err);
  }
});

posRouter.post("/shift/open", async (req: AuthedRequest, res, next) => {
  try {
    const { openingFloat, notes } = z
      .object({
        openingFloat: z.number().min(0),
        notes: z.string().max(300).optional(),
      })
      .parse(req.body);

    const existing = await Shift.findOne({ status: "open" }).lean();
    if (existing) {
      throw new AppError(409, "An active shift is already open. Close it before opening a new one.");
    }

    const shift = await Shift.create({
      cashierId: req.user!.userId,
      cashierName: req.user!.name,
      openingFloat: roundMoney(openingFloat),
      expectedCash: roundMoney(openingFloat),
      notes: notes || "",
    });
    res.status(201).json({ ok: true, data: shift });
  } catch (err) {
    next(err);
  }
});

posRouter.post("/shift/close", async (req: AuthedRequest, res, next) => {
  try {
    const { countedCash, notes } = z
      .object({
        countedCash: z.number().min(0),
        notes: z.string().max(400).optional(),
      })
      .parse(req.body);

    const shift = await Shift.findOne({ status: "open" }).sort({ openedAt: -1 });
    if (!shift) throw new AppError(404, "No active shift to close");

    // Subtract cash expenses logged during this shift window
    const cashExpensesAgg = await Expense.aggregate([
      {
        $match: {
          paymentMethod: "cash",
          date: { $gte: shift.openedAt, $lte: new Date() },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    const cashExpenses = cashExpensesAgg[0]?.total || 0;

    const expectedCash = roundMoney(shift.openingFloat + shift.totals.cash - cashExpenses);
    shift.expectedCash = expectedCash;
    shift.countedCash = roundMoney(countedCash);
    shift.variance = roundMoney(countedCash - expectedCash);
    shift.closedAt = new Date();
    shift.status = "closed";
    if (notes) shift.notes = notes;
    await shift.save();

    res.json({ ok: true, data: shift });
  } catch (err) {
    next(err);
  }
});

// Fast barcode / SKU / product name lookup for POS
posRouter.get("/lookup", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (!q) return res.json({ ok: true, data: { exactMatch: null, matches: [] } });

    // 1. Exact barcode or SKU match for instant USB scanner insertion
    const exactProd = await Product.findOne({
      isActive: true,
      $or: [
        { "variants.barcode": q },
        { "variants.sku": q.toUpperCase() },
      ],
    })
      .select("title titleBn slug brand images variants")
      .lean();

    if (exactProd) {
      const exactVariant = exactProd.variants.find(
        (v: { barcode?: string; sku: string }) => v.barcode === q || v.sku === q.toUpperCase()
      );
      if (exactVariant) {
        return res.json({
          ok: true,
          data: {
            exactMatch: {
              productId: exactProd._id,
              title: exactProd.title,
              titleBn: exactProd.titleBn,
              imageUrl: exactProd.images[0]?.url || "",
              variant: exactVariant,
            },
            matches: [exactProd],
          },
        });
      }
    }

    // 2. Fuzzy search by product title, Bangla title, SKU, or brand
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const matches = await Product.find({
      isActive: true,
      $or: [
        { title: regex },
        { titleBn: regex },
        { brand: regex },
        { "variants.sku": regex },
        { "variants.barcode": regex },
      ],
    })
      .limit(15)
      .select("title titleBn slug brand images variants")
      .lean();

    res.json({ ok: true, data: { exactMatch: null, matches } });
  } catch (err) {
    next(err);
  }
});

posRouter.get("/customers", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (!q) return res.json({ ok: true, data: [] });

    const normalized = normalizeBdPhone(q);
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const customers = await User.find({
      role: "customer",
      $or: [
        { name: regex },
        { phone: regex },
        ...(normalized ? [{ phone: normalized }] : []),
      ],
    })
      .limit(10)
      .select("name phone email dueBalance addresses")
      .lean();

    res.json({ ok: true, data: customers });
  } catch (err) {
    next(err);
  }
});

// Hold & Recall POS carts (MongoDB TTL 7 days)
posRouter.get("/held", async (_req, res, next) => {
  try {
    const carts = await HeldCart.find().sort({ createdAt: -1 }).limit(25).lean();
    res.json({ ok: true, data: carts });
  } catch (err) {
    next(err);
  }
});

posRouter.post("/held", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        label: z.string().min(1).max(80),
        items: z
          .array(
            z.object({
              productId: z.string(),
              sku: z.string().min(1),
              qty: z.number().int().min(1),
              lineDiscount: z.number().min(0).optional(),
            })
          )
          .min(1),
        customerPhone: z.string().optional(),
        customerName: z.string().optional(),
        discountType: z.enum(["percent", "flat"]).default("flat"),
        discountValue: z.number().min(0).default(0),
      })
      .parse(req.body);

    const held = await HeldCart.create({
      ...body,
      cashierId: req.user!.userId,
    });
    res.status(201).json({ ok: true, data: held });
  } catch (err) {
    next(err);
  }
});

posRouter.delete("/held/:id", async (req, res, next) => {
  try {
    await HeldCart.findByIdAndDelete(req.params.id);
    res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

const posCheckoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        sku: z.string().min(1),
        qty: z.number().int().min(1).max(500),
        lineDiscount: z.number().min(0).default(0),
      })
    )
    .default([]),
  discountType: z.enum(["percent", "flat"]).default("flat"),
  discountValue: z.number().min(0).default(0),
  payments: z.object({
    cash: z.number().min(0).default(0),
    bkash: z.number().min(0).default(0),
    nagad: z.number().min(0).default(0),
    card: z.number().min(0).default(0),
  }),
  allowDue: z.boolean().default(false),
  collectDue: z.boolean().default(false),
  customerId: z.string().optional(),
  customerPhone: z.string().optional(),
  customerName: z.string().optional(),
  notes: z.string().max(400).optional(),
});

posRouter.post("/checkout", async (req: AuthedRequest, res, next) => {
  try {
    const body = posCheckoutSchema.parse(req.body);
    if (body.items.length === 0 && !body.collectDue) {
      throw new AppError(400, "Add at least one item or enable Collect Due");
    }

    const result = await withTransaction(async (session) => {
      const shift = await Shift.findOne({ status: "open" })
        .sort({ openedAt: -1 })
        .session(session ?? null);
      if (!shift) {
        throw new AppError(409, "No active POS shift. Please open a shift first.");
      }

      const productIds = [...new Set(body.items.map((i) => i.productId))];
      const products =
        productIds.length > 0
          ? await Product.find({ _id: { $in: productIds } })
              .session(session ?? null)
              .lean()
          : [];
      const prodMap = new Map(products.map((p) => [p._id.toString(), p]));

      const resolvedItems = [];
      let subtotal = 0;
      let totalCost = 0;

      for (const reqItem of body.items) {
        const prod = prodMap.get(reqItem.productId);
        if (!prod) throw new AppError(404, "Product not found");
        const variant = prod.variants.find(
          (v: { sku: string }) => v.sku === reqItem.sku.toUpperCase()
        );
        if (!variant) throw new AppError(404, `SKU ${reqItem.sku} not found`);
        if (variant.stock < reqItem.qty) {
          throw new AppError(409, `Insufficient stock for ${prod.title} (${variant.sku})`);
        }

        const unitPrice =
          variant.salePrice !== undefined && variant.salePrice !== null && variant.salePrice < variant.regularPrice
            ? variant.salePrice
            : variant.regularPrice;
        const rawLine = unitPrice * reqItem.qty;
        const lineDiscount = Math.min(rawLine, roundMoney(reqItem.lineDiscount || 0));
        const lineTotal = roundMoney(rawLine - lineDiscount);

        subtotal += lineTotal;
        totalCost += roundMoney(variant.costPrice * reqItem.qty);

        resolvedItems.push({
          productId: prod._id,
          sku: variant.sku,
          barcode: variant.barcode || "",
          title: prod.title,
          color: variant.color || "",
          size: variant.size || "",
          imageUrl: prod.images[0]?.url || "",
          qty: reqItem.qty,
          unitCost: variant.costPrice,
          unitPrice,
          lineDiscount,
          lineTotal,
        });
      }

      const { discountAmount, rounding, grandTotal } = calculateDiscount(
        subtotal,
        body.discountType,
        body.discountValue
      );

      // Resolve or create customer if phone/name provided
      let customer = null;
      const phone = normalizeBdPhone(body.customerPhone);
      if (body.customerId) {
        customer = await User.findById(body.customerId).session(session ?? null);
      } else if (phone) {
        customer = await User.findOne({ phone }).session(session ?? null);
        if (!customer) {
          const [created] = await User.create(
            [
              {
                name: body.customerName?.trim() || `Customer ${phone.slice(-4)}`,
                phone,
                role: "customer",
              },
            ],
            { session: session ?? undefined }
          );
          customer = created;
        }
      }

      const priorDue = customer?.dueBalance || 0;
      const dueBeingCollected = body.collectDue && customer ? priorDue : 0;
      const totalPayable = roundMoney(grandTotal + dueBeingCollected);

      const cash = roundMoney(body.payments.cash);
      const bkash = roundMoney(body.payments.bkash);
      const nagad = roundMoney(body.payments.nagad);
      const card = roundMoney(body.payments.card);
      const tenderedTotal = roundMoney(cash + bkash + nagad + card);

      const nonCash = roundMoney(bkash + nagad + card);
      if (nonCash > totalPayable) {
        throw new AppError(400, "bKash/Nagad/Card total cannot exceed payable total");
      }

      let dueAmount = 0;
      let changeGiven = 0;
      let netCashInDrawer = cash;

      if (tenderedTotal < totalPayable) {
        const shortfall = roundMoney(totalPayable - tenderedTotal);
        if (!body.allowDue) {
          throw new AppError(400, `Payment is short by ৳${shortfall}. Enable Due or complete payment.`);
        }
        if (!customer) {
          throw new AppError(400, "Customer phone/profile is required to record a Due sale.");
        }
        dueAmount = shortfall;
      } else if (tenderedTotal > totalPayable) {
        changeGiven = roundMoney(tenderedTotal - totalPayable);
        netCashInDrawer = Math.max(0, roundMoney(cash - changeGiven));
      }

      const paidTotal = roundMoney(netCashInDrawer + bkash + nagad + card);

      if (resolvedItems.length > 0) {
        await deductVariantStock(
          resolvedItems.map((i) => ({ productId: i.productId.toString(), sku: i.sku, qty: i.qty })),
          session
        );
      }

      if (customer) {
        customer.dueBalance = roundMoney(priorDue - dueBeingCollected + dueAmount);
        await customer.save({ session: session ?? undefined });
      }

      const invoiceNo = await nextInvoiceNo("POS");
      const [sale] = await Sale.create(
        [
          {
            invoiceNo,
            channel: "pos",
            status: "completed",
            shiftId: shift._id,
            customerId: customer?._id || null,
            customerSnapshot: {
              name: customer?.name || body.customerName || "Walk-in Customer",
              phone: customer?.phone || phone || "",
            },
            items: resolvedItems,
            subtotal,
            discountType: body.discountType,
            discountValue: body.discountValue,
            discountAmount,
            deliveryFee: 0,
            rounding,
            grandTotal,
            payments: {
              cash: netCashInDrawer,
              bkash,
              nagad,
              card,
              cod: 0,
              paidTotal,
              dueAmount,
              dueCollected: dueBeingCollected,
              changeGiven,
            },
            profitSnapshot: {
              totalCost,
              grossProfit: roundMoney(grandTotal - totalCost),
            },
            notes: body.notes || "",
            createdBy: req.user!.userId,
          },
        ],
        { session: session ?? undefined }
      );

      shift.totals.cash = roundMoney(shift.totals.cash + netCashInDrawer);
      shift.totals.bkash = roundMoney(shift.totals.bkash + bkash);
      shift.totals.nagad = roundMoney(shift.totals.nagad + nagad);
      shift.totals.card = roundMoney(shift.totals.card + card);
      shift.totals.salesCount += 1;
      shift.totals.grossSales = roundMoney(shift.totals.grossSales + grandTotal);
      shift.totals.discounts = roundMoney(shift.totals.discounts + discountAmount);
      shift.totals.dueCreated = roundMoney(shift.totals.dueCreated + dueAmount);
      shift.totals.dueCollected = roundMoney(shift.totals.dueCollected + dueBeingCollected);
      await shift.save({ session: session ?? undefined });

      return sale;
    });

    res.status(201).json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});
