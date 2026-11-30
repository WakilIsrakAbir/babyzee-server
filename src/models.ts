import mongoose, { Schema, Types } from "mongoose";

export type UserRole = "customer" | "admin";
export type SaleChannel = "pos" | "online" | "whatsapp";
export type SaleStatus =
  | "pending"
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "returned";

export interface IAddress {
  label: string;
  area: string;
  city: string;
  fullAddress: string;
  isDefault?: boolean;
}

export interface IUser {
  _id: Types.ObjectId;
  name: string;
  phone?: string;
  email?: string;
  passwordHash?: string;
  role: UserRole;
  addresses: IAddress[];
  wishlist: Types.ObjectId[];
  dueBalance: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICategory {
  _id: Types.ObjectId;
  name: string;
  nameBn?: string;
  slug: string;
  parentId?: Types.ObjectId | null;
  imagePublicId?: string;
  imageUrl?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface IProductImage {
  publicId: string;
  url: string;
  alt?: string;
  color?: string;
}

export interface IProductVariant {
  sku: string;
  barcode?: string;
  color?: string;
  colorHex?: string;
  size?: string;
  costPrice: number;
  regularPrice: number;
  salePrice?: number;
  stock: number;
}

export interface IProduct {
  _id: Types.ObjectId;
  title: string;
  titleBn?: string;
  slug: string;
  brand?: string;
  categoryId: Types.ObjectId;
  subCategoryId?: Types.ObjectId | null;
  description?: string;
  shippingInfo?: string;
  tags: string[];
  isFeatured: boolean;
  isDeal: boolean;
  isActive: boolean;
  images: IProductImage[];
  variants: IProductVariant[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ISaleItem {
  productId: Types.ObjectId;
  sku: string;
  barcode?: string;
  title: string;
  color?: string;
  size?: string;
  imageUrl?: string;
  qty: number;
  unitCost: number;
  unitPrice: number;
  lineDiscount: number;
  lineTotal: number;
}

export interface ISale {
  _id: Types.ObjectId;
  invoiceNo: string;
  channel: SaleChannel;
  status: SaleStatus;
  shiftId?: Types.ObjectId | null;
  customerId?: Types.ObjectId | null;
  customerSnapshot: {
    name?: string;
    phone?: string;
    address?: string;
    city?: string;
  };
  items: ISaleItem[];
  subtotal: number;
  discountType: "percent" | "flat";
  discountValue: number;
  discountAmount: number;
  deliveryFee: number;
  rounding: number;
  grandTotal: number;
  payments: {
    cash: number;
    bkash: number;
    nagad: number;
    card: number;
    cod: number;
    paidTotal: number;
    dueAmount: number;
    dueCollected: number;
    changeGiven: number;
  };
  profitSnapshot: {
    totalCost: number;
    grossProfit: number;
  };
  whatsappMeta?: {
    clickedAt?: Date;
    sourcePage?: string;
    rawText?: string;
  };
  couponCode?: string;
  notes?: string;
  createdBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IShift {
  _id: Types.ObjectId;
  cashierId: Types.ObjectId;
  cashierName: string;
  openedAt: Date;
  closedAt?: Date | null;
  status: "open" | "closed";
  openingFloat: number;
  expectedCash: number;
  countedCash?: number;
  variance?: number;
  totals: {
    cash: number;
    bkash: number;
    nagad: number;
    card: number;
    salesCount: number;
    grossSales: number;
    discounts: number;
    dueCreated: number;
    dueCollected: number;
  };
  notes?: string;
}

export interface IExpense {
  _id: Types.ObjectId;
  title: string;
  category:
    | "rent"
    | "salary"
    | "courier"
    | "packaging"
    | "marketing"
    | "inventory_purchase"
    | "utility"
    | "other";
  amount: number;
  paymentMethod: "cash" | "bkash" | "nagad" | "card";
  date: Date;
  note?: string;
  createdBy?: Types.ObjectId | null;
}

export interface ICoupon {
  _id: Types.ObjectId;
  code: string;
  type: "percent" | "flat";
  value: number;
  minOrder: number;
  maxDiscount?: number;
  expiresAt?: Date | null;
  isActive: boolean;
  usedCount: number;
}

export interface IHeldCart {
  _id: Types.ObjectId;
  label: string;
  cashierId: Types.ObjectId;
  items: Array<{
    productId: Types.ObjectId;
    sku: string;
    qty: number;
    lineDiscount?: number;
  }>;
  customerPhone?: string;
  customerName?: string;
  discountType: "percent" | "flat";
  discountValue: number;
  createdAt: Date;
}

export interface IHeroBanner {
  _id: Types.ObjectId;
  title: string;
  imageUrl: string;
  publicId?: string;
  linkUrl: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ISiteMedia {
  headerLogoUrl: string;
  winterDealsUrl: string;
  babyBoySetUrl: string;
  newbornComboUrl: string;
  retailStoreUrl: string;
  newArrivalsUrl: string;
  letsPlayUrl: string;
  seasonalLookbookUrl: string;
}

export interface ISiteConfig {
  _id: string;
  showOutOfStockProducts: boolean;
  media: ISiteMedia;
}

export const DEFAULT_SITE_MEDIA: ISiteMedia = {
  headerLogoUrl: "/logo-babyzee.svg",
  winterDealsUrl: "https://babyzeebd.com/wp-content/uploads/2022/05/iStock-1072547000.jpg",
  babyBoySetUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Baby-Complete-Set.jpg",
  newbornComboUrl: "https://babyzeebd.com/wp-content/uploads/2025/10/Newborn-840x1050.webp",
  retailStoreUrl: "https://babyzeebd.com/wp-content/uploads/2022/05/pexels-karolina-grabowska-4964494.webp",
  newArrivalsUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/New-Products.jpg",
  letsPlayUrl: "https://babyzeebd.com/wp-content/uploads/2025/11/Lets-Play.jpg",
  seasonalLookbookUrl: "https://babyzeebd.com/wp-content/uploads/2022/05/pexels-cottonbro-8141984.jpg",
};

const CounterSchema = new Schema<{ _id: string; seq: number }>(
  { _id: { type: String, required: true }, seq: { type: Number, default: 0 } },
  { versionKey: false }
);

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, unique: true, sparse: true, trim: true },
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    passwordHash: { type: String },
    role: { type: String, enum: ["customer", "admin"], default: "customer", index: true },
    addresses: [
      {
        label: { type: String, default: "Home" },
        area: { type: String, default: "" },
        city: { type: String, default: "Dhaka" },
        fullAddress: { type: String, required: true },
        isDefault: { type: Boolean, default: false },
      },
    ],
    wishlist: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    dueBalance: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

const CategorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, trim: true },
    nameBn: { type: String, trim: true, default: "" },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    parentId: { type: Schema.Types.ObjectId, ref: "Category", default: null, index: true },
    imagePublicId: { type: String, default: "" },
    imageUrl: { type: String, default: "" },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false }
);

const ProductSchema = new Schema<IProduct>(
  {
    title: { type: String, required: true, trim: true },
    titleBn: { type: String, trim: true, default: "" },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    brand: { type: String, trim: true, default: "Babyzee" },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    subCategoryId: { type: Schema.Types.ObjectId, ref: "Category", default: null, index: true },
    description: { type: String, default: "" },
    shippingInfo: {
      type: String,
      default: "Inside Dhaka 24-48 hours (৳70). Outside Dhaka 2-4 business days (৳130). 7-day easy return.",
    },
    tags: [{ type: String, trim: true }],
    isFeatured: { type: Boolean, default: false },
    isDeal: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    images: [
      {
        publicId: { type: String, required: true },
        url: { type: String, required: true },
        alt: { type: String, default: "" },
        color: { type: String, default: "" },
      },
    ],
    variants: [
      {
        sku: { type: String, required: true, uppercase: true, trim: true },
        barcode: { type: String, trim: true },
        color: { type: String, trim: true, default: "" },
        colorHex: { type: String, trim: true, default: "" },
        size: { type: String, trim: true, default: "" },
        costPrice: { type: Number, required: true, min: 0 },
        regularPrice: { type: Number, required: true, min: 0 },
        salePrice: { type: Number, min: 0 },
        stock: { type: Number, required: true, min: 0, default: 0 },
      },
    ],
  },
  { timestamps: true, versionKey: false }
);

ProductSchema.index({ "variants.sku": 1 }, { unique: true, sparse: true });
ProductSchema.index({ "variants.barcode": 1 }, { unique: true, sparse: true });
ProductSchema.index({ isActive: 1, isDeal: 1, isFeatured: 1 });
ProductSchema.index({ title: "text", titleBn: "text", brand: "text", tags: "text" });

const SaleSchema = new Schema<ISale>(
  {
    invoiceNo: { type: String, required: true, unique: true },
    channel: { type: String, enum: ["pos", "online", "whatsapp"], required: true },
    status: {
      type: String,
      enum: ["pending", "confirmed", "packed", "shipped", "delivered", "completed", "cancelled", "returned"],
      default: "pending",
      index: true,
    },
    shiftId: { type: Schema.Types.ObjectId, ref: "Shift", default: null, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    customerSnapshot: {
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      address: { type: String, default: "" },
      city: { type: String, default: "" },
    },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
        sku: { type: String, required: true },
        barcode: { type: String, default: "" },
        title: { type: String, required: true },
        color: { type: String, default: "" },
        size: { type: String, default: "" },
        imageUrl: { type: String, default: "" },
        qty: { type: Number, required: true, min: 1 },
        unitCost: { type: Number, required: true, min: 0 },
        unitPrice: { type: Number, required: true, min: 0 },
        lineDiscount: { type: Number, default: 0, min: 0 },
        lineTotal: { type: Number, required: true, min: 0 },
      },
    ],
    subtotal: { type: Number, required: true, min: 0 },
    discountType: { type: String, enum: ["percent", "flat"], default: "flat" },
    discountValue: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    deliveryFee: { type: Number, default: 0, min: 0 },
    rounding: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true, min: 0 },
    payments: {
      cash: { type: Number, default: 0, min: 0 },
      bkash: { type: Number, default: 0, min: 0 },
      nagad: { type: Number, default: 0, min: 0 },
      card: { type: Number, default: 0, min: 0 },
      cod: { type: Number, default: 0, min: 0 },
      paidTotal: { type: Number, default: 0, min: 0 },
      dueAmount: { type: Number, default: 0, min: 0 },
      dueCollected: { type: Number, default: 0, min: 0 },
      changeGiven: { type: Number, default: 0, min: 0 },
    },
    profitSnapshot: {
      totalCost: { type: Number, default: 0 },
      grossProfit: { type: Number, default: 0 },
    },
    whatsappMeta: {
      clickedAt: { type: Date },
      sourcePage: { type: String },
      rawText: { type: String },
    },
    couponCode: { type: String },
    notes: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false }
);

SaleSchema.index({ createdAt: -1, channel: 1 });
SaleSchema.index({ "customerSnapshot.phone": 1 });

const ShiftSchema = new Schema<IShift>(
  {
    cashierId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    cashierName: { type: String, required: true },
    openedAt: { type: Date, default: Date.now },
    closedAt: { type: Date, default: null },
    status: { type: String, enum: ["open", "closed"], default: "open", index: true },
    openingFloat: { type: Number, required: true, min: 0 },
    expectedCash: { type: Number, default: 0 },
    countedCash: { type: Number },
    variance: { type: Number },
    totals: {
      cash: { type: Number, default: 0 },
      bkash: { type: Number, default: 0 },
      nagad: { type: Number, default: 0 },
      card: { type: Number, default: 0 },
      salesCount: { type: Number, default: 0 },
      grossSales: { type: Number, default: 0 },
      discounts: { type: Number, default: 0 },
      dueCreated: { type: Number, default: 0 },
      dueCollected: { type: Number, default: 0 },
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true, versionKey: false }
);

const ExpenseSchema = new Schema<IExpense>(
  {
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ["rent", "salary", "courier", "packaging", "marketing", "inventory_purchase", "utility", "other"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, enum: ["cash", "bkash", "nagad", "card"], default: "cash" },
    date: { type: Date, default: Date.now, index: true },
    note: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false }
);

const CouponSchema = new Schema<ICoupon>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    type: { type: String, enum: ["percent", "flat"], required: true },
    value: { type: Number, required: true, min: 0 },
    minOrder: { type: Number, default: 0, min: 0 },
    maxDiscount: { type: Number, min: 0 },
    expiresAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    usedCount: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false }
);

const HeldCartSchema = new Schema<IHeldCart>(
  {
    label: { type: String, required: true, trim: true },
    cashierId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
        sku: { type: String, required: true },
        qty: { type: Number, required: true, min: 1 },
        lineDiscount: { type: Number, default: 0 },
      },
    ],
    customerPhone: { type: String, default: "" },
    customerName: { type: String, default: "" },
    discountType: { type: String, enum: ["percent", "flat"], default: "flat" },
    discountValue: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);
// Auto-expire suspended POS bills after 7 days to protect Atlas M0 512 MB cap
HeldCartSchema.index({ createdAt: 1 }, { expireAfterSeconds: 604800 });

const HeroBannerSchema = new Schema<IHeroBanner>(
  {
    title: { type: String, required: true, trim: true },
    imageUrl: { type: String, required: true, trim: true },
    publicId: { type: String, default: "" },
    linkUrl: { type: String, default: "/shop" },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false }
);

const SiteConfigSchema = new Schema<ISiteConfig>(
  {
    _id: { type: String, default: "main" },
    showOutOfStockProducts: { type: Boolean, default: true },
    media: {
      headerLogoUrl: { type: String, default: DEFAULT_SITE_MEDIA.headerLogoUrl },
      winterDealsUrl: { type: String, default: DEFAULT_SITE_MEDIA.winterDealsUrl },
      babyBoySetUrl: { type: String, default: DEFAULT_SITE_MEDIA.babyBoySetUrl },
      newbornComboUrl: { type: String, default: DEFAULT_SITE_MEDIA.newbornComboUrl },
      retailStoreUrl: { type: String, default: DEFAULT_SITE_MEDIA.retailStoreUrl },
      newArrivalsUrl: { type: String, default: DEFAULT_SITE_MEDIA.newArrivalsUrl },
      letsPlayUrl: { type: String, default: DEFAULT_SITE_MEDIA.letsPlayUrl },
      seasonalLookbookUrl: { type: String, default: DEFAULT_SITE_MEDIA.seasonalLookbookUrl },
    },
  },
  { timestamps: true, versionKey: false }
);

export const Counter =
  (mongoose.models.Counter as mongoose.Model<{ _id: string; seq: number }>) ||
  mongoose.model<{ _id: string; seq: number }>("Counter", CounterSchema);
export const User =
  (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>("User", UserSchema);
export const Category =
  (mongoose.models.Category as mongoose.Model<ICategory>) ||
  mongoose.model<ICategory>("Category", CategorySchema);
export const Product =
  (mongoose.models.Product as mongoose.Model<IProduct>) ||
  mongoose.model<IProduct>("Product", ProductSchema);
export const Sale =
  (mongoose.models.Sale as mongoose.Model<ISale>) || mongoose.model<ISale>("Sale", SaleSchema);
export const Shift =
  (mongoose.models.Shift as mongoose.Model<IShift>) || mongoose.model<IShift>("Shift", ShiftSchema);
export const Expense =
  (mongoose.models.Expense as mongoose.Model<IExpense>) ||
  mongoose.model<IExpense>("Expense", ExpenseSchema);
export const Coupon =
  (mongoose.models.Coupon as mongoose.Model<ICoupon>) ||
  mongoose.model<ICoupon>("Coupon", CouponSchema);
export const HeldCart =
  (mongoose.models.HeldCart as mongoose.Model<IHeldCart>) ||
  mongoose.model<IHeldCart>("HeldCart", HeldCartSchema);
export const HeroBanner =
  (mongoose.models.HeroBanner as mongoose.Model<IHeroBanner>) ||
  mongoose.model<IHeroBanner>("HeroBanner", HeroBannerSchema);
export const SiteConfig =
  (mongoose.models.SiteConfig as mongoose.Model<ISiteConfig>) ||
  mongoose.model<ISiteConfig>("SiteConfig", SiteConfigSchema);
