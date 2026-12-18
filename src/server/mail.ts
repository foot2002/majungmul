import nodemailer from "nodemailer";

export function mailSettings() {
  const host = process.env["SMTP_HOST"]?.trim() || "";
  const port = Number(process.env["SMTP_PORT"] || 587);
  const user = process.env["SMTP_USER"]?.trim() || "";
  const pass = process.env["SMTP_PASS"]?.trim() || "";
  const from = process.env["MAIL_FROM"]?.trim() || user;
  return {
    host,
    port: Number.isInteger(port) && port > 0 ? port : 587,
    user,
    pass,
    from,
    secure: port === 465,
  };
}

export async function sendMail(input: { to: string; subject: string; text: string }) {
  const settings = mailSettings();
  if (!settings.host || !settings.from) {
    return { ok: false as const, error: "메일을 보낼 설정이 없어요. SMTP_HOST와 MAIL_FROM을 확인해 주세요." };
  }
  const transport = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
  });
  await transport.sendMail({
    from: settings.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
  });
  return { ok: true as const };
}
