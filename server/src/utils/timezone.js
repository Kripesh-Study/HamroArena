// Asia/Kathmandu is UTC+05:45 with no DST, so fixed-offset math is exact.
const OFFSET_MINUTES = 345;
const OFFSET_MS = OFFSET_MINUTES * 60 * 1000;
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function pad(n) { return String(n).padStart(2, '0'); }

// Convert a Kathmandu local date ("YYYY-MM-DD") + time ("HH:MM") to a UTC Date.
function kathmanduToUTC(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MS);
}

// Kathmandu wall-clock parts for a UTC Date.
function kathmanduParts(date) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(), // 0=Sun
    dayKey: DAY_KEYS[shifted.getUTCDay()],
    dateStr: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    timeStr: `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`,
  };
}

function weekdayKeyForDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return DAY_KEYS[utc.getUTCDay()];
}

function isWeekendDateStr(dateStr) {
  const key = weekdayKeyForDateStr(dateStr);
  return key === 'sat' || key === 'sun';
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
}

function diffDays(fromDateStr, toDateStr) {
  const a = Date.parse(`${fromDateStr}T00:00:00Z`);
  const b = Date.parse(`${toDateStr}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function minutesOfDay(timeStr) {
  const [hh, mm] = timeStr.split(':').map(Number);
  return hh * 60 + mm;
}

function timeStrFromMinutes(mins) {
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

module.exports = {
  OFFSET_MINUTES,
  DAY_KEYS,
  kathmanduToUTC,
  kathmanduParts,
  weekdayKeyForDateStr,
  isWeekendDateStr,
  addDaysToDateStr,
  diffDays,
  minutesOfDay,
  timeStrFromMinutes,
};
