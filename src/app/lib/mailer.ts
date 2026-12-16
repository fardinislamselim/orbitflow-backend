// Nodemailer SMTP transporter and transactional email helper
import nodemailer from 'nodemailer';
import config from '../config';
import logger from './logger';

// const transporter = nodemailer.createTransport({
//   host: config.smtp.host,
//   port: config.smtp.port,
//   secure: config.smtp.port === 465,
//   auth: {
//     user: config.smtp.user,
//     pass: config.smtp.pass,
//   },
// });

// ? 
export const transporter = nodemailer.createTransport({
	service: "gmail", // Use any Service ID from the table below (matching is case-insensitive)
	auth: {
		user: config.smtp.user,
		pass: config.smtp.pass,
	},
});

export default transporter;
