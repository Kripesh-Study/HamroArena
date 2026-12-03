const { kathmanduParts, isWeekendDateStr } = require('./timezone');

// All money is integer paisa (1 NPR = 100 paisa). Multipliers are basis
// points: 10000 = 1.0x, 12000 = 1.2x. No floats are stored.

function applyBps(paisa, bps) {
  return Math.round((paisa * bps) / 10000);
}

function isPeakHour(facility, hour) {
  const peak = facility.peak || {};
  if (peak.peakStartHour == null || peak.peakEndHour == null) return false;
  return hour >= peak.peakStartHour && hour < peak.peakEndHour;
}

// Price for a single slot starting at startAt (UTC Date).
function priceForSlot(facility, startAt) {
  const parts = kathmanduParts(startAt);
  const basePaisa = facility.basePricePaisa || 0;
  const lines = [{ label: 'Base price', amountPaisa: basePaisa }];
  let total = basePaisa;

  if (isWeekendDateStr(parts.dateStr) && facility.weekendMultiplierBps && facility.weekendMultiplierBps !== 10000) {
    const adjusted = applyBps(total, facility.weekendMultiplierBps);
    lines.push({ label: 'Weekend adjustment', amountPaisa: adjusted - total });
    total = adjusted;
  }
  if (isPeakHour(facility, parts.hour) && facility.peak && facility.peak.peakMultiplierBps && facility.peak.peakMultiplierBps !== 10000) {
    const adjusted = applyBps(total, facility.peak.peakMultiplierBps);
    lines.push({ label: 'Peak hour adjustment', amountPaisa: adjusted - total });
    total = adjusted;
  }
  return {
    basePaisa,
    adjustmentsPaisa: total - basePaisa,
    totalPaisa: total,
    currency: 'NPR',
    lines,
  };
}

// Price for a booking range: sum of per-slot prices for each slot-sized
// chunk starting at startAt, stepping by slotDurationMinutes.
function priceForRange(facility, startAt, endAt) {
  const slotMs = (facility.slotDurationMinutes || 60) * 60 * 1000;
  const durationMs = endAt.getTime() - startAt.getTime();
  const chunks = Math.max(1, Math.ceil(durationMs / slotMs));
  let basePaisa = 0;
  let totalPaisa = 0;
  const lines = [];
  for (let i = 0; i < chunks; i += 1) {
    const chunkStart = new Date(startAt.getTime() + i * slotMs);
    const p = priceForSlot(facility, chunkStart);
    basePaisa += p.basePaisa;
    totalPaisa += p.totalPaisa;
    p.lines.forEach((l) => lines.push({ label: chunks > 1 ? `Slot ${i + 1}: ${l.label}` : l.label, amountPaisa: l.amountPaisa }));
  }
  return {
    basePaisa,
    adjustmentsPaisa: totalPaisa - basePaisa,
    totalPaisa,
    currency: 'NPR',
    lines,
  };
}

// Refund policy: >=24h before start 100%, 6-24h 50%, <6h 0%.
function refundForCancellation(totalPaisa, startAt, now = new Date()) {
  const hoursBefore = (startAt.getTime() - now.getTime()) / 3600000;
  let percent = 0;
  if (hoursBefore >= 24) percent = 100;
  else if (hoursBefore >= 6) percent = 50;
  return { percent, refundPaisa: Math.round((totalPaisa * percent) / 100), hoursBefore };
}

module.exports = { applyBps, isPeakHour, priceForSlot, priceForRange, refundForCancellation };
