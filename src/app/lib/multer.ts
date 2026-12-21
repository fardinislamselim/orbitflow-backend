import httpStatus from "http-status";
import multer from "multer";
import { ERROR_CODES } from "@/app/constants";
import AppError from "@/app/utils/AppError";

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(
        new AppError(
          httpStatus.BAD_REQUEST,
          "Unsupported file type. Allowed: PNG, JPEG, WEBP, PDF.",
          ERROR_CODES.UNSUPPORTED_FILE_TYPE,
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export default upload;
