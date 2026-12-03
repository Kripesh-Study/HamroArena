const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Sport = require('../models/Sport');
const Venue = require('../models/Venue');
const Facility = require('../models/Facility');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const Competition = require('../models/Competition');
const CompetitionRegistration = require('../models/CompetitionRegistration');
const Team = require('../models/Team');
const Fixture = require('../models/Fixture');
const Award = require('../models/Award');
const Announcement = require('../models/Announcement');
const Review = require('../models/Review');
const Notification = require('../models/Notification');
const SupportTicket = require('../models/SupportTicket');
const MaintenanceBlock = require('../models/MaintenanceBlock');
const AuditLog = require('../models/AuditLog');
const { slugify, randomCode } = require('../utils/codes');
const { kathmanduParts, addDaysToDateStr, kathmanduToUTC } = require('../utils/timezone');
const { priceForRange } = require('../utils/pricing');

const DEFAULT_HOURS = {
  mon: { open: '06:00', close: '22:00', closed: false },
  tue: { open: '06:00', close: '22:00', closed: false },
  wed: { open: '06:00', close: '22:00', closed: false },
  thu: { open: '06:00', close: '22:00', closed: false },
  fri: { open: '06:00', close: '22:00', closed: false },
  sat: { open: '06:00', close: '22:00', closed: false },
  sun: { open: '06:00', close: '22:00', closed: false },
};

function daysFromNow(days, time = '10:00') {
  const todayStr = kathmanduParts(new Date()).dateStr;
  return kathmanduToUTC(addDaysToDateStr(todayStr, days), time);
}

async function runSeed() {
  await Promise.all([
    User.deleteMany({}), Sport.deleteMany({}), Venue.deleteMany({}), Facility.deleteMany({}),
    Booking.deleteMany({}), Payment.deleteMany({}), Competition.deleteMany({}),
    CompetitionRegistration.deleteMany({}), Team.deleteMany({}), Fixture.deleteMany({}),
    Award.deleteMany({}), Announcement.deleteMany({}), Review.deleteMany({}),
    Notification.deleteMany({}), SupportTicket.deleteMany({}), MaintenanceBlock.deleteMany({}),
    AuditLog.deleteMany({}),
  ]);

  const sportNames = ['Football', 'Futsal', 'Cricket', 'Basketball', 'Badminton', 'Volleyball', 'Tennis'];
  const sports = {};
  for (const name of sportNames) {
    sports[name] = await Sport.create({
      name, slug: slugify(name), description: `${name} facilities and competitions on HamroArena.`, isActive: true,
    });
  }

  // Exactly two demo accounts: one admin, one normal user.
  const hash = async (pw) => bcrypt.hash(pw, 10);
  const admin = await User.create({ name: 'HamroArena Admin', email: 'admin@hamroarena.local', passwordHash: await hash('Admin@12345'), role: 'admin', phone: '9800000001' });
  const user = await User.create({ name: 'Demo User', email: 'user@hamroarena.local', passwordHash: await hash('User@12345'), role: 'user', phone: '9800000002', preferredSports: [sports.Futsal._id] });
  const player = user;

  const venueDefs = [
    { name: 'HamroArena Baneshwor Sports Hub', city: 'Kathmandu', area: 'Baneshwor', address: 'Baneshwor, Kathmandu' },
    { name: 'Patan Futsal Arena', city: 'Lalitpur', area: 'Patan', address: 'Patan Dhoka, Lalitpur' },
    { name: 'Bhaktapur Community Ground', city: 'Bhaktapur', area: 'Suryabinayak', address: 'Suryabinayak, Bhaktapur' },
    { name: 'Pokhara Lakeside Courts', city: 'Pokhara', area: 'Lakeside', address: 'Lakeside, Pokhara' },
    { name: 'Thamel Indoor Arena', city: 'Kathmandu', area: 'Thamel', address: 'Thamel, Kathmandu' },
  ];
  const venues = [];
  for (const def of venueDefs) {
    const venue = await Venue.create({
      name: def.name,
      slug: slugify(def.name),
      description: `${def.name} — starter venue seeded for demo.`,
      address: def.address,
      area: def.area,
      city: def.city,
      contact: { phone: '01-4000000', email: 'hello@hamroarena.local' },
      amenities: ['parking', 'changing rooms', 'drinking water', 'lights'],
      operatingHours: DEFAULT_HOURS,
      status: 'active',
    });
    venues.push(venue);
  }

  const facilityDefs = [
    { venue: 0, name: 'Futsal Court A', sports: ['Futsal', 'Football'], type: 'outdoor', surface: 'artificial turf', price: 150000, duration: 60, buffer: 10, amenities: ['lights', 'changing rooms', 'parking'], weekend: 12000, peak: { peakStartHour: 17, peakEndHour: 21, peakMultiplierBps: 13000 } },
    { venue: 0, name: 'Basketball Court 1', sports: ['Basketball'], type: 'outdoor', surface: 'concrete', price: 100000, duration: 60, buffer: 0, amenities: ['lights', 'seating'] },
    { venue: 0, name: 'Badminton Hall', sports: ['Badminton'], type: 'indoor', surface: 'wooden', price: 80000, duration: 60, buffer: 0, amenities: ['changing rooms', 'drinking water'] },
    { venue: 1, name: 'Patan Futsal Turf', sports: ['Futsal'], type: 'outdoor', surface: 'artificial turf', price: 140000, duration: 60, buffer: 10, amenities: ['lights', 'parking'], weekend: 12000 },
    { venue: 1, name: 'Volleyball Court', sports: ['Volleyball'], type: 'outdoor', surface: 'sand', price: 90000, duration: 60, buffer: 0, amenities: ['seating'] },
    { venue: 2, name: 'Community Football Ground', sports: ['Football', 'Cricket'], type: 'outdoor', surface: 'natural grass', price: 250000, duration: 90, buffer: 15, amenities: ['parking', 'seating', 'drinking water'], weekend: 11000 },
    { venue: 2, name: 'Cricket Practice Nets', sports: ['Cricket'], type: 'outdoor', surface: 'turf wicket', price: 120000, duration: 60, buffer: 0, amenities: ['lights'] },
    { venue: 3, name: 'Lakeside Tennis Court', sports: ['Tennis'], type: 'outdoor', surface: 'hard court', price: 130000, duration: 60, buffer: 0, amenities: ['lights', 'parking'], peak: { peakStartHour: 16, peakEndHour: 20, peakMultiplierBps: 12500 } },
    { venue: 3, name: 'Lakeside Basketball Arena', sports: ['Basketball'], type: 'indoor', surface: 'wooden', price: 160000, duration: 60, buffer: 10, amenities: ['changing rooms', 'seating', 'drinking water'] },
    { venue: 4, name: 'Thamel Indoor Futsal', sports: ['Futsal', 'Badminton'], type: 'indoor', surface: 'synthetic', price: 180000, duration: 60, buffer: 10, amenities: ['lights', 'changing rooms', 'parking'], weekend: 11500 },
  ];
  const facilities = [];
  for (const def of facilityDefs) {
    const facility = await Facility.create({
      venueId: venues[def.venue]._id,
      name: def.name,
      slug: slugify(def.name),
      description: `${def.name} at ${venues[def.venue].name}. Starter facility for demo.`,
      supportedSports: def.sports.map((s) => sports[s]._id),
      surface: def.surface,
      facilityType: def.type,
      capacity: 22,
      slotDurationMinutes: def.duration,
      minDurationMinutes: def.duration,
      maxDurationMinutes: def.duration * 3,
      bufferMinutes: def.buffer,
      bookingLeadTimeMinutes: 30,
      maxAdvanceDays: 30,
      basePricePaisa: def.price,
      weekendMultiplierBps: def.weekend || 10000,
      peak: def.peak || { peakMultiplierBps: 10000 },
      operatingHours: DEFAULT_HOURS,
      status: 'active',
      amenities: def.amenities,
      rules: 'No metal studs. Arrive 10 minutes early.',
    });
    facilities.push(facility);
  }

  // Sample bookings for demo player: one completed (reviewable), one upcoming.
  const futsalCourt = facilities[0];
  const pastStart = daysFromNow(-2, '16:00');
  const pastEnd = new Date(pastStart.getTime() + 60 * 60000);
  const completedBooking = await Booking.create({
    bookingCode: randomCode('HA', 8),
    userId: player._id,
    venueId: futsalCourt.venueId,
    facilityId: futsalCourt._id,
    sportId: sports.Futsal._id,
    startAt: pastStart,
    endAt: pastEnd,
    status: 'completed',
    priceBreakdown: priceForRange(futsalCourt, pastStart, pastEnd),
    paymentStatus: 'paid',
    paymentMethod: 'esewa',
    completedAt: pastEnd,
  });
  const pastPayment = await Payment.create({
    bookingId: completedBooking._id, userId: player._id, provider: 'esewa',
    providerRef: `HA-${completedBooking.bookingCode}-1`, providerTxnId: 'SEED-ESEWA-REF',
    amountPaisa: completedBooking.priceBreakdown.totalPaisa,
    currency: 'NPR', status: 'paid', rawStatus: 'COMPLETE', paidAt: pastStart,
  });
  completedBooking.paymentId = pastPayment._id;
  await completedBooking.save();

  const futureStart = daysFromNow(2, '18:00');
  const futureEnd = new Date(futureStart.getTime() + 60 * 60000);
  const upcomingBooking = await Booking.create({
    bookingCode: randomCode('HA', 8),
    userId: player._id,
    venueId: futsalCourt.venueId,
    facilityId: futsalCourt._id,
    sportId: sports.Futsal._id,
    startAt: futureStart,
    endAt: futureEnd,
    status: 'confirmed',
    priceBreakdown: priceForRange(futsalCourt, futureStart, futureEnd),
    paymentStatus: 'paid',
    paymentMethod: 'card_demo',
  });
  const upcomingPayment = await Payment.create({
    bookingId: upcomingBooking._id, userId: player._id, provider: 'card_demo',
    providerRef: 'CARD-DEMO-SEED01', providerTxnId: 'CARD-DEMO-SEED01',
    cardLast4: '4242', cardBrand: 'Visa',
    amountPaisa: upcomingBooking.priceBreakdown.totalPaisa, currency: 'NPR',
    status: 'paid', rawStatus: 'demo_approved', paidAt: new Date(),
  });
  upcomingBooking.paymentId = upcomingPayment._id;
  await upcomingBooking.save();

  // Teams
  const teamA = await Team.create({
    name: 'Baneshwor Strikers', slug: 'baneshwor-strikers', sportId: sports.Futsal._id,
    captainId: user._id, description: 'Demo futsal team.',
    members: [{ userId: user._id, role: 'captain', status: 'active' }],
  });
  const teamB = await Team.create({
    name: 'Patan Panthers', slug: 'patan-panthers', sportId: sports.Futsal._id,
    captainId: admin._id, description: 'Demo futsal team.',
    members: [{ userId: admin._id, role: 'captain', status: 'active' }],
  });

  // Competitions
  const openComp = await Competition.create({
    title: 'Kathmandu Futsal Cup 2027',
    slug: 'kathmandu-futsal-cup-2027',
    sportId: sports.Futsal._id,
    description: 'Open futsal tournament for community teams. Starter competition.',
    venueId: venues[0]._id,
    facilityIds: [facilities[0]._id],
    organizerId: admin._id,
    participantType: 'team',
    format: 'league',
    eligibility: 'Open to all registered teams.',
    registrationStartAt: daysFromNow(-1),
    registrationEndAt: daysFromNow(14),
    startAt: daysFromNow(21),
    endAt: daysFromNow(35),
    capacity: 8,
    entryFeePaisa: 0,
    prizes: [{ position: 'Winner', description: 'Trophy and medals' }],
    rules: 'Standard futsal rules. 3 points win, 1 draw.',
    registrationReviewMode: 'manual',
    status: 'registration_open',
    visibility: 'public',
  });

  const liveComp = await Competition.create({
    title: 'Valley Futsal League',
    slug: 'valley-futsal-league',
    sportId: sports.Futsal._id,
    description: 'In-progress league with published standings. Starter competition.',
    venueId: venues[0]._id,
    facilityIds: [facilities[0]._id],
    organizerId: admin._id,
    participantType: 'team',
    format: 'league',
    registrationStartAt: daysFromNow(-30),
    registrationEndAt: daysFromNow(-10),
    startAt: daysFromNow(-7),
    endAt: daysFromNow(14),
    capacity: 4,
    entryFeePaisa: 0,
    prizes: [{ position: 'Winner', description: 'League trophy' }],
    rules: 'Round robin. 3 points win, 1 draw.',
    registrationReviewMode: 'manual',
    status: 'in_progress',
    visibility: 'public',
  });

  await CompetitionRegistration.create([
    { competitionId: liveComp._id, teamId: teamA._id, status: 'approved', reviewedBy: admin._id, reviewedAt: new Date() },
    { competitionId: liveComp._id, teamId: teamB._id, status: 'approved', reviewedBy: admin._id, reviewedAt: new Date() },
  ]);

  await Fixture.create([
    {
      competitionId: liveComp._id, round: 'Round 1',
      participantAId: String(teamA._id), participantBId: String(teamB._id),
      participantAName: teamA.name, participantBName: teamB.name,
      scheduledAt: daysFromNow(-3, '17:00'), venueId: venues[0]._id, facilityId: facilities[0]._id,
      status: 'completed', scoreA: 4, scoreB: 2, winnerId: String(teamA._id),
      resultSubmittedBy: admin._id, resultApprovedBy: admin._id, resultApproved: true,
    },
    {
      competitionId: liveComp._id, round: 'Round 2',
      participantAId: String(teamB._id), participantBId: String(teamA._id),
      participantAName: teamB.name, participantBName: teamA.name,
      scheduledAt: daysFromNow(3, '17:00'), venueId: venues[0]._id, facilityId: facilities[0]._id,
      status: 'scheduled',
    },
  ]);

  const doneComp = await Competition.create({
    title: 'Winter Badminton Open',
    slug: 'winter-badminton-open',
    sportId: sports.Badminton._id,
    description: 'Completed badminton tournament. Starter competition.',
    venueId: venues[0]._id,
    facilityIds: [facilities[2]._id],
    organizerId: admin._id,
    participantType: 'individual',
    format: 'knockout',
    registrationStartAt: daysFromNow(-60),
    registrationEndAt: daysFromNow(-45),
    startAt: daysFromNow(-40),
    endAt: daysFromNow(-35),
    capacity: 16,
    entryFeePaisa: 0,
    prizes: [{ position: 'Winner', description: 'Gold medal' }],
    rules: 'Best of three games to 21.',
    registrationReviewMode: 'manual',
    status: 'completed',
    visibility: 'public',
  });

  await CompetitionRegistration.create([
    { competitionId: doneComp._id, userId: player._id, status: 'completed' },
    { competitionId: doneComp._id, userId: admin._id, status: 'completed' },
  ]);
  await Award.create({
    competitionId: doneComp._id, category: 'Singles', position: 'Winner',
    recipientUserId: player._id, recipientName: player.name,
    prizeDescription: 'Gold medal', status: 'awarded', awardedAt: daysFromNow(-35),
  });

  await Announcement.create({
    title: 'Welcome to HamroArena',
    body: 'Book futsal, football, cricket and more across Kathmandu Valley and Pokhara. Starter announcement.',
    audience: 'public', publishAt: new Date(), status: 'published', createdBy: admin._id,
  });

  return { admin, user, player: user, venues, facilities, openComp, liveComp, doneComp, teamA, teamB };
}

module.exports = { runSeed, DEFAULT_HOURS };
