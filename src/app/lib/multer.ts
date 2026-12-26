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

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const unsupportedFileError = () =>
	new AppError(
		httpStatus.BAD_REQUEST,
		"Unsupported file type. Allowed: PNG, JPEG, WEBP, PDF.",
		ERROR_CODES.UNSUPPORTED_FILE_TYPE,
	);

// Inspect magic bytes so a renamed HTML/script file cannot pass as an image or PDF
const detectMimeFromMagicBytes = (buffer: Buffer): string | null => {
	if (
		buffer.length >= 8 &&
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47 &&
		buffer[4] === 0x0d &&
		buffer[5] === 0x0a &&
		buffer[6] === 0x1a &&
		buffer[7] === 0x0a
	) {
		return "image/png";
	}

	if (
		buffer.length >= 3 &&
		buffer[0] === 0xff &&
		buffer[1] === 0xd8 &&
		buffer[2] === 0xff
	) {
		return "image/jpeg";
	}

	if (
		buffer.length >= 12 &&
		buffer.toString("ascii", 0, 4) === "RIFF" &&
		buffer.toString("ascii", 8, 12) === "WEBP"
	) {
		return "image/webp";
	}

	if (buffer.length >= 5 && buffer.toString("ascii", 0, 5) === "%PDF-") {
		return "application/pdf";
	}

	return null;
};

// Memory storage that validates actual file content before accepting the upload
const sniffingStorage: multer.StorageEngine = {
	_handleFile: (_req, file, cb) => {
		const chunks: Buffer[] = [];
		let size = 0;
		let aborted = false;

		const fail = (error: Error) => {
			if (aborted) return;
			aborted = true;
			file.stream.resume();
			cb(error);
		};

		file.stream.on("data", (chunk: Buffer) => {
			if (aborted) return;
			size += chunk.length;
			if (size > MAX_FILE_SIZE) {
				fail(new multer.MulterError("LIMIT_FILE_SIZE"));
				return;
			}
			chunks.push(chunk);
		});

		file.stream.on("error", (error: Error) => fail(error));

		(file.stream as NodeJS.ReadableStream & { on(event: "limit", listener: () => void): unknown }).on(
			"limit",
			() => fail(new multer.MulterError("LIMIT_FILE_SIZE")),
		);

		file.stream.on("end", () => {
			if (aborted) return;

			const buffer = Buffer.concat(chunks, size);
			const detectedMime = detectMimeFromMagicBytes(buffer);

			if (!ALLOWED_MIME_TYPES.has(file.mimetype) || detectedMime !== file.mimetype) {
				fail(unsupportedFileError());
				return;
			}

			cb(null, { buffer, size });
		});
	},
	_removeFile: (_req, _file, cb) => cb(null),
};

const upload = multer({
	storage: sniffingStorage,
	limits: {
		fileSize: MAX_FILE_SIZE,
		files: 1,
	},
	fileFilter: (_req, file, cb) => {
		if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
			cb(unsupportedFileError());
			return;
		}
		cb(null, true);
	},
});

export default upload;
