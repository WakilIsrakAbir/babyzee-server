import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import bcrypt from "bcryptjs";
import { connectDb, nextBarcode } from "./db.js";
import { Category, Coupon, DEFAULT_SITE_MEDIA, HeroBanner, Product, SiteConfig, User } from "./models.js";

async function seed() {
  await connectDb();

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@babyzeebd.com").toLowerCase();
  const adminPass = process.env.SEED_ADMIN_PASSWORD || "Admin@1234";

  await User.findOneAndUpdate(
    { email: adminEmail },
    {
      name: "Babyzee Admin",
      email: adminEmail,
      phone: "+8801700000001",
      passwordHash: await bcrypt.hash(adminPass, 10),
      role: "admin",
    },
    { upsert: true, new: true }
  );

  await User.findOneAndUpdate(
    { phone: "+8801711111111" },
    {
      name: "Ayesha Rahman",
      email: "customer@babyzeebd.com",
      phone: "+8801711111111",
      passwordHash: await bcrypt.hash("Customer@1234", 10),
      role: "customer",
      addresses: [
        {
          label: "Home",
          area: "Dhanmondi",
          city: "Dhaka",
          fullAddress: "House 18, Road 6, Dhanmondi, Dhaka 1205",
          isDefault: true,
        },
      ],
    },
    { upsert: true, new: true }
  );

  // Top-level & subcategory catalog definitions
  const topDefs = [
    {
      name: "Newborn Essentials",
      slug: "newborn-essentials",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Newborn-Essentials-315x394.jpg",
      sortOrder: 1,
    },
    {
      name: "Boys & Girls",
      slug: "boys-girls",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2022/05/Boys-and-Girls-840x1050.webp",
      sortOrder: 2,
    },
    {
      name: "Moms",
      slug: "moms",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Moms-2-315x394.jpg",
      sortOrder: 3,
    },
    {
      name: "Accessories",
      slug: "accessories",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Hair-Band-3-pcs-Set-315x394.webp",
      sortOrder: 4,
    },
    {
      name: "Toys & Gifts",
      slug: "toys-gifts",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Toys-and-Gifts-02-840x1050.jpg",
      sortOrder: 5,
    },
  ];

  const topMap = new Map<string, string>();
  for (const def of topDefs) {
    const doc = await Category.findOneAndUpdate(
      { slug: def.slug },
      {
        $set: { name: def.name, nameBn: "", slug: def.slug, sortOrder: def.sortOrder, isActive: true },
        $setOnInsert: { imageUrl: def.imageUrl },
      },
      { upsert: true, new: true }
    );
    if (!doc.imageUrl || doc.imageUrl.startsWith("/demo/")) {
      doc.imageUrl = def.imageUrl;
      await doc.save();
    }
    topMap.set(def.slug, doc._id.toString());
  }

  const subDefs = [
    {
      parent: "newborn-essentials",
      name: "Combo",
      slug: "combo",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/Newborn-840x1050.webp",
      sortOrder: 1,
    },
    {
      parent: "newborn-essentials",
      name: "Swaddle & Receiving Blankets",
      slug: "swaddle-receiving-blankets",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2026/08/1758360241113-630x788.webp",
      sortOrder: 2,
    },
    {
      parent: "newborn-essentials",
      name: "Cap Towels & Bath Towels",
      slug: "cap-towels-bath-towels",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/01-7-315x394.webp",
      sortOrder: 3,
    },
    {
      parent: "newborn-essentials",
      name: "Bedding & Pillow",
      slug: "bedding-pillow",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/Newborn-840x1050.webp",
      sortOrder: 4,
    },
    {
      parent: "newborn-essentials",
      name: "Mosquito Net",
      slug: "mosquito-net",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2026/08/file_000000002024820797aa577af8121a12-630x788.webp",
      sortOrder: 5,
    },
    {
      parent: "newborn-essentials",
      name: "Blanket & Quilts",
      slug: "blanket-quilts",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Christmas-Hoodie-840x1050.webp",
      sortOrder: 6,
    },
    {
      parent: "newborn-essentials",
      name: "Disposable Baby Diaper",
      slug: "disposable-baby-diaper",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2026/09/aiwibi-comfy-soft-diapers-m-315x394.webp",
      sortOrder: 7,
    },
    {
      parent: "newborn-essentials",
      name: "Bath & Skin Care",
      slug: "bath-skin-care",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2026/02/Sebamed-Baby-Care-Complete-Set-630x788.webp",
      sortOrder: 8,
    },
    {
      parent: "newborn-essentials",
      name: "Feeder",
      slug: "feeder",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2026/02/Kodomo-Baby-Care-Gift-Set-630x788.webp",
      sortOrder: 9,
    },
    {
      parent: "boys-girls",
      name: "Shop Boys",
      slug: "shop-boys",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Boys-840x1050.jpg",
      sortOrder: 1,
    },
    {
      parent: "boys-girls",
      name: "Shop Girls",
      slug: "shop-girls",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Girls-315x394.jpg",
      sortOrder: 2,
    },
    {
      parent: "boys-girls",
      name: "Baby Dress Set",
      slug: "baby-dress-set",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/Baby-Frok-840x1050.webp",
      sortOrder: 3,
    },
    {
      parent: "boys-girls",
      name: "Winter Wear",
      slug: "winter-wear",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Christmas-Hoodie-840x1050.webp",
      sortOrder: 4,
    },
    {
      parent: "moms",
      name: "Maternity & Nursing",
      slug: "maternity-nursing",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/Apple-Bear-Multi-functional-Breast-Pump-1-315x394.webp",
      sortOrder: 1,
    },
    {
      parent: "accessories",
      name: "Bibs & Napkins",
      slug: "bibs-napkins",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Solid-Color-Flower-Baby-Turban-Cap-01-315x394.webp",
      sortOrder: 1,
    },
    {
      parent: "accessories",
      name: "Footwear & Socks",
      slug: "footwear",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Footwear-and-Socks-840x1050.jpg",
      sortOrder: 2,
    },
    {
      parent: "toys-gifts",
      name: "Musical & Light Toys",
      slug: "musical-light-toys",
      imageUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Toys-and-Gifts-02-840x1050.jpg",
      sortOrder: 1,
    },
  ];

  const subMap = new Map<string, string>();
  for (const sub of subDefs) {
    const doc = await Category.findOneAndUpdate(
      { slug: sub.slug },
      {
        $set: {
          name: sub.name,
          nameBn: "",
          slug: sub.slug,
          parentId: topMap.get(sub.parent),
          sortOrder: sub.sortOrder,
          isActive: true,
        },
        $setOnInsert: { imageUrl: sub.imageUrl },
      },
      { upsert: true, new: true }
    );
    if (!doc.imageUrl || doc.imageUrl.startsWith("/demo/")) {
      doc.imageUrl = sub.imageUrl;
      await doc.save();
    }
    subMap.set(sub.slug, doc._id.toString());
  }

  const siteCfg = await SiteConfig.findOneAndUpdate(
    { _id: "main" },
    { $setOnInsert: { _id: "main", showOutOfStockProducts: true, media: DEFAULT_SITE_MEDIA } },
    { upsert: true, new: true }
  );
  if (siteCfg) {
    let mediaDirty = false;
    const mediaRecord = siteCfg.media as unknown as Record<string, string>;
    for (const [k, v] of Object.entries(DEFAULT_SITE_MEDIA)) {
      if (!mediaRecord[k] || mediaRecord[k].startsWith("/demo/")) {
        mediaRecord[k] = v;
        mediaDirty = true;
      }
    }
    if (mediaDirty) {
      siteCfg.markModified("media");
      await siteCfg.save();
    }
  }

  await Coupon.findOneAndUpdate(
    { code: "WELCOME10" },
    { code: "WELCOME10", type: "percent", value: 10, minOrder: 500, maxDiscount: 300, isActive: true },
    { upsert: true, new: true }
  );
  await Coupon.findOneAndUpdate(
    { code: "BABY100" },
    { code: "BABY100", type: "flat", value: 100, minOrder: 1000, isActive: true },
    { upsert: true, new: true }
  );

  const sampleProducts = [
    {
      title: "Cap Tawal-(36'/36')",
      slug: "cap-tawal-36-36",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("cap-towels-bath-towels"),
      description: "Ultra-soft 100% pure cotton hooded cap towel for newborns and infants. Gentle on delicate skin after bath.",
      tags: ["newborn", "towel", "bath", "cotton"],
      isFeatured: true,
      isDeal: true,
      images: [
        {
          publicId: "demo/towel",
          url: "https://babyzeebd.com/wp-content/uploads/2025/10/01-7-315x394.webp",
          alt: "Babyzee Cap Towel",
        },
      ],
      variants: [
        { sku: "BZ-CAP-PNK-36", color: "Pink", colorHex: "#F472B6", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 34 },
        { sku: "BZ-CAP-BLU-36", color: "Sky Blue", colorHex: "#38BDF8", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 28 },
        { sku: "BZ-CAP-YLW-36", color: "Yellow", colorHex: "#FACC15", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 22 },
      ],
    },
    {
      title: "2 Piece Combo Soft Fleece Baby Blanket",
      slug: "2-piece-combo-baby-blanket",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("blanket-quilts"),
      description: "Warm double-layer bear-hooded fleece baby blanket combo set ideal for winter newborn care.",
      tags: ["blanket", "winter", "combo", "newborn"],
      isFeatured: true,
      isDeal: true,
      images: [
        {
          publicId: "demo/blanket",
          url: "https://babyzeebd.com/wp-content/uploads/2025/11/Christmas-Hoodie-840x1050.webp",
          alt: "2 Piece Baby Blanket",
        },
      ],
      variants: [
        { sku: "BZ-BLK-BRW-STD", color: "Caramel & Pink", colorHex: "#D97706", size: "0-12M", costPrice: 520, regularPrice: 950, salePrice: 750, stock: 18 },
        { sku: "BZ-BLK-BLU-STD", color: "Sky & Cream", colorHex: "#0EA5E9", size: "0-12M", costPrice: 520, regularPrice: 950, salePrice: 750, stock: 14 },
      ],
    },
    {
      title: "Newborn 5-Piece Mosquito Net Bedding Set",
      slug: "newborn-5pc-mosquito-net-bedding-set",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("mosquito-net"),
      description: "Complete breathable newborn mattress, head pillow, two side bolsters, and foldable zip mosquito net inside transparent carry bag.",
      tags: ["bedding", "mosquito net", "newborn", "combo"],
      isFeatured: true,
      isDeal: true,
      images: [
        {
          publicId: "demo/bedding",
          url: "https://babyzeebd.com/wp-content/uploads/2025/10/Newborn-840x1050.webp",
          alt: "Newborn Bedding Set",
        },
      ],
      variants: [
        { sku: "BZ-BED-PCH-STD", color: "Peach", colorHex: "#FDA4AF", size: "Newborn", costPrice: 780, regularPrice: 1450, salePrice: 1050, stock: 16 },
        { sku: "BZ-BED-MNT-STD", color: "Mint", colorHex: "#6EE7B7", size: "Newborn", costPrice: 780, regularPrice: 1450, salePrice: 1050, stock: 12 },
      ],
    },
    {
      title: "[Tape] Comfy Soft Baby Diapers - Size M (54 Pcs)",
      slug: "aiwibi-comfy-soft-diapers-m-54",
      brand: "Aiwibi",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("disposable-baby-diaper"),
      description: "Australian dermatologically tested ultra-absorbent soft baby diapers with wetness indicator.",
      tags: ["diaper", "aiwibi", "hygiene"],
      isFeatured: true,
      isDeal: true,
      images: [
        {
          publicId: "demo/diaper",
          url: "https://babyzeebd.com/wp-content/uploads/2026/09/aiwibi-comfy-soft-diapers-m-315x394.webp",
          alt: "Aiwibi Baby Diapers",
        },
      ],
      variants: [
        { sku: "AWB-TAP-M54", color: "White", colorHex: "#F1F5F9", size: "M (6-11kg)", costPrice: 1750, regularPrice: 2500, salePrice: 2150, stock: 25 },
        { sku: "AWB-TAP-NB60", color: "White", colorHex: "#F1F5F9", size: "NB (60 Pcs)", costPrice: 1760, regularPrice: 2515, salePrice: 2150, stock: 20 },
      ],
    },
    {
      title: "5 Set Stylish Cotton Baby Dress Combo",
      slug: "5-set-stylish-cotton-baby-dress",
      brand: "Babyzee",
      categoryId: topMap.get("boys-girls"),
      subCategoryId: subMap.get("baby-dress-set"),
      description: "Breathable combed cotton 5-piece printed baby shirt & shorts summer/all-season combo.",
      tags: ["dress", "cotton", "boys", "girls", "combo"],
      isFeatured: true,
      isDeal: true,
      images: [
        {
          publicId: "demo/dress",
          url: "https://babyzeebd.com/wp-content/uploads/2025/10/Baby-Frok-840x1050.webp",
          alt: "5 Set Baby Dress",
        },
      ],
      variants: [
        { sku: "BZ-DRS-MIX-6M", color: "Multi Pastel", colorHex: "#F9A8D4", size: "0-6M", costPrice: 640, regularPrice: 1500, salePrice: 999, stock: 30 },
        { sku: "BZ-DRS-MIX-12M", color: "Multi Pastel", colorHex: "#F9A8D4", size: "6-12M", costPrice: 660, regularPrice: 1500, salePrice: 999, stock: 24 },
      ],
    },
    {
      title: "3D Transparent Gear Police Car with Light & Music",
      slug: "3d-transparent-gear-police-car",
      brand: "PlayJoy",
      categoryId: topMap.get("toys-gifts"),
      subCategoryId: subMap.get("musical-light-toys"),
      description: "Safe rounded-edge transparent mechanical gear toy car with colorful LED lights and gentle music.",
      tags: ["toy", "car", "music", "gift"],
      isFeatured: false,
      isDeal: true,
      images: [
        {
          publicId: "demo/toycar",
          url: "https://babyzeebd.com/wp-content/uploads/2025/11/Toys-and-Gifts-02-840x1050.jpg",
          alt: "3D Gear Police Car",
        },
      ],
      variants: [
        { sku: "PJ-CAR-3D-01", color: "Blue & Clear", colorHex: "#2563EB", size: "1-5Y", costPrice: 520, regularPrice: 1250, salePrice: 850, stock: 15 },
      ],
    },
  ];

  for (const item of sampleProducts) {
    const exists = await Product.findOne({ slug: item.slug });
    if (!exists) {
      const variantsWithBarcodes = [];
      for (const v of item.variants) {
        variantsWithBarcodes.push({
          ...v,
          barcode: await nextBarcode(),
        });
      }
      await Product.create({
        ...item,
        variants: variantsWithBarcodes,
      });
    } else {
      let dirty = false;
      if (exists.titleBn) {
        exists.titleBn = "";
        dirty = true;
      }
      if (!exists.images?.length || exists.images[0]?.url?.startsWith("/demo/")) {
        exists.images = item.images;
        dirty = true;
      }
      if (dirty) await exists.save();
    }
  }

  const heroCount = await HeroBanner.countDocuments();
  if (heroCount === 0) {
    await HeroBanner.insertMany([
      {
        title: "Authentic & Soft Baby Care (Newborn to 5 Years)",
        imageUrl: "/hero/hero-banner.jpg.webp",
        linkUrl: "/shop",
        sortOrder: 1,
        isActive: true,
      },
      {
        title: "Winter Warmth Combo Set — Starts at ৳999",
        imageUrl: "/hero/2nd-banner.jpg.webp",
        linkUrl: "/shop?deal=true",
        sortOrder: 2,
        isActive: true,
      },
      {
        title: "Why Everyone Loves Babyzee BD",
        imageUrl: "/hero/3rd-banner.jpg.webp",
        linkUrl: "/category/newborn-essentials",
        sortOrder: 3,
        isActive: true,
      },
    ]);
  }

  console.log("Babyzee DB seed complete.");
  console.log(`Admin login -> ${adminEmail} / ${adminPass}`);
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});
