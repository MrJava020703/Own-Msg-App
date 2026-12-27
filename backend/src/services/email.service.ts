import { env } from '../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends transactional emails (verification, password reset, email change).
 * When SMTP credentials are not configured in development, logs the link clearly
 * to the server console so local testing works without external credentials.
 */
export async function sendEmail(message: EmailMessage): Promise<{ delivered: boolean; mode: 'smtp' | 'dev-log' }> {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    console.log('\n[EMAIL DEV LOG]');
    console.log(`  To:      ${message.to}`);
    console.log(`  Subject: ${message.subject}`);
    console.log(`  Body:    ${message.text}\n`);
    return { delivered: false, mode: 'dev-log' };
  }

  // Optional Resend/SMTP hook: dynamically import nodemailer only if installed.
  try {
    const mod = await import('nodemailer' as string).catch(() => null);
    if (!mod) {
      console.warn('[EMAIL] SMTP configured but nodemailer is not installed. Logging email instead.');
      console.log(`  To: ${message.to} | Subject: ${message.subject} | ${message.text}`);
      return { delivered: false, mode: 'dev-log' };
    }
    const transporter = mod.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 587,
      secure: env.SMTP_SECURE === 'true',
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { delivered: true, mode: 'smtp' };
  } catch (err) {
    console.error('[EMAIL] Failed to send email:', err);
    return { delivered: false, mode: 'dev-log' };
  }
}

export async function sendVerificationEmail(email: string, name: string, token: string) {
  const url = `${env.PUBLIC_APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return sendEmail({
    to: email,
    subject: 'Verify your Relay account',
    text: `Hi ${name},\n\nVerify your email by opening: ${url}\n\nThis link expires in 24 hours.`,
    html: `<p>Hi ${escapeHtml(name)},</p><p>Verify your email address by clicking the link below:</p><p><a href="${url}">${url}</a></p><p>This link expires in 24 hours.</p>`,
  });
}

export async function sendPasswordResetEmail(email: string, name: string, token: string) {
  const url = `${env.PUBLIC_APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  return sendEmail({
    to: email,
    subject: 'Reset your Relay password',
    text: `Hi ${name},\n\nReset your password using: ${url}\n\nThis link expires in 1 hour.`,
    html: `<p>Hi ${escapeHtml(name)},</p><p>Reset your password using the link below:</p><p><a href="${url}">${url}</a></p><p>This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>`,
  });
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
