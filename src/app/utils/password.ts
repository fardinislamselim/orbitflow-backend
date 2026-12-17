import bcrypt from "bcryptjs";
import config from "../config/index.js";

export const generateHashPassword = async (password: string) => {
	const hashedPassword = await bcrypt.hash(
		password,
		10,
	);

	return hashedPassword;
};

export const comparePassword = async (
	plainPassword: string,
	hashedPassword: string,
) => {
	return bcrypt.compare(plainPassword, hashedPassword);
};
