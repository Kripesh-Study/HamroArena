const crypto = require('crypto');

// eSewa ePay v2 helpers. Money conversion uses integer math only.

// 150000 paisa -> "1500.0"; 150050 -> "1500.5"; 150005 -> "1500.05"
function paisaToRupeeString(paisa) {
  const whole = Math.floor(paisa / 100);
  const rem = paisa % 100;
  if (rem === 0) return `${whole}.0`;
  const frac = String(rem).padStart(2, '0').replace(/0$/, '');
  return `${whole}.${frac}`;
}

// Parse a rupee string exactly as received (may be formatted "1,000.0")
// into integer paisa. Returns null when unparseable.
function parseRupeeToPaisa(value) {
  if (value == null) return null;
  const cleaned = String(value).replace(/,/g, '').trim();
  const match = cleaned.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const whole = parseInt(match[2], 10);
  const fracRaw = match[3] || '';
  const frac = fracRaw ? parseInt(fracRaw.padEnd(2, '0').slice(0, 2), 10) : 0;
  // Extra precision beyond paisa (e.g. "100.005") is rejected as mismatch-safe.
  if (fracRaw.length > 2 && /[1-9]/.test(fracRaw.slice(2))) return null;
  return sign * (whole * 100 + frac);
}

function hmacBase64(secret, message) {
  return crypto.createHmac('sha256', secret).update(message).digest('base64');
}

// Signature over the exact strings sent to eSewa.
function signRequest(secret, { totalAmount, transactionUuid, productCode }) {
  const message = `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${productCode}`;
  return hmacBase64(secret, message);
}

// Build the hidden-form fields for the eSewa redirect.
function buildFormFields({ amountPaisa, transactionUuid, productCode, secret, successUrl, failureUrl }) {
  const totalAmount = paisaToRupeeString(amountPaisa);
  const signature = signRequest(secret, { totalAmount, transactionUuid, productCode });
  return {
    amount: totalAmount,
    tax_amount: '0',
    product_service_charge: '0',
    product_delivery_charge: '0',
    total_amount: totalAmount,
    transaction_uuid: transactionUuid,
    product_code: productCode,
    success_url: successUrl,
    failure_url: failureUrl,
    signed_field_names: 'total_amount,transaction_uuid,product_code',
    signature,
  };
}

// Decode the Base64 JSON payload eSewa sends on the success redirect.
function decodeReturnData(dataParam) {
  if (!dataParam) return null;
  try {
    const json = Buffer.from(String(dataParam), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch (err) {
    return null;
  }
}

// Verify the response signature by recomputing over the response's
// signed_field_names, using values exactly as received (total_amount may
// arrive formatted like "1,000.0" — it is signed as received and parsed
// to paisa only for comparison). Constant-time comparison.
function verifyResponseSignature(secret, decoded) {
  if (!decoded || !decoded.signature || !decoded.signed_field_names) return false;
  const fieldNames = String(decoded.signed_field_names).split(',').map((s) => s.trim()).filter(Boolean);
  const parts = [];
  for (const name of fieldNames) {
    let value;
    if (name === 'signed_field_names') value = String(decoded.signed_field_names);
    else if (decoded[name] == null) return false;
    else value = String(decoded[name]);
    parts.push(`${name}=${value}`);
  }
  const expected = hmacBase64(secret, parts.join(','));
  const a = Buffer.from(expected);
  const b = Buffer.from(String(decoded.signature));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  paisaToRupeeString,
  parseRupeeToPaisa,
  hmacBase64,
  signRequest,
  buildFormFields,
  decodeReturnData,
  verifyResponseSignature,
};
