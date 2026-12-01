import { NextFunction, Request, Response, Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User, UserRole } from "./models.js";
import { AppError, normalizeBdPhone } from "./db.js";

export interface AuthPayload {
  userId: string;
  role: UserRole;
  name: string;
}

export interface AuthedRequest extends Request {
  user?: AuthPayload;
}

const COOKIE_NAME = "babyzee_token";

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev_babyzee_secret_change_in_prod";
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: "7d" });
}

export function setAuthCookie(res: Response, token: string) {
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  return null;
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = jwt.verify(token, getJwtSecret()) as AuthPayload;
    } catch {
      req.user = undefined;
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) return next(new AppError(401, "Authentication required"));
  try {
    req.user = jwt.verify(token, getJwtSecret()) as AuthPayload;
    next();
  } catch {
    next(new AppError(401, "Invalid or expired session"));
  }
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (req.user?.role !== "admin") {
      return next(new AppError(403, "Admin access required"));
    }
    next();
  });
}

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().optional(),
  phone: z.string().min(10).max(20).optional(),
  password: z.string().min(6).max(100),
});

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});

const profileUpdateSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  phone: z.string().min(10).max(20).optional(),
  email: z.string().email().optional(),
  password: z.string().min(6).max(100).optional(),
  addresses: z
    .array(
      z.object({
        label: z.string().max(40),
        area: z.string().max(80),
        city: z.string().max(60),
        fullAddress: z.string().min(4).max(300),
        isDefault: z.boolean().optional(),
      })
    )
    .max(5)
    .optional(),
});

export const authRouter = Router();

authRouter.post("/register", async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    if (!body.email && !body.phone) {
      throw new AppError(400, "Provide email or phone number");
    }
    const phone = normalizeBdPhone(body.phone);
    const email = body.email?.toLowerCase().trim();

    const existing = await User.findOne({
      $or: [
        ...(email ? [{ email }] : []),
        ...(phone ? [{ phone }] : []),
      ],
    }).lean();
    if (existing) {
      throw new AppError(409, "Account already exists with this email or phone");
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const user = await User.create({
      name: body.name.trim(),
      email,
      phone,
      passwordHash,
      role: "customer",
    });

    const payload: AuthPayload = {
      userId: user._id.toString(),
      role: user.role,
      name: user.name,
    };
    const token = signToken(payload);
    setAuthCookie(res, token);

    res.status(201).json({
      ok: true,
      data: {
        token,
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          addresses: user.addresses,
          wishlist: user.wishlist,
          dueBalance: user.dueBalance,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const { identifier, password } = loginSchema.parse(req.body);
    const raw = identifier.trim();
    const isEmail = raw.includes("@");
    const query = isEmail
      ? { email: raw.toLowerCase() }
      : { phone: normalizeBdPhone(raw) };

    const user = await User.findOne(query);
    if (!user || !user.passwordHash) {
      throw new AppError(401, "Invalid credentials");
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, "Invalid credentials");
    }

    const payload: AuthPayload = {
      userId: user._id.toString(),
      role: user.role,
      name: user.name,
    };
    const token = signToken(payload);
    setAuthCookie(res, token);

    res.json({
      ok: true,
      data: {
        token,
        user: {
          _id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          addresses: user.addresses,
          wishlist: user.wishlist,
          dueBalance: user.dueBalance,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", (_req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie(COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
  });
  res.json({ ok: true, data: { loggedOut: true } });
});

authRouter.get("/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await User.findById(req.user!.userId)
      .select("-passwordHash")
      .populate({
        path: "wishlist",
        select: "title titleBn slug images variants isDeal",
      })
      .lean();
    if (!user) throw new AppError(404, "User not found");
    res.json({ ok: true, data: user });
  } catch (err) {
    next(err);
  }
});

authRouter.patch("/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = profileUpdateSchema.parse(req.body);
    const update: Record<string, unknown> = {};
    if (body.name) update.name = body.name.trim();
    if (body.phone) update.phone = normalizeBdPhone(body.phone);
    if (body.email) update.email = body.email.trim().toLowerCase();
    if (body.password) update.passwordHash = await bcrypt.hash(body.password, 10);
    if (body.addresses) update.addresses = body.addresses;

    const user = await User.findByIdAndUpdate(req.user!.userId, update, { new: true })
      .select("-passwordHash")
      .lean();
    res.json({ ok: true, data: user });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/wishlist/:productId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { productId } = req.params;
    const user = await User.findById(req.user!.userId);
    if (!user) throw new AppError(404, "User not found");

    const exists = user.wishlist.some((id) => id.toString() === productId);
    if (exists) {
      user.wishlist = user.wishlist.filter((id) => id.toString() !== productId);
    } else {
      user.wishlist.push(productId as never);
    }
    await user.save();

    res.json({
      ok: true,
      data: {
        saved: !exists,
        wishlist: user.wishlist,
      },
    });
  } catch (err) {
    next(err);
  }
});
