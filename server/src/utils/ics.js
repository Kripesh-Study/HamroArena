function formatIcsDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function buildIcs({ uid, title, description, location, startAt, endAt }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HamroArena//Booking//EN',
    'BEGIN:VEVENT',
    `UID:${uid}@hamroarena.local`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(startAt)}`,
    `DTEND:${formatIcsDate(endAt)}`,
    `SUMMARY:${title}`,
    description ? `DESCRIPTION:${String(description).replace(/\n/g, '\\n')}` : null,
    location ? `LOCATION:${location}` : null,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
}

module.exports = { buildIcs, formatIcsDate };
