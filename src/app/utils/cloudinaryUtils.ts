import type { UploadApiResponse } from "cloudinary";

import cloudinary from "../lib/cloudinary.js";
import AppError from "./AppError.js";
import { ERROR_CODES } from "../constants/errorCodes.js";

export type CloudinaryResourceType = "image" | "video" | "raw";

export const resolveCloudinaryResourceType = (
	mimeType?: string | null,
	fileUrl?: string | null,
): CloudinaryResourceType => {
	if (mimeType?.startsWith("video/") || fileUrl?.includes("/video/upload/")) {
		return "video";
	}
	if (
		mimeType?.startsWith("image/") ||
		fileUrl?.includes("/image/upload/")
	) {
		return "image";
	}
	if (mimeType === "application/pdf" || fileUrl?.includes("/raw/upload/")) {
		return "raw";
	}
	return "image";
};

export const uploadCloudinary = async (buffer: Buffer) => {
	const cloudinaryResult = await new Promise<UploadApiResponse>(
		(resolve, reject) => {
			cloudinary.uploader
				.upload_stream({ resource_type: "auto" }, async (error, result) => {
					if (error) {
						console.log(error);
						return reject(error);
					}

					if (!result) {
						return reject(
							new AppError(500, ERROR_CODES.CLOUDINARY_UPLOAD_FAILED),
						);
					}

					resolve(result);
				})
				.end(buffer);
		},
	);

	return cloudinaryResult;
};

export const deletePreviousImage = async (
	publicId: string,
	resourceType: CloudinaryResourceType = "image",
) => {
	await cloudinary.uploader.destroy(publicId, {
		resource_type: resourceType,
	});
};
