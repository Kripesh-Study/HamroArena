const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'emails.log');

// Email delivery:
// - When SMTP_HOST is set, mail is sent through that SMTP server
//   (nodemailer). This is the production path: password-reset links and
//   booking notifications reach real inboxes.
// - When SMTP is not configured, messages are appended to
//   server/logs/emails.log instead, so local flows (e.g. password
//   reset) stay testable. That stub is for development only — in
//   production it means reset emails never arrive, so we log a loud
//   warning on every stubbed send.

function smtpConfigFromEnv(source = process.env) {
  return {
    host: source.SMTP_HOST || '',
    port: Number(source.SMTP_PORT || 587),
    user: source.SMTP_USER || '',
    pass: source.SMTP_PASS || '',
    from: source.EMAIL_FROM || source.SMTP_USER || 'HamroArena <no-reply@hamroarena.local>',
  };
}

function isSmtpConfigured(config) {
  return Boolean(config && config.host);
}

function buildTransportOptions(config) {
  const options = {
    host: config.host,
    port: config.port,
    // Port 465 is implicit TLS; 587/25 start plain and upgrade via STARTTLS.
    secure: config.port === 465,
    // Fail in seconds, not minutes, if the mail server is down — a
    // password-reset request must never hang on SMTP.
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };
  if (config.user || config.pass) {
    options.auth = { user: config.user, pass: config.pass };
  }
  return options;
}

let cachedTransporter = null;
function getTransporter() {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport(buildTransportOptions(smtpConfigFromEnv()));
  }
  return cachedTransporter;
}

async function logToFile({ to, subject, body }) {
  const entry = `[${new Date().toISOString()}] TO: ${to}\nSUBJECT: ${subject}\n${body}\n---\n`;
  try {
    await fs.promises.mkdir(LOG_DIR, { recursive: true });
    await fs.promises.appendFile(LOG_FILE, entry);
  } catch (err) {
    console.error('[email] failed to write email log', err.message);
  }
}

async function sendEmail({ to, subject, body }) {
  const config = smtpConfigFromEnv();
  if (!isSmtpConfigured(config)) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[email] SMTP not configured: message was logged to file, NOT delivered. Set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/EMAIL_FROM in the host env.');
    }
    await logToFile({ to, subject, body });
    return { delivered: false, stubbed: true };
  }
  try {
    const info = await getTransporter().sendMail({
      from: config.from,
      to,
      subject,
      text: body,
    });
    return { delivered: true, stubbed: false, messageId: info.messageId };
  } catch (err) {
    // Keep a file copy so the message (e.g. a reset link) is recoverable
    // by an admin, and surface the failure in server logs. Callers keep
    // their generic user-facing responses either way.
    console.error('[email] SMTP send failed', err.message);
    await logToFile({ to, subject, body });
    return { delivered: false, stubbed: false, error: err.message };
  }
}

module.exports = { sendEmail, LOG_FILE, smtpConfigFromEnv, isSmtpConfigured, buildTransportOptions };
