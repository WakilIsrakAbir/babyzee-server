import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import bcrypt from "bcryptjs";
import { connectDb, nextBarcode } from "./db.js";
import { Category, Coupon, HeroBanner, Product, User } from "./models.js";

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

  // Top-level categories matching babyzeebd.com
  const topDefs = [
    { name: "Newborn Essentials", nameBn: "নিউবর্ন এসেনশিয়ালস", slug: "newborn-essentials", sortOrder: 1 },
    { name: "Boys & Girls", nameBn: "বয়েজ ও গার্লস", slug: "boys-girls", sortOrder: 2 },
    { name: "Moms", nameBn: "মায়ের যত্ন", slug: "moms", sortOrder: 3 },
    { name: "Accessories", nameBn: "এক্সেসরিজ", slug: "accessories", sortOrder: 4 },
    { name: "Toys & Gifts", nameBn: "খেলনা ও গিফট", slug: "toys-gifts", sortOrder: 5 },
  ];

  const topMap = new Map<string, string>();
  for (const def of topDefs) {
    const doc = await Category.findOneAndUpdate({ slug: def.slug }, def, { upsert: true, new: true });
    topMap.set(def.slug, doc._id.toString());
  }

  const subDefs = [
    { parent: "newborn-essentials", name: "Combo", nameBn: "কম্বো সেট", slug: "combo", sortOrder: 1 },
    { parent: "newborn-essentials", name: "Swaddle & Receiving Blankets", nameBn: "সোয়াডল ও ব্লাংকেট", slug: "swaddle-receiving-blankets", sortOrder: 2 },
    { parent: "newborn-essentials", name: "Cap Towels & Bath Towels", nameBn: "ক্যাপ টাওয়েল", slug: "cap-towels-bath-towels", sortOrder: 3 },
    { parent: "newborn-essentials", name: "Bedding & Pillow", nameBn: "বেডিং ও বালিশ", slug: "bedding-pillow", sortOrder: 4 },
    { parent: "newborn-essentials", name: "Mosquito Net", nameBn: "মশারি সেট", slug: "mosquito-net", sortOrder: 5 },
    { parent: "newborn-essentials", name: "Blanket & Quilts", nameBn: "কম্বল ও কাঁথা", slug: "blanket-quilts", sortOrder: 6 },
    { parent: "newborn-essentials", name: "Disposable Baby Diaper", nameBn: "বেবি ডায়াপার", slug: "disposable-baby-diaper", sortOrder: 7 },
    { parent: "newborn-essentials", name: "Bath & Skin Care", nameBn: "বাথ ও স্কিন কেয়ার", slug: "bath-skin-care", sortOrder: 8 },
    { parent: "newborn-essentials", name: "Feeder", nameBn: "ফিডার ও বোতল", slug: "feeder", sortOrder: 9 },
    { parent: "boys-girls", name: "Shop Boys", nameBn: "বয়েজ কালেকশন", slug: "shop-boys", sortOrder: 1 },
    { parent: "boys-girls", name: "Shop Girls", nameBn: "গার্লস কালেকশন", slug: "shop-girls", sortOrder: 2 },
    { parent: "boys-girls", name: "Baby Dress Set", nameBn: "বেবি ড্রেস সেট", slug: "baby-dress-set", sortOrder: 3 },
    { parent: "boys-girls", name: "Winter Wear", nameBn: "শীতের পোশাক", slug: "winter-wear", sortOrder: 4 },
    { parent: "moms", name: "Maternity & Nursing", nameBn: "মেটার্নিটি", slug: "maternity-nursing", sortOrder: 1 },
    { parent: "accessories", name: "Bibs & Napkins", nameBn: "বিবস ও ন্যাপকিন", slug: "bibs-napkins", sortOrder: 1 },
    { parent: "accessories", name: "Footwear & Socks", nameBn: "জুতা ও মোজা", slug: "footwear", sortOrder: 2 },
    { parent: "toys-gifts", name: "Musical & Light Toys", nameBn: "মিউজিক্যাল খেলনা", slug: "musical-light-toys", sortOrder: 1 },
  ];

  const subMap = new Map<string, string>();
  for (const sub of subDefs) {
    const doc = await Category.findOneAndUpdate(
      { slug: sub.slug },
      {
        name: sub.name,
        nameBn: sub.nameBn,
        slug: sub.slug,
        parentId: topMap.get(sub.parent),
        sortOrder: sub.sortOrder,
        isActive: true,
      },
      { upsert: true, new: true }
    );
    subMap.set(sub.slug, doc._id.toString());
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
      titleBn: "সফট কটন বেবি ক্যাপ টাওয়েল (৩৬/৩৬ ইঞ্চি)",
      slug: "cap-tawal-36-36",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("cap-towels-bath-towels"),
      description: "Ultra-soft 100% pure cotton hooded cap towel for newborns and infants. Gentle on delicate skin after bath.",
      tags: ["newborn", "towel", "bath", "cotton"],
      isFeatured: true,
      isDeal: true,
      images: [{ publicId: "demo/towel", url: "/demo/cap-towel.svg", alt: "Babyzee Cap Towel" }],
      variants: [
        { sku: "BZ-CAP-PNK-36", color: "Pink", colorHex: "#F472B6", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 34 },
        { sku: "BZ-CAP-BLU-36", color: "Sky Blue", colorHex: "#38BDF8", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 28 },
        { sku: "BZ-CAP-YLW-36", color: "Yellow", colorHex: "#FACC15", size: "36x36", costPrice: 95, regularPrice: 180, salePrice: 150, stock: 22 },
      ],
    },
    {
      title: "2 Piece Combo Soft Fleece Baby Blanket",
      titleBn: "২ পিস কম্বো সফট বেবি ব্লাংকেট",
      slug: "2-piece-combo-baby-blanket",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("blanket-quilts"),
      description: "Warm double-layer bear-hooded fleece baby blanket combo set ideal for winter newborn care.",
      tags: ["blanket", "winter", "combo", "newborn"],
      isFeatured: true,
      isDeal: true,
      images: [{ publicId: "demo/blanket", url: "/demo/baby-blanket.svg", alt: "2 Piece Baby Blanket" }],
      variants: [
        { sku: "BZ-BLK-BRW-STD", color: "Caramel & Pink", colorHex: "#D97706", size: "0-12M", costPrice: 520, regularPrice: 950, salePrice: 750, stock: 18 },
        { sku: "BZ-BLK-BLU-STD", color: "Sky & Cream", colorHex: "#0EA5E9", size: "0-12M", costPrice: 520, regularPrice: 950, salePrice: 750, stock: 14 },
      ],
    },
    {
      title: "Newborn 5-Piece Mosquito Net Bedding Set",
      titleBn: "নিউবর্ন ৫ পিস মশারি ও বেডিং সেট",
      slug: "newborn-5pc-mosquito-net-bedding-set",
      brand: "Babyzee",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("mosquito-net"),
      description: "Complete breathable newborn mattress, head pillow, two side bolsters, and foldable zip mosquito net inside transparent carry bag.",
      tags: ["bedding", "mosquito net", "newborn", "combo"],
      isFeatured: true,
      isDeal: true,
      images: [{ publicId: "demo/bedding", url: "/demo/bedding-set.svg", alt: "Newborn Bedding Set" }],
      variants: [
        { sku: "BZ-BED-PCH-STD", color: "Peach", colorHex: "#FDA4AF", size: "Newborn", costPrice: 780, regularPrice: 1450, salePrice: 1050, stock: 16 },
        { sku: "BZ-BED-MNT-STD", color: "Mint", colorHex: "#6EE7B7", size: "Newborn", costPrice: 780, regularPrice: 1450, salePrice: 1050, stock: 12 },
      ],
    },
    {
      title: "[Tape] Comfy Soft Baby Diapers - Size M (54 Pcs)",
      titleBn: "আইউইবি কমফি সফট বেবি ডায়াপার সাইজ এম (৫৪ পিস)",
      slug: "aiwibi-comfy-soft-diapers-m-54",
      brand: "Aiwibi",
      categoryId: topMap.get("newborn-essentials"),
      subCategoryId: subMap.get("disposable-baby-diaper"),
      description: "Australian dermatologically tested ultra-absorbent soft baby diapers with wetness indicator.",
      tags: ["diaper", "aiwibi", "hygiene"],
      isFeatured: true,
      isDeal: true,
      images: [{ publicId: "demo/diaper", url: "/demo/baby-diaper.svg", alt: "Aiwibi Baby Diapers" }],
      variants: [
        { sku: "AWB-TAP-M54", color: "White", colorHex: "#F1F5F9", size: "M (6-11kg)", costPrice: 1750, regularPrice: 2500, salePrice: 2150, stock: 25 },
        { sku: "AWB-TAP-NB60", color: "White", colorHex: "#F1F5F9", size: "NB (60 Pcs)", costPrice: 1760, regularPrice: 2515, salePrice: 2150, stock: 20 },
      ],
    },
    {
      title: "5 Set Stylish Cotton Baby Dress Combo",
      titleBn: "৫ সেট স্টাইলিশ কটন বেবি ড্রেস",
      slug: "5-set-stylish-cotton-baby-dress",
      brand: "Babyzee",
      categoryId: topMap.get("boys-girls"),
      subCategoryId: subMap.get("baby-dress-set"),
      description: "Breathable combed cotton 5-piece printed baby shirt & shorts summer/all-season combo.",
      tags: ["dress", "cotton", "boys", "girls", "combo"],
      isFeatured: true,
      isDeal: true,
      images: [{ publicId: "demo/dress", url: "/demo/baby-dress.svg", alt: "5 Set Baby Dress" }],
      variants: [
        { sku: "BZ-DRS-MIX-6M", color: "Multi Pastel", colorHex: "#F9A8D4", size: "0-6M", costPrice: 640, regularPrice: 1500, salePrice: 999, stock: 30 },
        { sku: "BZ-DRS-MIX-12M", color: "Multi Pastel", colorHex: "#F9A8D4", size: "6-12M", costPrice: 660, regularPrice: 1500, salePrice: 999, stock: 24 },
      ],
    },
    {
      title: "3D Transparent Gear Police Car with Light & Music",
      titleBn: "থ্রিডি ট্রান্সপারেন্ট গিয়ার লাইট ও মিউজিক্যাল কার",
      slug: "3d-transparent-gear-police-car",
      brand: "PlayJoy",
      categoryId: topMap.get("toys-gifts"),
      subCategoryId: subMap.get("musical-light-toys"),
      description: "Safe rounded-edge transparent mechanical gear toy car with colorful LED lights and gentle music.",
      tags: ["toy", "car", "music", "gift"],
      isFeatured: false,
      isDeal: true,
      images: [{ publicId: "demo/toycar", url: "/demo/toy-car.svg", alt: "3D Gear Police Car" }],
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
