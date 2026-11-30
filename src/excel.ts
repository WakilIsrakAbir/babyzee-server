import ExcelJS from "exceljs";
import { ICategory, IProduct, ISale } from "./models.js";

export async function buildProductsWorkbook(
  products: IProduct[],
  categories: ICategory[],
  storefrontUrl: string
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Babyzee BD Admin";
  wb.created = new Date();

  const catMap = new Map(categories.map((c) => [c._id.toString(), c]));
  const baseUrl = storefrontUrl.replace(/\/$/, "");

  const sheet = wb.addWorksheet("All Products & Variants", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: "Product ID", key: "productId", width: 25 },
    { header: "Product Name", key: "title", width: 32 },
    { header: "Bangla Title", key: "titleBn", width: 30 },
    { header: "Slug", key: "slug", width: 26 },
    { header: "Product Link", key: "link", width: 40 },
    { header: "Main Image (.webp)", key: "mainImage", width: 46 },
    { header: "All Images (.webp)", key: "allImages", width: 48 },
    { header: "Category", key: "category", width: 22 },
    { header: "Subcategory", key: "subcategory", width: 24 },
    { header: "Brand", key: "brand", width: 16 },
    { header: "SKU", key: "sku", width: 18 },
    { header: "Barcode", key: "barcode", width: 18 },
    { header: "Color", key: "color", width: 14 },
    { header: "Color Hex", key: "colorHex", width: 12 },
    { header: "Size", key: "size", width: 14 },
    { header: "Cost Price (৳)", key: "costPrice", width: 15 },
    { header: "Regular Price (৳)", key: "regularPrice", width: 16 },
    { header: "Sale Price (৳)", key: "salePrice", width: 15 },
    { header: "Discount (%)", key: "discountPct", width: 13 },
    { header: "Effective Price (৳)", key: "effectivePrice", width: 18 },
    { header: "Stock Qty", key: "stock", width: 12 },
    { header: "Cost Valuation (৳)", key: "costValuation", width: 19 },
    { header: "Retail Valuation (৳)", key: "retailValuation", width: 20 },
    { header: "Potential Profit (৳)", key: "potentialProfit", width: 19 },
    { header: "Status", key: "status", width: 12 },
    { header: "Updated At", key: "updatedAt", width: 20 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1C3D" } };
  headerRow.alignment = { vertical: "middle" };
  headerRow.height = 24;

  const catSummary = new Map<
    string,
    { name: string; skuCount: number; totalUnits: number; costVal: number; retailVal: number }
  >();

  for (const product of products) {
    const cat = catMap.get(product.categoryId?.toString() || "");
    const sub = catMap.get(product.subCategoryId?.toString() || "");
    const catName = cat?.name || "Uncategorized";
    const subName = sub?.name || "";
    const mainImage = product.images[0]?.url || "";
    const allImages = product.images.map((i) => i.url).join(" | ");
    const link = `${baseUrl}/product/${product.slug}`;

    const variants = product.variants.length
      ? product.variants
      : [
          {
            sku: "NO-SKU",
            barcode: "",
            color: "",
            colorHex: "",
            size: "",
            costPrice: 0,
            regularPrice: 0,
            salePrice: undefined,
            stock: 0,
          },
        ];

    for (const v of variants) {
      const effectivePrice =
        v.salePrice !== undefined && v.salePrice !== null && v.salePrice < v.regularPrice
          ? v.salePrice
          : v.regularPrice;
      const discountPct =
        v.regularPrice > 0 && effectivePrice < v.regularPrice
          ? Math.round(((v.regularPrice - effectivePrice) / v.regularPrice) * 100)
          : 0;
      const costVal = v.stock * v.costPrice;
      const retailVal = v.stock * effectivePrice;
      const potentialProfit = retailVal - costVal;

      const row = sheet.addRow({
        productId: product._id.toString(),
        title: product.title,
        titleBn: product.titleBn || "",
        slug: product.slug,
        link: { text: link, hyperlink: link },
        mainImage,
        allImages,
        category: catName,
        subcategory: subName,
        brand: product.brand || "Babyzee",
        sku: v.sku,
        barcode: v.barcode || "",
        color: v.color || "",
        colorHex: v.colorHex || "",
        size: v.size || "",
        costPrice: v.costPrice,
        regularPrice: v.regularPrice,
        salePrice: v.salePrice ?? "",
        discountPct,
        effectivePrice,
        stock: v.stock,
        costValuation: costVal,
        retailValuation: retailVal,
        potentialProfit,
        status: product.isActive ? "Active" : "Inactive",
        updatedAt: product.updatedAt ? new Date(product.updatedAt).toISOString().slice(0, 10) : "",
      });

      row.getCell("link").font = { color: { argb: "FF0284C7" }, underline: true };

      const bucket = catSummary.get(catName) || {
        name: catName,
        skuCount: 0,
        totalUnits: 0,
        costVal: 0,
        retailVal: 0,
      };
      bucket.skuCount += 1;
      bucket.totalUnits += v.stock;
      bucket.costVal += costVal;
      bucket.retailVal += retailVal;
      catSummary.set(catName, bucket);
    }
  }

  // Totals footer on Sheet 1
  if (sheet.rowCount > 1) {
    const lastRow = sheet.rowCount;
    const totalRow = sheet.addRow({
      title: "GRAND TOTAL",
      stock: { formula: `SUM(U2:U${lastRow})` },
      costValuation: { formula: `SUM(V2:V${lastRow})` },
      retailValuation: { formula: `SUM(W2:W${lastRow})` },
      potentialProfit: { formula: `SUM(X2:X${lastRow})` },
    });
    totalRow.font = { bold: true };
    totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFCE7F3" } };
  }

  // Sheet 2: Category Valuation Summary
  const valSheet = wb.addWorksheet("Category Valuation", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  valSheet.columns = [
    { header: "Category", key: "name", width: 28 },
    { header: "Variant SKUs", key: "skuCount", width: 15 },
    { header: "Total Units", key: "totalUnits", width: 15 },
    { header: "Total Cost Valuation (৳)", key: "costVal", width: 24 },
    { header: "Total Retail Valuation (৳)", key: "retailVal", width: 24 },
    { header: "Potential Profit (৳)", key: "profit", width: 22 },
    { header: "Margin (%)", key: "margin", width: 14 },
  ];
  const valHeader = valSheet.getRow(1);
  valHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  valHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0EA5E9" } };
  valHeader.height = 24;

  for (const row of catSummary.values()) {
    const profit = row.retailVal - row.costVal;
    const margin = row.retailVal > 0 ? Math.round((profit / row.retailVal) * 1000) / 10 : 0;
    valSheet.addRow({
      name: row.name,
      skuCount: row.skuCount,
      totalUnits: row.totalUnits,
      costVal: row.costVal,
      retailVal: row.retailVal,
      profit,
      margin,
    });
  }

  if (valSheet.rowCount > 1) {
    const lastVal = valSheet.rowCount;
    const sumRow = valSheet.addRow({
      name: "GRAND TOTAL",
      skuCount: { formula: `SUM(B2:B${lastVal})` },
      totalUnits: { formula: `SUM(C2:C${lastVal})` },
      costVal: { formula: `SUM(D2:D${lastVal})` },
      retailVal: { formula: `SUM(E2:E${lastVal})` },
      profit: { formula: `SUM(F2:F${lastVal})` },
    });
    sumRow.font = { bold: true };
    sumRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2FE" } };
  }

  return wb;
}

export async function buildSalesWorkbook(sales: ISale[]): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Sales History", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = [
    { header: "Invoice No", key: "invoiceNo", width: 20 },
    { header: "Date", key: "date", width: 20 },
    { header: "Channel", key: "channel", width: 12 },
    { header: "Status", key: "status", width: 13 },
    { header: "Customer", key: "customer", width: 22 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Items Count", key: "itemsCount", width: 13 },
    { header: "Subtotal (৳)", key: "subtotal", width: 14 },
    { header: "Discount (৳)", key: "discount", width: 14 },
    { header: "Delivery (৳)", key: "delivery", width: 14 },
    { header: "Grand Total (৳)", key: "grandTotal", width: 16 },
    { header: "Paid (৳)", key: "paid", width: 14 },
    { header: "Due (৳)", key: "due", width: 12 },
    { header: "Cost (৳)", key: "cost", width: 14 },
    { header: "Gross Profit (৳)", key: "profit", width: 16 },
  ];
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF18181B" } };

  for (const s of sales) {
    sheet.addRow({
      invoiceNo: s.invoiceNo,
      date: new Date(s.createdAt).toISOString().replace("T", " ").slice(0, 16),
      channel: s.channel.toUpperCase(),
      status: s.status,
      customer: s.customerSnapshot?.name || "Walk-in",
      phone: s.customerSnapshot?.phone || "",
      itemsCount: s.items.reduce((acc, i) => acc + i.qty, 0),
      subtotal: s.subtotal,
      discount: s.discountAmount,
      delivery: s.deliveryFee,
      grandTotal: s.grandTotal,
      paid: s.payments.paidTotal,
      due: s.payments.dueAmount,
      cost: s.profitSnapshot.totalCost,
      profit: s.profitSnapshot.grossProfit,
    });
  }
  return wb;
}
