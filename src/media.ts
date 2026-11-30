import { v2 as cloudinary } from "cloudinary";
import multer from "multer";
import { AppError } from "./db.js";

let configured = false;

function ensureCloudinary() {
  if (configured) return;
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError(
      500,
      "Cloudinary credentials missing. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
  configured = true;
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new AppError(400, "Only image files are allowed") as unknown as Error);
  },
});

export async function uploadBufferToWebp(
  buffer: Buffer,
  folder = "babyzee/products"
): Promise<{ publicId: string; url: string }> {
  ensureCloudinary();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        format: "webp",
        quality: "auto:good",
        transformation: [{ width: 1200, crop: "limit" }],
      },
      (error, result) => {
        if (error || !result) {
          return reject(new AppError(502, error?.message || "Cloudinary upload failed"));
        }
        resolve({
          publicId: result.public_id,
          url: result.secure_url,
        });
      }
    );
    stream.end(buffer);
  });
}

export async function destroyCloudinaryAsset(publicId?: string) {
  if (!publicId || publicId.startsWith("demo/")) return;
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    return;
  }
  ensureCloudinary();
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  } catch {
    // Do not block database deletion if asset was already removed manually
  }
}
