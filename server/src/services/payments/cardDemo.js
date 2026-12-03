// Demo card checkout — TEST MODE ONLY, no real money moves.
//
// Card data is validated in memory and immediately discarded. Only the
// last 4 digits, a brand guess, and a demo reference are ever stored or
// logged. The full card number and CVC never touch the database, logs,
// or responses.
//
// Test cards:
//   4242 4242 4242 4242  -> approved
//   4000 0000 0000 0002  -> declined (card_declined)
//   any other Luhn-valid card with a future expiry -> approved (demo)

const APPROVE_TEST_CARD = '4242424242424242';
const DECLINE_TEST_CARD = '4000000000000002';

function digitsOnly(value) {
  return String(value || '').replace(/[\s-]/g, '');
}

function luhnValid(digits) {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

function brandGuess(digits) {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^6/.test(digits)) return 'Discover';
  return 'Card';
}

// Expiry accepts MM/YY or MM/YYYY. A card is valid through the end of
// its expiry month.
function expiryValid(expiry, now = new Date()) {
  const m = String(expiry || '').trim().match(/^(\d{1,2})[/-](\d{2}|\d{4})$/);
  if (!m) return false;
  const month = Number(m[1]);
  let year = Number(m[2]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12) return false;
  const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59));
  return endOfMonth >= now;
}

// Validate demo card input. Returns { ok, last4, brand, approved } or
// { ok:false, code, message } with a friendly, newbie-readable message.
function validateDemoCard({ cardNumber, expiry, cvc } = {}, now = new Date()) {
  const digits = digitsOnly(cardNumber);
  if (!/^\d{13,19}$/.test(digits)) {
    return { ok: false, code: 'CARD_INVALID', message: 'Please enter the full card number (13–19 digits).' };
  }
  if (!luhnValid(digits)) {
    return { ok: false, code: 'CARD_INVALID', message: 'That card number does not look right. Check the digits and try again — in demo mode you can use 4242 4242 4242 4242.' };
  }
  if (!expiryValid(expiry, now)) {
    return { ok: false, code: 'CARD_EXPIRED', message: 'That expiry date is in the past or not valid. Use a future date like 12/30.' };
  }
  if (!/^\d{3,4}$/.test(String(cvc || '').trim())) {
    return { ok: false, code: 'CARD_INVALID', message: 'Please enter the 3-digit code from the back of the card.' };
  }
  return {
    ok: true,
    last4: digits.slice(-4),
    brand: brandGuess(digits),
    approved: digits !== DECLINE_TEST_CARD,
    declineReason: digits === DECLINE_TEST_CARD ? 'card_declined' : null,
  };
}

function demoReference() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CARD-DEMO-${rand}`;
}

module.exports = {
  APPROVE_TEST_CARD,
  DECLINE_TEST_CARD,
  luhnValid,
  brandGuess,
  expiryValid,
  validateDemoCard,
  demoReference,
};
