const request = require('supertest');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.ESEWA_ENV = 'sandbox';
process.env.ESEWA_PRODUCT_CODE = 'EPAYTEST';
process.env.ESEWA_SECRET_KEY = 'test-esewa-secret';
process.env.ALLOW_MOCK_PAYMENTS = 'true';

const { connectDB, disconnectDB } = require('../src/config/db');
const app = require('../src/app');
const User = require('../src/models/User');
const Sport = require('../src/models/Sport');
const Venue = require('../src/models/Venue');
const Facility = require('../src/models/Facility');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const Notification = require('../src/models/Notification');
const esewa = require('../src/services/payments/esewa');
const cardDemo = require('../src/services/payments/cardDemo');
const providerClient = require('../src/services/payments/providerClient');
const paymentService = require('../src/services/paymentService');
const { kathmanduParts, addDaysToDateStr, kathmanduToUTC } = require('../src/utils/timezone');
const { DEFAULT_HOURS } = require('../src/seed/seedData');

const ESEWA_SECRET = 'test-esewa-secret';

// --- Stubbed provider HTTP ---
// esewaStatus / khaltiLookupState are mutated per test.
let esewaStatusBody = { status: 'COMPLETE', total_amount: '1500.0', ref_id: 'REF-1' };
let esewaStatusError = false;

function stubResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body == null ? '' : JSON.stringify(body)),
  };
}

providerClient.setFetchForTests(async (url, options = {}) => {
  const u = String(url);
  if (u.includes('/api/epay/transaction/status/')) {
    if (esewaStatusError) throw new Error('socket timeout');
    const txn = new URL(u).searchParams.get('transaction_uuid') || 'txn';
    return stubResponse(200, { ...esewaStatusBody, ref_id: `REF-${txn}` });
  }
  return stubResponse(404, { detail: 'not found' });
});

let sport;
let facility;
let userToken;
let user2Token;
let user;

function futureSlot(daysAhead, time) {
  const todayStr = kathmanduParts(new Date()).dateStr;
  const dateStr = addDaysToDateStr(todayStr, daysAhead);
  const startAt = kathmanduToUTC(dateStr, time);
  const endAt = new Date(startAt.getTime() + 60 * 60000);
  return { dateStr, startAt: startAt.toISOString(), endAt: endAt.toISOString() };
}

async function createPendingBooking(token, daysAhead, time, paymentMethod) {
  const { startAt, endAt } = futureSlot(daysAhead, time);
  const res = await request(app).post('/api/v1/bookings')
    .set('Authorization', `Bearer ${token}`)
    .send({ facilityId: String(facility._id), sportId: String(sport._id), startAt, endAt, paymentMethod });
  expect(res.status).toBe(201);
  return res.body.data;
}

function signDecoded(decoded, secret = ESEWA_SECRET) {
  const names = decoded.signed_field_names.split(',');
  const message = names.map((n) => `${n}=${n === 'signed_field_names' ? decoded.signed_field_names : decoded[n]}`).join(',');
  return crypto.createHmac('sha256', secret).update(message).digest('base64');
}

function esewaReturnData(payment, overrides = {}, secret = ESEWA_SECRET) {
  const decoded = {
    transaction_code: 'TXN-CODE-1',
    status: 'COMPLETE',
    total_amount: '1,500.0', // formatted as eSewa may return it
    transaction_uuid: payment.providerRef,
    product_code: 'EPAYTEST',
    signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names',
    ...overrides,
  };
  decoded.signature = signDecoded(decoded, secret);
  return Buffer.from(JSON.stringify(decoded)).toString('base64');
}

beforeAll(async () => {
  await connectDB();
  sport = await Sport.create({ name: 'Futsal', slug: 'futsal', isActive: true });
  const hash = async (pw) => bcrypt.hash(pw, 10);
  user = await User.create({ name: 'Payer One', email: 'payer@test.local', passwordHash: await hash('Player@12345'), role: 'user' });
  await User.create({ name: 'Payer Two', email: 'payer2@test.local', passwordHash: await hash('Player@12345'), role: 'user' });
  const venue = await Venue.create({ name: 'Pay Venue', slug: 'pay-venue', city: 'Kathmandu', area: 'Baneshwor', operatingHours: DEFAULT_HOURS, status: 'active' });
  facility = await Facility.create({
    venueId: venue._id, name: 'Pay Court', slug: 'pay-court', supportedSports: [sport._id],
    facilityType: 'outdoor', slotDurationMinutes: 60, minDurationMinutes: 60, maxDurationMinutes: 180,
    bufferMinutes: 0, bookingLeadTimeMinutes: 0, maxAdvanceDays: 30, basePricePaisa: 150000,
    weekendMultiplierBps: 10000, operatingHours: DEFAULT_HOURS, status: 'active', amenities: ['lights'],
  });
  const login = async (email) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'Player@12345' });
    expect(res.status).toBe(200);
    return res.body.data.token;
  };
  userToken = await login('payer@test.local');
  user2Token = await login('payer2@test.local');
});

beforeEach(() => {
  esewaStatusBody = { status: 'COMPLETE', total_amount: '1500.0', ref_id: 'REF-1' };
  esewaStatusError = false;
  process.env.ALLOW_MOCK_PAYMENTS = 'true';
});

afterAll(async () => {
  providerClient.resetFetch();
  await disconnectDB();
});

describe('eSewa signature + money units', () => {
  it('paisa <-> rupee conversion is exact', () => {
    expect(esewa.paisaToRupeeString(150000)).toBe('1500.0');
    expect(esewa.paisaToRupeeString(150050)).toBe('1500.5');
    expect(esewa.paisaToRupeeString(150005)).toBe('1500.05');
    expect(esewa.parseRupeeToPaisa('1,000.0')).toBe(100000);
    expect(esewa.parseRupeeToPaisa('1500.50')).toBe(150050);
    expect(esewa.parseRupeeToPaisa('garbage')).toBeNull();
  });

  it('request signature matches manual HMAC over exact strings', () => {
    const sig = esewa.signRequest('s3cret', { totalAmount: '1500.0', transactionUuid: 'HA-ABC-1', productCode: 'EPAYTEST' });
    const expected = crypto.createHmac('sha256', 's3cret')
      .update('total_amount=1500.0,transaction_uuid=HA-ABC-1,product_code=EPAYTEST')
      .digest('base64');
    expect(sig).toBe(expected);
  });

  it('response verification accepts formatted total_amount "1,000.0"', () => {
    const decoded = {
      transaction_code: 'T1', status: 'COMPLETE', total_amount: '1,000.0',
      transaction_uuid: 'HA-X-1', product_code: 'EPAYTEST',
      signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names',
    };
    decoded.signature = signDecoded(decoded);
    expect(esewa.verifyResponseSignature(ESEWA_SECRET, decoded)).toBe(true);
    const tampered = { ...decoded, total_amount: '1,000.0', status: 'PENDING' };
    expect(esewa.verifyResponseSignature(ESEWA_SECRET, tampered)).toBe(false);
  });
});

describe('demo card units', () => {
  it('Luhn + expiry + CVC validation', () => {
    expect(cardDemo.luhnValid('4242424242424242')).toBe(true);
    expect(cardDemo.luhnValid('4242424242424241')).toBe(false);
    expect(cardDemo.validateDemoCard({ cardNumber: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' }).ok).toBe(true);
    expect(cardDemo.validateDemoCard({ cardNumber: '4242424242424241', expiry: '12/30', cvc: '123' }).ok).toBe(false);
    expect(cardDemo.validateDemoCard({ cardNumber: '4242424242424242', expiry: '01/20', cvc: '123' }).ok).toBe(false);
    expect(cardDemo.validateDemoCard({ cardNumber: '4242424242424242', expiry: '12/30', cvc: '12' }).ok).toBe(false);
  });

  it('test cards: 4242 approves, 4000...0002 declines, brand/last4 only', () => {
    const ok = cardDemo.validateDemoCard({ cardNumber: '4242 4242 4242 4242', expiry: '12/2030', cvc: '123' });
    expect(ok.ok).toBe(true);
    expect(ok.approved).toBe(true);
    expect(ok.last4).toBe('4242');
    expect(ok.brand).toBe('Visa');
    const declined = cardDemo.validateDemoCard({ cardNumber: '4000 0000 0000 0002', expiry: '12/30', cvc: '123' });
    expect(declined.ok).toBe(true);
    expect(declined.approved).toBe(false);
    expect(declined.declineReason).toBe('card_declined');
    const other = cardDemo.validateDemoCard({ cardNumber: '378282246310005', expiry: '12/30', cvc: '1234' });
    expect(other.approved).toBe(true);
    expect(other.brand).toBe('Amex');
  });
});

describe('providers availability (fail-closed)', () => {
  it('reports eSewa + demo card only', async () => {
    const res = await request(app).get('/api/v1/payments/providers');
    expect(res.status).toBe(200);
    expect(res.body.data.esewa.available).toBe(true);
    expect(res.body.data.esewa.env).toBe('sandbox');
    expect(res.body.data.cardDemo.available).toBe(true);
    expect(res.body.data.cardDemo.testMode).toBe(true);
    expect(res.body.data.khalti).toBeUndefined();
    expect(res.body.data.payAtVenue).toBeUndefined();
  });

  it('removed payment methods are rejected', async () => {
    for (const method of ['khalti', 'pay_at_venue', 'mock_dev']) {
      const { startAt, endAt } = futureSlot(2, '10:00');
      const res = await request(app).post('/api/v1/bookings')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ facilityId: String(facility._id), sportId: String(sport._id), startAt, endAt, paymentMethod: method });
      expect(res.status).toBe(400);
    }
    const khaltiInit = await request(app).post('/api/v1/payments/khalti/initiate')
      .set('Authorization', `Bearer ${userToken}`).send({ bookingId: '507f1f77bcf86cd799439011' });
    expect(khaltiInit.status).toBe(404);
  });

  it('demo card unavailable when ALLOW_MOCK_PAYMENTS=false', async () => {
    process.env.ALLOW_MOCK_PAYMENTS = 'false';
    const providers = await request(app).get('/api/v1/payments/providers');
    expect(providers.body.data.cardDemo.available).toBe(false);
    const { startAt, endAt } = futureSlot(3, '10:00');
    const res = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facility._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PROVIDER_UNAVAILABLE');
    const pay = await request(app).post('/api/v1/payments/card-demo/pay')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ bookingId: '507f1f77bcf86cd799439011', cardNumber: '4242424242424242', expiry: '12/30', cvc: '123' });
    expect(pay.status).toBe(400);
    expect(pay.body.error.code).toBe('PROVIDER_UNAVAILABLE');
  });
});

describe('demo card flow', () => {
  const payCard = (token, bookingId, cardNumber, extra = {}) => request(app).post('/api/v1/payments/card-demo/pay')
    .set('Authorization', `Bearer ${token}`)
    .send({ bookingId, cardNumber, expiry: '12/30', cvc: '123', ...extra });

  it('4242 approves: paid + confirmed, server amount, no PAN/CVC stored', async () => {
    const { booking } = await createPendingBooking(userToken, 16, '10:00', 'card_demo');
    const res = await payCard(userToken, booking._id, '4242 4242 4242 4242', { amountPaisa: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.outcome).toBe('paid');
    expect(res.body.data.payment.status).toBe('paid');
    expect(res.body.data.payment.amountPaisa).toBe(150000);
    expect(res.body.data.payment.cardLast4).toBe('4242');
    expect(res.body.data.payment.providerRef).toContain('CARD-DEMO-');
    expect(res.body.data.booking.status).toBe('confirmed');
    expect(res.body.data.booking.paymentStatus).toBe('paid');

    const stored = await Payment.findById(res.body.data.payment._id).lean();
    const storedBooking = await Booking.findById(booking._id).lean();
    const blob = JSON.stringify([stored, storedBooking]);
    expect(blob).not.toContain('4242424242424242');
    expect(blob).not.toContain('4242 4242');
    expect(blob).not.toContain('"cvc"');
    expect(JSON.stringify(stored.eventLog)).not.toContain('4242424242424242');

    const receipt = await request(app).get(`/api/v1/bookings/${booking._id}/receipt`).set('Authorization', `Bearer ${userToken}`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.data.payment.cardLast4).toBe('4242');
  });

  it('decline card fails payment, booking stays unpaid, retry succeeds', async () => {
    const { booking } = await createPendingBooking(userToken, 17, '10:00', 'card_demo');
    const declined = await payCard(userToken, booking._id, '4000 0000 0000 0002');
    expect(declined.status).toBe(200);
    expect(declined.body.data.outcome).toBe('declined');
    expect(declined.body.data.payment.status).toBe('failed');
    expect(declined.body.data.booking.status).toBe('pending_payment');
    expect(declined.body.data.booking.paymentStatus).toBe('unpaid');

    const retry = await payCard(userToken, booking._id, '4242424242424242');
    expect(retry.status).toBe(200);
    expect(retry.body.data.outcome).toBe('paid');
    const paidCount = await Payment.countDocuments({ bookingId: booking._id, status: 'paid' });
    expect(paidCount).toBe(1);
  });

  it('invalid Luhn / expired card -> 400, booking unpaid', async () => {
    const { booking } = await createPendingBooking(userToken, 18, '10:00', 'card_demo');
    const badLuhn = await payCard(userToken, booking._id, '4242424242424241');
    expect(badLuhn.status).toBe(400);
    expect(badLuhn.body.error.code).toBe('CARD_INVALID');
    const expired = await request(app).post('/api/v1/payments/card-demo/pay')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ bookingId: booking._id, cardNumber: '4242424242424242', expiry: '01/20', cvc: '123' });
    expect(expired.status).toBe(400);
    const b = await Booking.findById(booking._id);
    expect(b.paymentStatus).toBe('unpaid');
  });

  it('already-paid booking returns existing paid state (idempotent)', async () => {
    const { booking } = await createPendingBooking(userToken, 19, '10:00', 'card_demo');
    const first = await payCard(userToken, booking._id, '4242424242424242');
    expect(first.body.data.outcome).toBe('paid');
    const second = await payCard(userToken, booking._id, '4242424242424242');
    expect(second.status).toBe(200);
    expect(second.body.data.alreadyPaid).toBe(true);
    expect(second.body.data.payment.paidAt).toBe(first.body.data.payment.paidAt);
    const total = await Payment.countDocuments({ bookingId: booking._id });
    expect(total).toBe(1);
  });

  it('another user cannot pay with demo card on someone else booking', async () => {
    const { booking } = await createPendingBooking(userToken, 20, '10:00', 'card_demo');
    const res = await payCard(user2Token, booking._id, '4242424242424242');
    expect(res.status).toBe(403);
  });
});

describe('eSewa flow (mocked provider HTTP)', () => {
  it('initiate returns signed form fields', async () => {
    const { booking } = await createPendingBooking(userToken, 4, '10:00', 'esewa');
    const res = await request(app).post('/api/v1/payments/esewa/initiate')
      .set('Authorization', `Bearer ${userToken}`).send({ bookingId: booking._id });
    expect(res.status).toBe(201);
    expect(res.body.data.formAction).toContain('rc-epay.esewa.com.np');
    const fields = res.body.data.fields;
    expect(fields.product_code).toBe('EPAYTEST');
    expect(fields.total_amount).toBe('1500.0');
    expect(fields.signed_field_names).toBe('total_amount,transaction_uuid,product_code');
    const expected = crypto.createHmac('sha256', ESEWA_SECRET)
      .update(`total_amount=${fields.total_amount},transaction_uuid=${fields.transaction_uuid},product_code=${fields.product_code}`)
      .digest('base64');
    expect(fields.signature).toBe(expected);
  });

  it('COMPLETE + matching amount -> paid + confirmed; duplicate return single transition', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 5, '10:00', 'esewa');
    await request(app).post('/api/v1/payments/esewa/initiate').set('Authorization', `Bearer ${userToken}`).send({ bookingId: booking._id });
    const stored = await Payment.findById(payment._id);
    const data = esewaReturnData(stored);

    const ret = await request(app).get(`/api/v1/payments/esewa/return/${payment._id}?data=${encodeURIComponent(data)}`);
    expect(ret.status).toBe(302);
    expect(ret.headers.location).toContain('status=paid');

    const paidPayment = await Payment.findById(payment._id);
    expect(paidPayment.status).toBe('paid');
    expect(paidPayment.providerTxnId).toContain('REF-');
    const paidBooking = await Booking.findById(booking._id);
    expect(paidBooking.status).toBe('confirmed');
    expect(paidBooking.paymentStatus).toBe('paid');
    const paidAt = paidPayment.paidAt.getTime();

    const ret2 = await request(app).get(`/api/v1/payments/esewa/return/${payment._id}?data=${encodeURIComponent(data)}`);
    expect(ret2.status).toBe(302);
    const again = await Payment.findById(payment._id);
    expect(again.paidAt.getTime()).toBe(paidAt);
    const notes = await Notification.countDocuments({ relatedEntityId: String(booking._id), type: 'payment_paid' });
    expect(notes).toBe(1);
  });

  it('amount mismatch on status API -> NOT paid + flagged', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 6, '10:00', 'esewa');
    await request(app).post('/api/v1/payments/esewa/initiate').set('Authorization', `Bearer ${userToken}`).send({ bookingId: booking._id });
    esewaStatusBody = { status: 'COMPLETE', total_amount: '999.0', ref_id: 'REF-2' };
    const stored = await Payment.findById(payment._id);
    const data = esewaReturnData(stored);
    await request(app).get(`/api/v1/payments/esewa/return/${payment._id}?data=${encodeURIComponent(data)}`);
    const after = await Payment.findById(payment._id);
    expect(after.status).not.toBe('paid');
    expect(after.needsReview).toBe(true);
    expect(after.flagReason).toBe('amount_mismatch');
    const b = await Booking.findById(booking._id);
    expect(b.status).toBe('pending_payment');
  });

  it('bad signature -> NOT paid even when status API says COMPLETE', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 7, '10:00', 'esewa');
    await request(app).post('/api/v1/payments/esewa/initiate').set('Authorization', `Bearer ${userToken}`).send({ bookingId: booking._id });
    const stored = await Payment.findById(payment._id);
    const data = esewaReturnData(stored, {}, 'wrong-secret');
    await request(app).get(`/api/v1/payments/esewa/return/${payment._id}?data=${encodeURIComponent(data)}`);
    const after = await Payment.findById(payment._id);
    expect(after.status).not.toBe('paid');
    expect(after.flagReason).toBe('signature_failed');
  });

  it('status timeout -> stays pending (unknown), recheck later pays', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 8, '10:00', 'esewa');
    await request(app).post('/api/v1/payments/esewa/initiate').set('Authorization', `Bearer ${userToken}`).send({ bookingId: booking._id });
    esewaStatusError = true;
    const status1 = await request(app).get(`/api/v1/payments/${payment._id}/status`).set('Authorization', `Bearer ${userToken}`);
    expect(status1.body.data.payment.status).toBe('pending');
    esewaStatusError = false;
    const status2 = await request(app).post(`/api/v1/payments/${payment._id}/recheck`).set('Authorization', `Bearer ${userToken}`);
    expect(status2.body.data.payment.status).toBe('paid');
  });
});

describe('authorization + hold rules', () => {
  it('unauthorized user cannot initiate or read another user payment', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 13, '10:00', 'esewa');
    const init = await request(app).post('/api/v1/payments/esewa/initiate')
      .set('Authorization', `Bearer ${user2Token}`).send({ bookingId: booking._id });
    expect(init.status).toBe(403);
    const read = await request(app).get(`/api/v1/payments/${payment._id}`).set('Authorization', `Bearer ${user2Token}`);
    expect(read.status).toBe(403);
    const status = await request(app).get(`/api/v1/payments/${payment._id}/status`).set('Authorization', `Bearer ${user2Token}`);
    expect(status.status).toBe(403);
  });

  it('expired hold cannot start payment', async () => {
    const { startAt, endAt } = futureSlot(14, '10:00');
    const hold = await request(app).post('/api/v1/bookings/holds')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facility._id), sportId: String(sport._id), startAt, endAt });
    expect(hold.status).toBe(201);
    await Booking.updateOne({ _id: hold.body.data._id }, { $set: { holdExpiresAt: new Date(Date.now() - 60000) } });
    const checkout = await request(app).post('/api/v1/payments/checkout')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ bookingId: hold.body.data._id, provider: 'esewa' });
    expect(checkout.status).toBe(400);
    expect(checkout.body.error.code).toBe('HOLD_EXPIRED');
  });

  it('markPaid is idempotent at service level', async () => {
    const { booking, payment } = await createPendingBooking(userToken, 15, '10:00', 'esewa');
    const first = await paymentService.markPaid(payment._id, { rawStatus: 'COMPLETE' });
    expect(first.transitioned).toBe(true);
    const second = await paymentService.markPaid(payment._id, { rawStatus: 'COMPLETE' });
    expect(second.transitioned).toBe(false);
    const notes = await Notification.countDocuments({ relatedEntityId: String(booking._id), type: 'payment_paid' });
    expect(notes).toBe(1);
  });
});
