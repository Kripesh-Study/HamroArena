const Notification = require('../models/Notification');
const { sendEmail } = require('./email');

async function notify(userId, { type, title, message, relatedEntityType, relatedEntityId, email }) {
  if (!userId) return null;
  const notification = await Notification.create({
    userId,
    type,
    title,
    message,
    relatedEntityType,
    relatedEntityId,
  });
  if (email) {
    await sendEmail({ to: email, subject: title, body: message });
  }
  return notification;
}

module.exports = { notify };
