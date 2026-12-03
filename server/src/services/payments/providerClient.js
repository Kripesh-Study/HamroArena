// Provider HTTP client (eSewa status API). Uses global fetch by default;
// tests inject a stub via setFetchForTests(). Network failures/timeouts
// return { error } so callers can treat the outcome as "unknown" instead
// of failing payments.

let fetchImpl = (...args) => global.fetch(...args);

function setFetchForTests(fn) {
  fetchImpl = fn;
}

function resetFetch() {
  fetchImpl = (...args) => global.fetch(...args);
}

async function requestJson(url, options = {}) {
  let res;
  try {
    res = await fetchImpl(url, options);
  } catch (err) {
    return { ok: false, status: 0, body: null, error: err.message || 'network_error' };
  }
  let text = '';
  try {
    text = await res.text();
  } catch (err) {
    return { ok: false, status: res.status || 0, body: null, error: 'read_error' };
  }
  let body = null;
  if (text) {
    try { body = JSON.parse(text); } catch (err) { body = null; }
  }
  return { ok: Boolean(res.ok), status: res.status || 0, body, rawText: text };
}

// eSewa status API (authoritative).
async function esewaTransactionStatus({ statusUrl, productCode, totalAmount, transactionUuid }) {
  const url = `${statusUrl}?product_code=${encodeURIComponent(productCode)}&total_amount=${encodeURIComponent(totalAmount)}&transaction_uuid=${encodeURIComponent(transactionUuid)}`;
  return requestJson(url, { method: 'GET', headers: { Accept: 'application/json' } });
}

module.exports = {
  setFetchForTests,
  resetFetch,
  requestJson,
  esewaTransactionStatus,
};
