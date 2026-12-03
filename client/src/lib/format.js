export function formatNPR(paisa) { const n = Number(paisa); if (!Number.isFinite(n))
    return 'NPR —'; const rs = n / 100; return 'NPR ' + rs.toLocaleString('en-IN', { maximumFractionDigits: rs % 1 === 0 ? 0 : 2 }); }
export function rsToPaisa(rs) { return Math.round(Number(rs || 0) * 100); }
export function todayKT() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
export function fmtDate(v) { if (!v)
    return '—'; const d = new Date(v); if (isNaN(d.getTime()))
    return String(v); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', year: 'numeric' }).format(d); }
export function fmtDateShort(v) { if (!v)
    return '—'; const d = new Date(v); if (isNaN(d.getTime()))
    return String(v); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', weekday: 'short', day: 'numeric', month: 'short' }).format(d); }
export function fmtDateTime(v) { if (!v)
    return '—'; const d = new Date(v); if (isNaN(d.getTime()))
    return String(v); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(d) + ' NPT'; }
export function fmtTime(v) { if (!v)
    return '—'; if (typeof v === 'string' && /^\d{2}:\d{2}/.test(v)) {
    const d = new Date(`2000-01-01T${v.slice(0, 5)}:00`);
    return new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
} const d = new Date(v); if (isNaN(d.getTime()))
    return String(v); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: 'numeric', minute: '2-digit', hour12: true }).format(d); }
export function titleCase(s) { return String(s || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()); }
export function nameOf(v) { if (!v)
    return '—'; if (typeof v === 'string')
    return v; return v.name || v.title || v.label || v._id || v.id || '—'; }
export function idOf(v) { if (!v)
    return ''; if (typeof v === 'string')
    return v; return v._id || v.id || ''; }
export function statusLabel(s) {
    const m = {
        available: 'Free', booked: 'Taken', blocked: 'Closed', held: 'On hold', unavailable: 'Not available',
        confirmed: 'Paid — you\u2019re confirmed', pending_payment: 'Waiting for payment — pay to confirm',
        checked_in: 'Checked in', completed: 'Played', cancelled_by_user: 'Cancelled by you',
        cancelled_by_admin: 'Cancelled by admin', cancelled_by_customer: 'Cancelled', cancelled_by_staff: 'Cancelled by admin',
        no_show: 'Did not show up', expired: 'Expired', refund_pending: 'Refund being processed',
        approved: 'Approved', pending_review: 'Waiting for review', submitted: 'Sent', rejected: 'Not approved',
        waitlisted: 'On waiting list', withdrawn: 'Withdrawn', registration_open: 'Registration open',
        registration_closed: 'Registration closed', published: 'Published', in_progress: 'In progress',
        open: 'Open', resolved: 'Solved', closed: 'Closed', paid: 'Paid', unpaid: 'Not paid yet',
        esewa: 'eSewa', card_demo: 'Card (Demo)', pending: 'Waiting', failed: 'Failed',
        refund_requested: 'Refund requested', partially_refunded: 'Partly refunded', refunded: 'Refunded',
        created: 'Created', cancelled: 'Cancelled', draft: 'Draft', active: 'Open', inactive: 'Hidden',
        archived: 'Archived', suspended: 'Suspended', pending_verification: 'Waiting for verification',
        waiting_customer: 'Waiting for reply', hidden: 'Hidden', admin: 'Admin', user: 'User',
        bookings: 'Bookings', revenue: 'Revenue', occupancy: 'Occupancy', competitions: 'Competitions',
    };
    return m[String(s || '').toLowerCase()] || titleCase(s || '—');
}
export function slotLabel(s) { const m = { available: 'Free', booked: 'Taken', blocked: 'Closed', held: 'On hold', unavailable: 'Not available' }; return m[String(s || '').toLowerCase()] || statusLabel(s); }
export function sportInitial(name) { return String(name || 'H').trim().charAt(0).toUpperCase() || 'H'; }
