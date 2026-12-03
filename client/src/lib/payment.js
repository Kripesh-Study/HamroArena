import { get, post } from './api';

// HamroArena has two ways to pay:
// - eSewa (real payments)
// - Card (Demo) — test cards only, no real money, never on in production.
export function normalizeProviders(data) {
    const d = data?.providers || data || {};
    const esewa = d.esewa || {};
    const cardDemo = d.cardDemo || d.card_demo || {};
    return {
        esewa: { available: esewa.available !== false, env: esewa.env, reason: esewa.reason },
        cardDemo: { available: cardDemo.available === true, testMode: true, reason: cardDemo.reason },
        sandbox: String(esewa.env || '').toLowerCase() === 'sandbox',
        demoMode: cardDemo.available === true,
        loaded: true,
    };
}
export async function fetchProviders() {
    try {
        const d = await get('/payments/providers');
        return normalizeProviders(d);
    }
    catch {
        return { esewa: { available: true }, cardDemo: { available: false, testMode: true }, sandbox: false, demoMode: false, loaded: false };
    }
}
export function paymentIdOf(resp) { return resp?.paymentId || resp?.payment?._id || resp?.payment?.id || resp?._id || resp?.id || resp?.data?.paymentId || ''; }
export function submitEsewaForm(formAction, fields) { const form = document.createElement('form'); form.method = 'POST'; form.action = formAction; form.style.display = 'none'; Object.entries(fields).forEach(([k, v]) => { const input = document.createElement('input'); input.type = 'hidden'; input.name = k; input.value = String(v ?? ''); form.appendChild(input); }); document.body.appendChild(form); form.submit(); }
// Starts eSewa payment: asks the server for the signed form, then sends the
// user to eSewa. The booking is only marked paid after our server verifies
// the payment with eSewa — never just because the user came back.
export async function startEsewaPayment(bookingId) {
    const resp = await post('/payments/esewa/initiate', { bookingId });
    const formAction = resp?.formAction || resp?.checkout?.formAction;
    const fields = resp?.fields || resp?.checkout?.fields;
    if (!formAction || !fields) {
        throw new Error('eSewa payment could not be started. Please try again.');
    }
    submitEsewaForm(formAction, fields);
    return { kind: 'esewa', paymentId: paymentIdOf(resp), resp };
}
// Demo card payment (test mode only). Card details go to our server once for
// the demo check; the full card number and CVC are never stored.
export async function payWithDemoCard(bookingId, card) {
    const resp = await post('/payments/card-demo/pay', {
        bookingId,
        cardNumber: card.cardNumber,
        expiry: card.expiry,
        cvc: card.cvc,
        cardholderName: card.cardholderName || undefined,
    });
    return resp;
}
export function paymentStatusLabel(s) { const v = String(s || '').toLowerCase(); if (['paid', 'completed', 'complete', 'success'].includes(v))
    return 'Paid'; if (['pending', 'created', 'initiated', 'processing'].includes(v))
    return 'Pending'; if (['expired'].includes(v))
    return 'Expired'; if (['refunded', 'partially_refunded', 'refund_requested', 'refund_pending'].includes(v))
    return 'Refunded'; if (['failed', 'cancelled', 'canceled', 'user canceled', 'not_found'].includes(v))
    return 'Failed'; return 'Unknown'; }
