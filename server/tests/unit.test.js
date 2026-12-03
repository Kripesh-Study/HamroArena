const { priceForSlot, priceForRange, refundForCancellation, applyBps } = require('../src/utils/pricing');
const { overlaps, overlapsWithBuffer } = require('../src/utils/overlap');
const { computeStandings } = require('../src/utils/standings');
const { kathmanduToUTC, kathmanduParts, weekdayKeyForDateStr } = require('../src/utils/timezone');
const { generateSlots } = require('../src/services/availabilityService');
const { smtpConfigFromEnv, isSmtpConfigured, buildTransportOptions } = require('../src/utils/email');

const facility = {
  basePricePaisa: 150000,
  weekendMultiplierBps: 12000,
  peak: { peakStartHour: 17, peakEndHour: 21, peakMultiplierBps: 13000 },
  slotDurationMinutes: 60,
  bufferMinutes: 10,
  operatingHours: {
    mon: { open: '06:00', close: '22:00', closed: false },
    tue: { open: '06:00', close: '22:00', closed: false },
    wed: { open: '06:00', close: '22:00', closed: false },
    thu: { open: '06:00', close: '22:00', closed: false },
    fri: { open: '06:00', close: '22:00', closed: false },
    sat: { open: '06:00', close: '22:00', closed: false },
    sun: { open: '06:00', close: '22:00', closed: false },
  },
};

describe('pricing', () => {
  it('applies basis points with integer rounding', () => {
    expect(applyBps(150000, 12000)).toBe(180000);
    expect(applyBps(99999, 12500)).toBe(124999);
  });

  it('weekday off-peak slot costs base price', () => {
    // 2026-12-07 is a Monday; 10:00 Kathmandu is off-peak.
    expect(weekdayKeyForDateStr('2026-12-07')).toBe('mon');
    const price = priceForSlot(facility, kathmanduToUTC('2026-12-07', '10:00'));
    expect(price.totalPaisa).toBe(150000);
    expect(price.adjustmentsPaisa).toBe(0);
    expect(price.currency).toBe('NPR');
  });

  it('weekend slot applies weekend multiplier', () => {
    // 2026-12-05 is a Saturday.
    expect(weekdayKeyForDateStr('2026-12-05')).toBe('sat');
    const price = priceForSlot(facility, kathmanduToUTC('2026-12-05', '10:00'));
    expect(price.totalPaisa).toBe(180000);
  });

  it('peak slot applies peak multiplier', () => {
    const price = priceForSlot(facility, kathmanduToUTC('2026-12-07', '18:00'));
    expect(price.totalPaisa).toBe(195000); // 150000 * 1.3
  });

  it('weekend + peak combine sequentially', () => {
    const price = priceForSlot(facility, kathmanduToUTC('2026-12-05', '18:00'));
    expect(price.totalPaisa).toBe(234000); // 150000*1.2=180000, *1.3=234000
    expect(price.basePaisa).toBe(150000);
    expect(price.adjustmentsPaisa).toBe(84000);
  });

  it('priceForRange sums slot chunks', () => {
    const price = priceForRange(facility, kathmanduToUTC('2026-12-07', '10:00'), kathmanduToUTC('2026-12-07', '12:00'));
    expect(price.totalPaisa).toBe(300000);
  });
});

describe('refund policy', () => {
  const start = new Date('2026-12-10T10:00:00Z');
  it('100% at >=24h', () => {
    const r = refundForCancellation(100000, start, new Date('2026-12-08T10:00:00Z'));
    expect(r.percent).toBe(100);
    expect(r.refundPaisa).toBe(100000);
  });
  it('50% between 6h and 24h', () => {
    const r = refundForCancellation(100000, start, new Date('2026-12-09T22:00:00Z'));
    expect(r.percent).toBe(50);
    expect(r.refundPaisa).toBe(50000);
  });
  it('0% under 6h', () => {
    const r = refundForCancellation(100000, start, new Date('2026-12-10T07:00:00Z'));
    expect(r.percent).toBe(0);
    expect(r.refundPaisa).toBe(0);
  });
});

describe('overlap helpers', () => {
  const t = (h, m = 0) => new Date(Date.UTC(2026, 11, 7, h, m));
  it('detects plain overlap', () => {
    expect(overlaps(t(10), t(11), t(10, 30), t(11, 30))).toBe(true);
    expect(overlaps(t(10), t(11), t(11), t(12))).toBe(false);
  });
  it('buffer-aware: exactly buffer apart does not conflict', () => {
    expect(overlapsWithBuffer(t(10), t(11), t(11, 10), t(12, 10), 10)).toBe(false);
  });
  it('buffer-aware: closer than buffer conflicts', () => {
    expect(overlapsWithBuffer(t(10), t(11), t(11, 5), t(12, 5), 10)).toBe(true);
  });
});

describe('timezone', () => {
  it('Kathmandu 06:00 equals UTC 00:15', () => {
    expect(kathmanduToUTC('2026-12-07', '06:00').toISOString()).toBe('2026-12-07T00:15:00.000Z');
  });
  it('parts round-trip', () => {
    const parts = kathmanduParts(kathmanduToUTC('2026-12-07', '18:30'));
    expect(parts.dateStr).toBe('2026-12-07');
    expect(parts.timeStr).toBe('18:30');
    expect(parts.dayKey).toBe('mon');
  });
});

describe('slot generation', () => {
  it('steps by duration + buffer within operating hours', () => {
    const { slots, closed } = generateSlots(facility, '2026-12-07');
    expect(closed).toBe(false);
    expect(slots[0].startTime).toBe('06:00');
    expect(slots[0].endTime).toBe('07:00');
    expect(slots[1].startTime).toBe('07:10');
    const last = slots[slots.length - 1];
    expect(last.endTime <= '22:00').toBe(true);
  });
  it('closed weekday yields no slots', () => {
    const closedFacility = { ...facility, operatingHours: { ...facility.operatingHours, mon: { open: '06:00', close: '22:00', closed: true } } };
    const { slots, closed } = generateSlots(closedFacility, '2026-12-07');
    expect(closed).toBe(true);
    expect(slots).toHaveLength(0);
  });
});

describe('email SMTP config', () => {
  it('is not configured without SMTP_HOST (dev log stub)', () => {
    expect(isSmtpConfigured(smtpConfigFromEnv({}))).toBe(false);
  });
  it('is configured when SMTP_HOST is set, defaulting port 587 STARTTLS', () => {
    const cfg = smtpConfigFromEnv({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'u', SMTP_PASS: 'p' });
    expect(isSmtpConfigured(cfg)).toBe(true);
    const opts = buildTransportOptions(cfg);
    expect(opts.port).toBe(587);
    expect(opts.secure).toBe(false);
    expect(opts.auth).toEqual({ user: 'u', pass: 'p' });
    expect(cfg.from).toBe('u');
  });
  it('port 465 uses implicit TLS and EMAIL_FROM wins', () => {
    const cfg = smtpConfigFromEnv({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', EMAIL_FROM: 'HamroArena <hi@example.com>' });
    expect(buildTransportOptions(cfg).secure).toBe(true);
    expect(buildTransportOptions(cfg).auth).toBeUndefined();
    expect(cfg.from).toBe('HamroArena <hi@example.com>');
  });
});

describe('standings', () => {
  it('computes points, diff, and rank from approved completed fixtures', () => {
    const participants = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }, { id: 'C', name: 'Gamma' }];
    const fixtures = [
      { participantAId: 'A', participantBId: 'B', scoreA: 3, scoreB: 1, status: 'completed', resultApproved: true },
      { participantAId: 'B', participantBId: 'C', scoreA: 2, scoreB: 2, status: 'completed', resultApproved: true },
      { participantAId: 'A', participantBId: 'C', scoreA: 0, scoreB: 5, status: 'completed', resultApproved: false }, // unapproved: ignored
      { participantAId: 'C', participantBId: 'A', scoreA: 1, scoreB: 0, status: 'scheduled', resultApproved: false }, // not played
    ];
    const rows = computeStandings(participants, fixtures);
    expect(rows[0].participantId).toBe('A');
    expect(rows[0].points).toBe(3);
    expect(rows[0].rank).toBe(1);
    const b = rows.find((r) => r.participantId === 'B');
    expect(b.played).toBe(2);
    expect(b.points).toBe(1);
    expect(b.scoreDiff).toBe(-2);
    const c = rows.find((r) => r.participantId === 'C');
    expect(c.played).toBe(1);
    expect(c.draws).toBe(1);
  });
});
