import type { UploadApiResponse } from "cloudinary";

import cloudinary from "../lib/cloudinary.js";
import AppError from "./AppError.js";
import { ERROR_CODES } from "../constants/errorCodes.js";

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

export const deletePreviousImage = async (publicId: string) => {
	await cloudinary.uploader.destroy(publicId);
};
