import { Router } from "express";
import { z } from "zod";
import { AuthedRequest, optionalAuth, requireAuth } from "../auth.js";
import {
  AppError,
  calculateDiscount,
  deductVariantStock,
  nextInvoiceNo,
  normalizeBdPhone,
  roundMoney,
  withTransaction,
} from "../db.js";
import { Coupon, Product, Sale } from "../models.js";

export const ordersRouter = Router();

const onlineOrderSchema = z.object({
  customerName: z.string().min(2).max(100),
  customerPhone: z.string().min(10).max(20),
  city: z.string().min(2).max(60),
  address: z.string().min(4).max(300),
  paymentMethod: z.enum(["cod", "bkash", "nagad", "card"]),
  couponCode: z.string().optional(),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        productId: z.string(),
        sku: z.string().min(1),
        qty: z.number().int().min(1).max(100),
      })
    )
    .min(1),
});

ordersRouter.post("/", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = onlineOrderSchema.parse(req.body);
    const phone = normalizeBdPhone(body.customerPhone) || body.customerPhone.trim();

    const result = await withTransaction(async (session) => {
      const productIds = [...new Set(body.items.map((i) => i.productId))];
      const products = await Product.find({ _id: { $in: productIds }, isActive: true })
        .session(session ?? null)
        .lean();
      const prodMap = new Map(products.map((p) => [p._id.toString(), p]));

      const resolvedItems = [];
      let subtotal = 0;
      let totalCost = 0;

      for (const reqItem of body.items) {
        const prod = prodMap.get(reqItem.productId);
        if (!prod) throw new AppError(404, "One or more products not found");
        const variant = prod.variants.find((v) => v.sku === reqItem.sku.toUpperCase());
        if (!variant) throw new AppError(404, `Variant ${reqItem.sku} not found`);
        if (variant.stock < reqItem.qty) {
          throw new AppError(409, `${prod.title} (${variant.sku}) only has ${variant.stock} left`);
        }

        const unitPrice =
          variant.salePrice !== undefined && variant.salePrice !== null && variant.salePrice < variant.regularPrice
            ? variant.salePrice
            : variant.regularPrice;
        const lineTotal = roundMoney(unitPrice * reqItem.qty);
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
          lineDiscount: 0,
          lineTotal,
        });
      }

      let discountType: "percent" | "flat" = "flat";
      let discountValue = 0;
      let discountAmount = 0;

      if (body.couponCode) {
        const coupon = await Coupon.findOne({
          code: body.couponCode.trim().toUpperCase(),
          isActive: true,
        }).session(session ?? null);
        if (!coupon) throw new AppError(400, "Invalid coupon code");
        if (coupon.expiresAt && coupon.expiresAt < new Date()) {
          throw new AppError(400, "Coupon expired");
        }
        if (subtotal < coupon.minOrder) {
          throw new AppError(400, `Minimum order ৳${coupon.minOrder} required for coupon`);
        }
        discountType = coupon.type;
        discountValue = coupon.value;
        const calc = calculateDiscount(subtotal, coupon.type, coupon.value);
        discountAmount = coupon.maxDiscount
          ? Math.min(calc.discountAmount, coupon.maxDiscount)
          : calc.discountAmount;
        await Coupon.updateOne(
          { _id: coupon._id },
          { $inc: { usedCount: 1 } },
          { session: session ?? undefined }
        );
      }

      const isDhaka = body.city.trim().toLowerCase().includes("dhaka");
      const deliveryFee = isDhaka ? 70 : 130;
      const grandTotal = Math.max(0, Math.round(subtotal - discountAmount + deliveryFee));
      const invoiceNo = await nextInvoiceNo("BZ");

      await deductVariantStock(
        resolvedItems.map((i) => ({ productId: i.productId.toString(), sku: i.sku, qty: i.qty })),
        session
      );

      const payments = {
        cash: 0,
        bkash: body.paymentMethod === "bkash" ? grandTotal : 0,
        nagad: body.paymentMethod === "nagad" ? grandTotal : 0,
        card: body.paymentMethod === "card" ? grandTotal : 0,
        cod: body.paymentMethod === "cod" ? grandTotal : 0,
        paidTotal: body.paymentMethod === "cod" ? 0 : grandTotal,
        dueAmount: body.paymentMethod === "cod" ? grandTotal : 0,
        dueCollected: 0,
        changeGiven: 0,
      };

      const [sale] = await Sale.create(
        [
          {
            invoiceNo,
            channel: "online",
            status: "pending",
            customerId: req.user?.userId || null,
            customerSnapshot: {
              name: body.customerName.trim(),
              phone,
              address: body.address.trim(),
              city: body.city.trim(),
            },
            items: resolvedItems,
            subtotal,
            discountType,
            discountValue,
            discountAmount,
            deliveryFee,
            rounding: 0,
            grandTotal,
            payments,
            profitSnapshot: {
              totalCost,
              grossProfit: roundMoney(grandTotal - deliveryFee - totalCost),
            },
            couponCode: body.couponCode?.trim().toUpperCase(),
            notes: body.notes?.trim() || "",
            createdBy: req.user?.userId || null,
          },
        ],
        { session: session ?? undefined }
      );

      return sale;
    });

    res.status(201).json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

const whatsappIntentSchema = z.object({
  productId: z.string(),
  sku: z.string().optional(),
  qty: z.number().int().min(1).max(100).default(1),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  sourcePage: z.string().max(200).optional(),
});

ordersRouter.post("/whatsapp-intent", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = whatsappIntentSchema.parse(req.body);
    const product = await Product.findById(body.productId).lean();
    if (!product) throw new AppError(404, "Product not found");

    const variant =
      (body.sku && product.variants.find((v) => v.sku === body.sku?.toUpperCase())) ||
      product.variants[0];
    if (!variant) throw new AppError(400, "Product has no variants");

    const unitPrice =
      variant.salePrice !== undefined && variant.salePrice !== null && variant.salePrice < variant.regularPrice
        ? variant.salePrice
        : variant.regularPrice;
    const subtotal = roundMoney(unitPrice * body.qty);
    const totalCost = roundMoney(variant.costPrice * body.qty);
    const invoiceNo = await nextInvoiceNo("WA");

    const storefront = (process.env.STOREFRONT_URL || "https://babyzeebd.com").replace(/\/$/, "");
    const productUrl = `${storefront}/product/${product.slug}`;
    const variantLabel = [variant.color, variant.size].filter(Boolean).join(" / ");
    const rawText = `Hello Babyzee, I want to order:\nProduct: ${product.title}${
      variantLabel ? ` (${variantLabel})` : ""
    }\nSKU: ${variant.sku}\nQty: ${body.qty}\nPrice: ৳${subtotal}\nRef: ${invoiceNo}\nLink: ${productUrl}`;

    // Logged as pending lead (stock is deducted only when Admin confirms the WhatsApp order)
    const sale = await Sale.create({
      invoiceNo,
      channel: "whatsapp",
      status: "pending",
      customerId: req.user?.userId || null,
      customerSnapshot: {
        name: body.customerName || req.user?.name || "WhatsApp Customer",
        phone: normalizeBdPhone(body.customerPhone) || "",
      },
      items: [
        {
          productId: product._id,
          sku: variant.sku,
          barcode: variant.barcode || "",
          title: product.title,
          color: variant.color || "",
          size: variant.size || "",
          imageUrl: product.images[0]?.url || "",
          qty: body.qty,
          unitCost: variant.costPrice,
          unitPrice,
          lineDiscount: 0,
          lineTotal: subtotal,
        },
      ],
      subtotal,
      discountType: "flat",
      discountValue: 0,
      discountAmount: 0,
      deliveryFee: 0,
      rounding: 0,
      grandTotal: subtotal,
      payments: {
        cash: 0,
        bkash: 0,
        nagad: 0,
        card: 0,
        cod: subtotal,
        paidTotal: 0,
        dueAmount: subtotal,
        dueCollected: 0,
        changeGiven: 0,
      },
      profitSnapshot: {
        totalCost,
        grossProfit: roundMoney(subtotal - totalCost),
      },
      whatsappMeta: {
        clickedAt: new Date(),
        sourcePage: body.sourcePage || "",
        rawText,
      },
    });

    const waNumber = process.env.WHATSAPP_NUMBER || "8801719618153";
    const whatsappUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(rawText)}`;

    res.status(201).json({
      ok: true,
      data: {
        invoiceNo: sale.invoiceNo,
        whatsappUrl,
        saleId: sale._id,
      },
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/my", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const orders = await Sale.find({ customerId: req.user!.userId, channel: "online" })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ ok: true, data: orders });
  } catch (err) {
    next(err);
  }
});
