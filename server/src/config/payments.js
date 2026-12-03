// Payment provider configuration, read from process.env at call time so
// tests and deployments can inject values without reloading modules.
// HamroArena takes real payments with eSewa only, plus a demo card
// checkout for testing. Fail-closed: eSewa is available only when its
// secret is configured; demo card only when ALLOW_MOCK_PAYMENTS=true
// (production boot refuses that flag, so demo cards can never run live).
// Secrets are never hardcoded and never logged.

function getPaymentConfig() {
  const esewaEnv = process.env.ESEWA_ENV || 'sandbox';
  const esewaProductCode =
    process.env.ESEWA_PRODUCT_CODE || (esewaEnv === 'sandbox' ? 'EPAYTEST' : '');
  const esewaSecret = process.env.ESEWA_SECRET_KEY || '';
  const esewaFormUrl =
    process.env.ESEWA_FORM_URL ||
    (esewaEnv === 'production'
      ? 'https://epay.esewa.com.np/api/epay/main/v2/form'
      : 'https://rc-epay.esewa.com.np/api/epay/main/v2/form');
  const esewaStatusUrl =
    process.env.ESEWA_STATUS_URL ||
    (esewaEnv === 'production'
      ? 'https://esewa.com.np/api/epay/transaction/status/'
      : 'https://rc.esewa.com.np/api/epay/transaction/status/');

  const port = process.env.PORT || 5000;
  const apiPublicUrl = (process.env.API_PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, '');
  const clientUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

  return {
    esewa: {
      env: esewaEnv,
      productCode: esewaProductCode,
      secret: esewaSecret,
      formUrl: esewaFormUrl,
      statusUrl: esewaStatusUrl,
      available: Boolean(esewaSecret && esewaProductCode),
    },
    cardDemo: {
      // Demo card payments (test cards only, no real money). Gated by
      // ALLOW_MOCK_PAYMENTS for backwards-compatible env naming.
      available: process.env.ALLOW_MOCK_PAYMENTS === 'true',
      testMode: true,
    },
    apiPublicUrl,
    clientUrl,
  };
}

function providersAvailability() {
  const cfg = getPaymentConfig();
  return {
    esewa: {
      available: cfg.esewa.available,
      env: cfg.esewa.env,
      reason: cfg.esewa.available ? null : 'eSewa is not configured yet — add ESEWA_SECRET_KEY',
    },
    cardDemo: {
      available: cfg.cardDemo.available,
      testMode: true,
      reason: cfg.cardDemo.available ? null : 'Demo card payments are off (set ALLOW_MOCK_PAYMENTS=true for testing)',
    },
  };
}

module.exports = { getPaymentConfig, providersAvailability };
