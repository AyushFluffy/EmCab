/** Sends email through the SMTP server set in backend/.env (SMTP_HOST etc.). */
const nodemailer = require('nodemailer');
const config = require('../config/env');

let transport = null;

const mailEnabled = () => !!config.smtp.host;

async function sendMail({ to, subject, text, html }) {
  if (!transport) {
    const { host, port, user, pass } = config.smtp;
    transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: user ? { user, pass } : undefined });
  }
  await transport.sendMail({ from: config.mailFrom, to, subject, text, html });
}

module.exports = { mailEnabled, sendMail };
