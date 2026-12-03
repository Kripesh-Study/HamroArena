const request = require('supertest');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.ALLOW_MOCK_PAYMENTS = 'true';

const { connectDB, disconnectDB } = require('../src/config/db');
const app = require('../src/app');
const User = require('../src/models/User');
const Sport = require('../src/models/Sport');
const Venue = require('../src/models/Venue');
const Facility = require('../src/models/Facility');
const Booking = require('../src/models/Booking');
const Competition = require('../src/models/Competition');
const Team = require('../src/models/Team');
const { kathmanduParts, addDaysToDateStr, kathmanduToUTC } = require('../src/utils/timezone');
const { DEFAULT_HOURS } = require('../src/seed/seedData');

let sport;
let venueA;
let venueB;
let facilityA;
let facilityB;
let adminToken;
let legacyStaffToken;
let userToken;
let user2Token;
let playerUser;

function futureSlot(daysAhead, time) {
  const todayStr = kathmanduParts(new Date()).dateStr;
  const dateStr = addDaysToDateStr(todayStr, daysAhead);
  const startAt = kathmanduToUTC(dateStr, time);
  const endAt = new Date(startAt.getTime() + 60 * 60000);
  return { dateStr, startAt: startAt.toISOString(), endAt: endAt.toISOString() };
}

beforeAll(async () => {
  await connectDB();

  sport = await Sport.create({ name: 'Futsal', slug: 'futsal', isActive: true });

  const hash = async (pw) => bcrypt.hash(pw, 10);
  await User.create({ name: 'Admin', email: 'admin@test.local', passwordHash: await hash('Admin@12345'), role: 'admin' });
  playerUser = await User.create({ name: 'Player One', email: 'one@test.local', passwordHash: await hash('Player@12345'), role: 'user' });
  await User.create({ name: 'Player Two', email: 'two@test.local', passwordHash: await hash('Player@12345'), role: 'user' });
  // Legacy account from the old role system, inserted raw to simulate an old DB.
  await User.collection.insertOne({
    name: 'Legacy Staff', email: 'legacy-staff@test.local', passwordHash: await hash('Staff@12345'),
    role: 'staff', status: 'active', createdAt: new Date(), updatedAt: new Date(),
  });

  venueA = await Venue.create({
    name: 'Venue A', slug: 'venue-a', city: 'Kathmandu', area: 'Baneshwor',
    operatingHours: DEFAULT_HOURS, status: 'active',
  });
  venueB = await Venue.create({
    name: 'Venue B', slug: 'venue-b', city: 'Lalitpur', area: 'Patan',
    operatingHours: DEFAULT_HOURS, status: 'active',
  });

  const facilityBase = {
    supportedSports: [sport._id], facilityType: 'outdoor', slotDurationMinutes: 60,
    minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 10,
    bookingLeadTimeMinutes: 0, maxAdvanceDays: 30, basePricePaisa: 150000,
    weekendMultiplierBps: 12000, operatingHours: DEFAULT_HOURS, status: 'active',
    amenities: ['lights'],
  };
  facilityA = await Facility.create({ ...facilityBase, venueId: venueA._id, name: 'Court A', slug: 'court-a' });
  facilityB = await Facility.create({ ...facilityBase, venueId: venueB._id, name: 'Court B', slug: 'court-b' });

  const login = async (email, password) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.data.token;
  };
  adminToken = await login('admin@test.local', 'Admin@12345');
  legacyStaffToken = await login('legacy-staff@test.local', 'Staff@12345');
  userToken = await login('one@test.local', 'Player@12345');
  user2Token = await login('two@test.local', 'Player@12345');
});

afterAll(async () => {
  await disconnectDB();
});

async function payDemoCard(token, bookingId, cardNumber = '4242 4242 4242 4242') {
  return request(app).post('/api/v1/payments/card-demo/pay')
    .set('Authorization', `Bearer ${token}`)
    .send({ bookingId, cardNumber, expiry: '12/30', cvc: '123' });
}

describe('health', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
  });
});

describe('auth', () => {
  it('register + me works and never leaks passwordHash', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'New User', email: 'new@test.local', password: 'Password@123',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe('new@test.local');
    expect(res.body.data.user.role).toBe('user');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    const token = res.body.data.token;
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('new@test.local');
    expect(JSON.stringify(me.body)).not.toContain('passwordHash');
  });

  it('login rejects wrong password', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'one@test.local', password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('me without token is 401', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
  });

  it('forgot + reset password flow works with dev token', async () => {
    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'one@test.local' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.data.devResetToken).toBeTruthy();
    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      token: forgot.body.data.devResetToken, newPassword: 'NewPlayer@123',
    });
    expect(reset.status).toBe(200);
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'one@test.local', password: 'NewPlayer@123' });
    expect(login.status).toBe(200);
    userToken = login.body.data.token;
    // restore original password for later tests
    const forgot2 = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'one@test.local' });
    await request(app).post('/api/v1/auth/reset-password').send({ token: forgot2.body.data.devResetToken, newPassword: 'Player@12345' });
    const login2 = await request(app).post('/api/v1/auth/login').send({ email: 'one@test.local', password: 'Player@12345' });
    userToken = login2.body.data.token;
  });
});

describe('availability and booking', () => {
  it('availability shows slots, then excludes a booked slot', async () => {
    // Facility slots step by 60min + 10min buffer from 06:00: 06:00, 07:10, 08:20, 09:30, ...
    const { dateStr, startAt, endAt } = futureSlot(2, '09:30');
    const before = await request(app).get(`/api/v1/facilities/${facilityA._id}/availability?date=${dateStr}`);
    expect(before.status).toBe(200);
    const slotBefore = before.body.data.slots.find((s) => s.startTime === '09:30');
    expect(slotBefore.status).toBe('available');
    expect(slotBefore.priceBreakdown.totalPaisa).toBeGreaterThan(0);

    const booked = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' });
    expect(booked.status).toBe(201);
    expect(booked.body.data.booking.status).toBe('pending_payment');
    expect(booked.body.data.booking.bookingCode).toBeTruthy();
    const paid = await payDemoCard(userToken, booked.body.data.booking._id);
    expect(paid.status).toBe(200);
    expect(paid.body.data.booking.status).toBe('confirmed');
    expect(paid.body.data.booking.paymentStatus).toBe('paid');

    const after = await request(app).get(`/api/v1/facilities/${facilityA._id}/availability?date=${dateStr}`);
    const slotAfter = after.body.data.slots.find((s) => s.startTime === '09:30');
    expect(slotAfter.status).toBe('booked');
  });

  it('concurrent double-booking: only one 201, other 409 SLOT_CONFLICT', async () => {
    const { startAt, endAt } = futureSlot(3, '12:00');
    const payload = { facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' };
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${userToken}`).send(payload),
      request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${user2Token}`).send(payload),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('SLOT_CONFLICT');
    const count = await Booking.countDocuments({
      facilityId: facilityA._id, startAt: new Date(startAt),
      status: { $in: ['confirmed', 'pending_payment', 'hold', 'checked_in'] },
    });
    expect(count).toBe(1);
  });

  it('hold then convert to booking works; second hold on same slot conflicts', async () => {
    const { startAt, endAt } = futureSlot(4, '14:00');
    const hold = await request(app).post('/api/v1/bookings/holds')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt });
    expect(hold.status).toBe(201);
    expect(hold.body.data.status).toBe('hold');

    const hold2 = await request(app).post('/api/v1/bookings/holds')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt });
    expect(hold2.status).toBe(409);

    const booking = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo', holdId: hold.body.data._id });
    expect(booking.status).toBe(201);
    expect(booking.body.data.booking.status).toBe('pending_payment');

    const confirm = await payDemoCard(userToken, booking.body.data.booking._id);
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.booking.status).toBe('confirmed');
    expect(confirm.body.data.booking.paymentStatus).toBe('paid');
  });

  it('expired hold frees the slot', async () => {
    const { startAt, endAt } = futureSlot(5, '16:00');
    const hold = await request(app).post('/api/v1/bookings/holds')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt });
    expect(hold.status).toBe(201);
    await Booking.updateOne({ _id: hold.body.data._id }, { $set: { holdExpiresAt: new Date(Date.now() - 60000) } });
    const booking = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' });
    expect(booking.status).toBe(201);
    const expired = await Booking.findById(hold.body.data._id);
    expect(expired.status).toBe('expired');
  });

  it('unauthorized user cannot view another user booking (403)', async () => {
    const mine = await request(app).get('/api/v1/bookings/me').set('Authorization', `Bearer ${userToken}`);
    expect(mine.status).toBe(200);
    const bookingId = mine.body.data.items[0]._id;
    const other = await request(app).get(`/api/v1/bookings/${bookingId}`).set('Authorization', `Bearer ${user2Token}`);
    expect(other.status).toBe(403);
  });

  it('cancel applies refund policy for paid booking >=24h (100%)', async () => {
    const { startAt, endAt } = futureSlot(6, '10:00');
    const created = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' });
    expect(created.status).toBe(201);
    await payDemoCard(userToken, created.body.data.booking._id);
    const total = created.body.data.booking.priceBreakdown.totalPaisa;
    const cancelled = await request(app).post(`/api/v1/bookings/${created.body.data.booking._id}/cancel`)
      .set('Authorization', `Bearer ${userToken}`).send({ reason: 'Change of plans' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('refund_pending');
    expect(cancelled.body.data.refundPaisa).toBe(total);
  });

  it('receipt and ICS endpoints respond', async () => {
    const mine = await request(app).get('/api/v1/bookings/me?status=confirmed').set('Authorization', `Bearer ${userToken}`);
    const bookingId = mine.body.data.items[0]._id;
    const receipt = await request(app).get(`/api/v1/bookings/${bookingId}/receipt`).set('Authorization', `Bearer ${userToken}`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.data.bookingCode).toBeTruthy();
    const ics = await request(app).get(`/api/v1/bookings/${bookingId}/ics`).set('Authorization', `Bearer ${userToken}`);
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.text).toContain('BEGIN:VCALENDAR');
  });

  it('demo card pay is idempotent (single paid transition, no double charge)', async () => {
    const { startAt, endAt } = futureSlot(7, '10:00');
    const created = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt, endAt, paymentMethod: 'card_demo' });
    const bookingId = created.body.data.booking._id;
    const first = await payDemoCard(userToken, bookingId);
    expect(first.status).toBe(200);
    expect(first.body.data.payment.status).toBe('paid');
    expect(first.body.data.payment.cardLast4).toBe('4242');
    const paidAt = first.body.data.payment.paidAt;
    const second = await payDemoCard(userToken, bookingId);
    expect(second.status).toBe(200);
    expect(second.body.data.alreadyPaid).toBe(true);
    expect(second.body.data.payment.paidAt).toBe(paidAt);
    const Payment = require('../src/models/Payment');
    const charges = await Payment.countDocuments({ bookingId, status: 'paid' });
    expect(charges).toBe(1);
    const booking = await Booking.findById(created.body.data.booking._id);
    expect(booking.status).toBe('confirmed');
    const Notification = require('../src/models/Notification');
    const paidNotes = await Notification.countDocuments({ relatedEntityId: String(booking._id), type: 'payment_paid' });
    expect(paidNotes).toBe(1);
  });
});

describe('two-role authorization (user/admin only)', () => {
  it('normal user cannot use admin endpoints; admin can manage any venue booking', async () => {
    const slotB = futureSlot(2, '12:00');
    const createdB = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityB._id), sportId: String(sport._id), startAt: slotB.startAt, endAt: slotB.endAt, paymentMethod: 'card_demo' });
    expect(createdB.status).toBe(201);
    await payDemoCard(userToken, createdB.body.data.booking._id);

    const denied = await request(app).post(`/api/v1/admin/bookings/${createdB.body.data.booking._id}/check-in`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(denied.status).toBe(403);

    const allowed = await request(app).post(`/api/v1/admin/bookings/${createdB.body.data.booking._id}/check-in`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.status).toBe('checked_in');

    const slotA = futureSlot(8, '10:00');
    const createdA = await request(app).post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ facilityId: String(facilityA._id), sportId: String(sport._id), startAt: slotA.startAt, endAt: slotA.endAt, paymentMethod: 'card_demo' });
    await payDemoCard(userToken, createdA.body.data.booking._id);
    const allowedA = await request(app).post(`/api/v1/admin/bookings/${createdA.body.data.booking._id}/check-in`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allowedA.status).toBe(200);
    expect(allowedA.body.data.status).toBe('checked_in');
  });

  it('user cannot access admin dashboard, users, or payments', async () => {
    for (const path of ['/api/v1/admin/dashboard', '/api/v1/admin/users', '/api/v1/admin/payments', '/api/v1/admin/venues', '/api/v1/admin/competitions']) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(403);
    }
    const ok = await request(app).get('/api/v1/admin/dashboard').set('Authorization', `Bearer ${adminToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toHaveProperty('bookingsThisWeek');
    expect(ok.body.data).toHaveProperty('revenuePaisaPaid');
  });

  it('legacy staff account is normalized to a normal user, never admin', async () => {
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${legacyStaffToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe('user');
    const dash = await request(app).get('/api/v1/admin/dashboard').set('Authorization', `Bearer ${legacyStaffToken}`);
    expect(dash.status).toBe(403);
  });

  it('admin role patch accepts only user/admin', async () => {
    const target = await User.findOne({ email: 'two@test.local' });
    for (const badRole of ['staff', 'competition_manager', 'customer']) {
      const res = await request(app).patch(`/api/v1/admin/users/${target._id}`)
        .set('Authorization', `Bearer ${adminToken}`).send({ role: badRole });
      expect(res.status).toBe(400);
    }
    const promote = await request(app).patch(`/api/v1/admin/users/${target._id}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ role: 'admin' });
    expect(promote.status).toBe(200);
    expect(promote.body.data.role).toBe('admin');
    const demote = await request(app).patch(`/api/v1/admin/users/${target._id}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ role: 'user' });
    expect(demote.status).toBe(200);
    expect(demote.body.data.role).toBe('user');
  });

  it('admin can create a booking for a user; it waits for payment', async () => {
    const slot = futureSlot(9, '10:00');
    const res = await request(app).post('/api/v1/admin/bookings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: String(playerUser._id), facilityId: String(facilityA._id), sportId: String(sport._id), startAt: slot.startAt, endAt: slot.endAt, paymentMethod: 'card_demo' });
    expect(res.status).toBe(201);
    expect(res.body.data.booking.status).toBe('pending_payment');
    expect(String(res.body.data.booking.createdByAdminId)).toBeTruthy();
    const paid = await payDemoCard(userToken, res.body.data.booking._id);
    expect(paid.body.data.booking.status).toBe('confirmed');
  });
});

describe('competitions', () => {
  it('rejects registration after deadline', async () => {
    const past = await Competition.create({
      title: 'Past Cup', slug: 'past-cup', sportId: sport._id, participantType: 'individual',
      registrationStartAt: new Date(Date.now() - 10 * 86400000),
      registrationEndAt: new Date(Date.now() - 1 * 86400000),
      capacity: 10, status: 'registration_open', visibility: 'public',
    });
    const res = await request(app).post(`/api/v1/competitions/${past._id}/register`)
      .set('Authorization', `Bearer ${userToken}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('REGISTRATION_CLOSED');
  });

  it('capacity overflow waitlists; duplicate registration 409', async () => {
    const comp = await Competition.create({
      title: 'Tiny Cup', slug: 'tiny-cup', sportId: sport._id, participantType: 'individual',
      registrationStartAt: new Date(Date.now() - 86400000),
      registrationEndAt: new Date(Date.now() + 7 * 86400000),
      capacity: 1, status: 'registration_open', visibility: 'public', registrationReviewMode: 'auto',
    });
    const first = await request(app).post(`/api/v1/competitions/${comp._id}/register`)
      .set('Authorization', `Bearer ${userToken}`).send({});
    expect(first.status).toBe(201);
    expect(first.body.data.status).toBe('approved');

    const dup = await request(app).post(`/api/v1/competitions/${comp._id}/register`)
      .set('Authorization', `Bearer ${userToken}`).send({});
    expect(dup.status).toBe(409);

    const second = await request(app).post(`/api/v1/competitions/${comp._id}/register`)
      .set('Authorization', `Bearer ${user2Token}`).send({});
    expect(second.status).toBe(201);
    expect(second.body.data.status).toBe('waitlisted');
  });

  it('team registration requires captain; standings endpoint works', async () => {
    const team = await Team.create({
      name: 'Test Team', slug: 'test-team', sportId: sport._id, captainId: playerUser._id,
      members: [{ userId: playerUser._id, role: 'captain', status: 'active' }],
    });
    const comp = await Competition.create({
      title: 'Team Cup', slug: 'team-cup', sportId: sport._id, participantType: 'team',
      registrationStartAt: new Date(Date.now() - 86400000),
      registrationEndAt: new Date(Date.now() + 7 * 86400000),
      capacity: 4, status: 'registration_open', visibility: 'public',
    });
    const notCaptain = await request(app).post(`/api/v1/competitions/${comp._id}/register`)
      .set('Authorization', `Bearer ${user2Token}`).send({ teamId: String(team._id) });
    expect(notCaptain.status).toBe(403);

    const ok = await request(app).post(`/api/v1/teams/${team._id}/competitions/${comp._id}/register`)
      .set('Authorization', `Bearer ${userToken}`).send({});
    expect(ok.status).toBe(201);

    const standings = await request(app).get(`/api/v1/competitions/${comp._id}/standings`);
    expect(standings.status).toBe(200);
    expect(Array.isArray(standings.body.data.standings)).toBe(true);
  });
});

describe('reviews and support', () => {
  it('review requires completed booking, one per booking', async () => {
    const mine = await request(app).get('/api/v1/bookings/me?status=checked_in').set('Authorization', `Bearer ${userToken}`);
    const bookingId = mine.body.data.items[0]._id;
    const early = await request(app).post('/api/v1/reviews')
      .set('Authorization', `Bearer ${userToken}`).send({ bookingId, rating: 5, comment: 'Great' });
    expect(early.status).toBe(400);

    const complete = await request(app).post(`/api/v1/admin/bookings/${bookingId}/complete`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(complete.status).toBe(200);

    const review = await request(app).post('/api/v1/reviews')
      .set('Authorization', `Bearer ${userToken}`).send({ bookingId, rating: 5, comment: 'Great court' });
    expect(review.status).toBe(201);
    expect(review.body.data.status).toBe('pending');

    const dup = await request(app).post('/api/v1/reviews')
      .set('Authorization', `Bearer ${userToken}`).send({ bookingId, rating: 4 });
    expect(dup.status).toBe(409);
  });

  it('support ticket flow works', async () => {
    const created = await request(app).post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ category: 'booking', subject: 'Need help', message: 'Please help with my booking' });
    expect(created.status).toBe(201);
    expect(created.body.data.ticketCode).toBeTruthy();
    const reply = await request(app).patch(`/api/v1/admin/support/tickets/${created.body.data._id}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reply: 'We are on it' });
    expect(reply.status).toBe(200);
    const notes = await request(app).get('/api/v1/notifications/me').set('Authorization', `Bearer ${userToken}`);
    expect(notes.status).toBe(200);
    expect(notes.body.data.items.length).toBeGreaterThan(0);
  });
});
