// Nodemailer SMTP transporter and transactional email helper
import nodemailer from "nodemailer";
import config from "../config";
import logger from "./logger";

export const transporter = nodemailer.createTransport({
	...(config.smtp.host
		? {
				host: config.smtp.host,
				port: config.smtp.port,
				secure: config.smtp.port === 465,
			}
		: { service: "gmail" }),
	auth: {
		user: config.smtp.user,
		pass: config.smtp.pass,
	},
});

export const sendEmail = async (
	to: string,
	subject: string,
	html: string,
): Promise<void> => {
	try {
		await transporter.sendMail({
			from: config.smtp.from,
			to,
			subject,
			html,
		});
		logger.info(`Email sent to ${to}`);
	} catch (error) {
		logger.error(`Failed to send email to ${to}:`, error);
		throw error;
	}
};

export default transporter;
