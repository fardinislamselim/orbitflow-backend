import ejs from "ejs";
import path from "node:path";
import config from "../config/index.js";
import transporter from "../lib/mailer.js";

export const sentEmail = async (
  templateName: string,
  templateData: Record<string, unknown>,
  to: string,
  subject: string,
) => {
  const templatePath = path.join(
    process.cwd(),
    "src",
    "app",
    "templates",
    templateName,
  );

  const html = await ejs.renderFile(templatePath, templateData);

  await transporter.sendMail({
    from: config.smtp.user,
    to,
    subject,
    html,
  });
};
