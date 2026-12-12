import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateEmail(raw) {
  const email = normalizeEmail(raw);
  if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  return { ok: true, email };
}

export function maskEmail(email) {
  const clean = normalizeEmail(email);
  if (!clean || !clean.includes('@')) return '';
  const [local, domain] = clean.split('@');
  if (local.length <= 2) {
    return `${local[0] || '*'}***@${domain}`;
  }
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(3, local.length - 2)))}@${domain}`;
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(email, code, salt) {
  return crypto
    .createHmac('sha256', salt)
    .update(`${normalizeEmail(email)}:${String(code).trim()}`)
    .digest('hex');
}

export function verifyOtpHash(email, code, salt, expectedHex) {
  if (!expectedHex) return false;
  const computed = Buffer.from(hashOtp(email, code, salt), 'hex');
  const expected = Buffer.from(String(expectedHex), 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

export function generateBackupRecoveryCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += chars[crypto.randomInt(0, chars.length)];
    }
    return out;
  };
  return `LUDO-${pick(4)}-${pick(4)}`;
}

export function parseDeviceLabel(userAgent) {
  const ua = String(userAgent || '');
  if (!ua) return 'Unknown Device';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iOS/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Device';
  return `${browser} on ${os}`;
}

export function getAuthProviderStatus() {
  const hasResend = Boolean(String(process.env.RESEND_API_KEY || '').trim());
  const hasBrevo = Boolean(String(process.env.BREVO_API_KEY || '').trim());
  const hasSmtp = Boolean(
    String(process.env.SMTP_USER || '').trim() && String(process.env.SMTP_PASS || '').trim()
  );
  const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const testMode = process.env.OTP_TEST_MODE === 'true';

  return {
    emailOtpEnabled: hasResend || hasBrevo || hasSmtp || testMode,
    providerName: hasResend
      ? 'resend'
      : hasBrevo
        ? 'brevo'
        : hasSmtp
          ? 'smtp'
          : testMode
            ? 'test'
            : 'none',
    googleEnabled: Boolean(googleClientId),
    googleClientId,
  };
}

let lastTestOtp = null;
export function getLastTestOtpForTests() {
  return lastTestOtp;
}

export async function sendOtpEmail({ to, code, purpose = 'Sign In' }) {
  const cleanTo = normalizeEmail(to);
  const subject = `Your Ludo King Royale OTP Code: ${code}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;background:#0a193d;color:#ffffff;border-radius:16px;border:2px solid #f7c331;">
      <h2 style="margin:0 0 8px;color:#fde047;">LUDO KING ROYALE</h2>
      <p style="margin:0 0 16px;color:#cbd5e1;font-size:14px;">Use this 6-digit verification code to complete <strong>${purpose}</strong>:</p>
      <div style="background:#06112b;border:1px solid #38bdf8;border-radius:12px;padding:16px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;color:#fde047;">
        ${code}
      </div>
      <p style="margin:16px 0 0;color:#94a3b8;font-size:12px;">
        This code expires in <strong>5 minutes</strong>. Never share this OTP with anyone.
      </p>
    </div>
  `;
  const text = `Your Ludo King Royale verification code for ${purpose} is ${code}. It expires in 5 minutes.`;

  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const brevoKey = String(process.env.BREVO_API_KEY || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const fromEmail = String(
    process.env.OTP_FROM_EMAIL || smtpUser || 'Ludo King Royale <onboarding@resend.dev>'
  ).trim();

  if (process.env.OTP_TEST_MODE === 'true') {
    lastTestOtp = { to: cleanTo, code, purpose, at: Date.now() };
    return { ok: true, provider: 'test' };
  }

  if (resendKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [cleanTo],
        subject,
        html,
        text,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Resend failed (${res.status}): ${errBody.slice(0, 120)}`);
    }
    return { ok: true, provider: 'resend' };
  }

  if (brevoKey) {
    const senderMatch = /^(.*)<([^>]+)>$/.exec(fromEmail);
    const sender = senderMatch
      ? { name: senderMatch[1].trim() || 'Ludo King Royale', email: senderMatch[2].trim() }
      : { name: 'Ludo King Royale', email: fromEmail };

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: cleanTo }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Brevo failed (${res.status}): ${errBody.slice(0, 120)}`);
    }
    return { ok: true, provider: 'brevo' };
  }

  if (smtpUser && smtpPass) {
    const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const port = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
    await transporter.sendMail({
      from: fromEmail,
      to: cleanTo,
      subject,
      text,
      html,
    });
    return { ok: true, provider: 'smtp' };
  }

  return {
    ok: false,
    notConfigured: true,
    error:
      'Email OTP sender is not configured on the server yet. Set RESEND_API_KEY, BREVO_API_KEY, or SMTP_USER/SMTP_PASS on Render, or use Google Sign-In / Quick Play.',
  };
}

export async function verifyGoogleIdToken(idToken, expectedClientId) {
  const token = String(idToken || '').trim();
  if (!token || !expectedClientId) {
    return { ok: false, error: 'Google Sign-In is not configured.' };
  }
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
  if (!res.ok) {
    return { ok: false, error: 'Google Sign-In verification failed.' };
  }
  const data = await res.json();
  if (data.aud !== expectedClientId) {
    return { ok: false, error: 'Google client ID mismatch.' };
  }
  const verified = data.email_verified === true || data.email_verified === 'true';
  if (!verified || !data.email) {
    return { ok: false, error: 'Google account email is not verified.' };
  }
  if (data.exp && Number(data.exp) * 1000 < Date.now()) {
    return { ok: false, error: 'Google sign-in token expired.' };
  }
  return {
    ok: true,
    sub: String(data.sub || ''),
    email: normalizeEmail(data.email),
    name: String(data.name || ''),
  };
}
