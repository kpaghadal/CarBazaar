// utils/mailer.js — SMTP mail transport, initialized lazily so email is optional.
import nodemailer from "nodemailer";

let transporter = null;

function getCredentials() {
  const user = String(process.env.SMTP_USER || process.env.EMAIL || "").trim();
  const smtpPassword = String(process.env.SMTP_PASS || "").replace(/\s/g, "");
  const legacyPassword = String(process.env.EMAIL_PASS || "").replace(/\s/g, "");

  return {
    user,
    pass: smtpPassword || legacyPassword,
    host: String(process.env.SMTP_HOST || "smtp.gmail.com").trim(),
    port: Number(process.env.SMTP_PORT || 465),
    secure: process.env.SMTP_SECURE
      ? String(process.env.SMTP_SECURE).trim().toLowerCase() === "true"
      : Number(process.env.SMTP_PORT || 465) === 465,
    from: String(process.env.MAIL_FROM || user).trim(),
  };
}

export function isMailConfigured() {
  const { user, pass, host, port, from } = getCredentials();
  return Boolean(user && pass && host && from && Number.isInteger(port) && port > 0 && port <= 65535);
}

export function getBookingNotificationEmail() {
  return String(
    process.env.BOOKING_NOTIFICATION_EMAIL ||
      process.env.EMAIL ||
      process.env.SMTP_USER ||
      ""
  ).trim();
}

function getTransporter() {
  if (!isMailConfigured()) return null;
  if (!transporter) {
    const { user, pass, host, port, secure } = getCredentials();
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: {
        user,
        pass,
      },
    });
  }
  return transporter;
}

export async function verifyMailConnection() {
  const tx = getTransporter();
  if (!tx) {
    throw new Error("SMTP settings are incomplete or invalid.");
  }
  await tx.verify();
}

export async function sendEmail(to, subject, text, html) {
  const tx = getTransporter();
  if (!tx) {
    throw new Error("SMTP settings are incomplete or invalid.");
  }
  const { from } = getCredentials();
  await tx.sendMail({
    from: `"CarBazaar" <${from}>`,
    to,
    subject,
    text,
    ...(html ? { html } : {}),
  });
}
