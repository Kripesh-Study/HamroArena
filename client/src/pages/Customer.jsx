import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { get, post, patch, normalizeList, errMsg, downloadBlob } from '../lib/api';
import { formatNPR, fmtDate, fmtDateTime, fmtTime, todayKT, nameOf, idOf, statusLabel } from '../lib/format';
import { Skeleton, EmptyState, ErrorState, Badge, statusTone, ConfirmDialog, PageHead, FieldError, DemoCardForm } from '../components/ui';
import { fetchProviders, startEsewaPayment } from '../lib/payment';
function refundTextFor(booking) {
    if (!booking) return '';
    const hours = (new Date(booking.startAt).getTime() - Date.now()) / 3600000;
    const total = booking.priceBreakdown?.totalPaisa ?? booking.totalPaisa;
    if (String(booking.paymentStatus || '').toLowerCase() !== 'paid') return 'You have not paid yet, so there is nothing to refund.';
    if (hours >= 24) return `You are cancelling more than 24 hours before your time, so you can get a full refund${total != null ? ` (${formatNPR(total)})` : ''}.`;
    if (hours >= 6) return `You are cancelling between 6 and 24 hours before your time, so you can get half back${total != null ? ` (${formatNPR(Math.round(total / 2))})` : ''}.`;
    return 'You are cancelling less than 6 hours before your time, so there is no refund.';
}
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
function bookingTotal(b) { return b.priceBreakdown?.totalPaisa ?? b.totalPaisa ?? b.amountPaisa; }
export function Dashboard() {
    const { user } = useAuth();
    const bq = useQuery({ queryKey: ['my-bookings'], queryFn: () => get('/bookings/me'), retry: 1 });
    const rq = useQuery({ queryKey: ['my-registrations'], queryFn: () => get('/registrations/me'), retry: false });
    const nq = useQuery({ queryKey: ['notifications'], queryFn: () => get('/notifications/me'), retry: false });
    const bookings = normalizeList(bq.data).items;
    const upcoming = bookings.filter((b) => new Date(b.startAt || b.date) >= new Date(new Date().toDateString()) && !String(b.status).startsWith('cancelled')).slice(0, 5);
    const regs = normalizeList(rq.data).items.slice(0, 5);
    const notifs = normalizeList(nq.data).items.slice(0, 5);
    return <div><PageHead title={`Namaste, ${user?.name || 'player'}`} desc="Your upcoming games, competitions and updates."/>
 <div className="grid sm:grid-cols-3 gap-4 mb-6"><Link to="/facilities" className="card p-5 hover:border-emerald-500"><p className="font-extrabold text-emerald-700">Book a ground</p><p className="text-slate-700 mt-1">Find a free time today.</p></Link><Link to="/my-bookings" className="card p-5 hover:border-emerald-500"><p className="font-extrabold">{bookings.length} booking{bookings.length === 1 ? '' : 's'}</p><p className="text-slate-700 mt-1">See your bookings, pay, cancel or print receipts.</p></Link><Link to="/competitions" className="card p-5 hover:border-emerald-500"><p className="font-extrabold">Competitions</p><p className="text-slate-700 mt-1">Join on your own or with your team.</p></Link></div>
 <div className="grid lg:grid-cols-2 gap-6">
  <section className="card p-6"><div className="flex justify-between"><h2 className="font-extrabold text-lg">Your next games</h2><Link className="text-emerald-700 font-bold text-sm" to="/my-bookings">All →</Link></div>
  {bq.isLoading ? <Skeleton className="h-40 mt-4"/> : bq.isError ? <ErrorState msg={errMsg(bq.error)} onRetry={() => bq.refetch()}/> : upcoming.length === 0 ? <p className="text-sm text-slate-600 mt-3">No upcoming bookings. <Link className="underline font-semibold" to="/facilities">Book a ground</Link>.</p> : <ul className="divide-y mt-2">{upcoming.map((b) => <li key={idOf(b)} className="py-3 flex justify-between gap-3"><div><p className="font-bold">{nameOf(b.facilityId || b.facility)}</p><p className="text-sm text-slate-600">{fmtDateTime(b.startAt)} · {b.bookingCode || ''}</p></div><Badge tone={statusTone(b.status)}>{statusLabel(b.status)}</Badge></li>)}</ul>}</section>
  <section className="card p-6"><div className="flex justify-between"><h2 className="font-extrabold text-lg">Your competitions</h2><Link className="text-emerald-700 font-bold text-sm" to="/my-registrations">All →</Link></div>
  {rq.isLoading ? <Skeleton className="h-40 mt-4"/> : regs.length === 0 ? <p className="text-sm text-slate-600 mt-3">No registrations yet. <Link className="underline font-semibold" to="/competitions">Browse competitions</Link>.</p> : <ul className="divide-y mt-2">{regs.map((r) => <li key={idOf(r)} className="py-3 flex justify-between gap-3"><p className="font-bold">{nameOf(r.competitionId || r.competition)}</p><Badge tone={statusTone(r.status)}>{statusLabel(r.status)}</Badge></li>)}</ul>}</section>
 </div>
 <section className="card p-6 mt-6"><div className="flex justify-between"><h2 className="font-extrabold text-lg">Recent notifications</h2><Link className="text-emerald-700 font-bold text-sm" to="/notifications">All →</Link></div>
 {nq.isLoading ? <Skeleton className="h-24 mt-4"/> : notifs.length === 0 ? <p className="text-sm text-slate-600 mt-3">Nothing new right now.</p> : <ul className="divide-y mt-2">{notifs.map((n) => <li key={idOf(n)} className="py-3"><p className="font-semibold text-sm">{n.title || 'Notification'}</p><p className="text-sm text-slate-600">{n.message || n.body}</p><p className="text-xs text-slate-400">{fmtDateTime(n.createdAt)}</p></li>)}</ul>}</section></div>;
}
export function MyBookings() {
    const [tab, setTab] = useState('upcoming');
    const [cancelId, setCancelId] = useState(null);
    const [resched, setResched] = useState(null);
    const [reviewFor, setReviewFor] = useState(null);
    const { toast } = useToast();
    const qc = useQueryClient();
    const q = useQuery({ queryKey: ['my-bookings'], queryFn: () => get('/bookings/me'), retry: 1 });
    const all = normalizeList(q.data).items;
    const now = new Date();
    const list = all.filter((b) => { const past = new Date(b.endAt || b.startAt) < now || ['completed', 'cancelled_by_user', 'cancelled_by_admin', 'cancelled_by_customer', 'cancelled_by_staff', 'no_show', 'expired', 'refund_pending'].includes(String(b.status)); return tab === 'past' ? past : !past; });
    const cancelMut = useMutation({ mutationFn: (id) => post(`/bookings/${id}/cancel`, {}), onSuccess: (d) => { toast(d?.message || 'Booking cancelled.'); setCancelId(null); qc.invalidateQueries({ queryKey: ['my-bookings'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    const [payFor, setPayFor] = useState(null);
    const [refundId, setRefundId] = useState(null);
    const refundMut = useMutation({ mutationFn: (id) => post(`/bookings/${id}/refund-request`, {}), onSuccess: (d) => { toast(d?.message || 'Refund requested. We will review it and update your payment status.'); setRefundId(null); qc.invalidateQueries({ queryKey: ['my-bookings'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    return <div><PageHead title="My bookings" desc="Your upcoming and past games. Tap “Pay now” on any booking that is waiting for payment."/>
 <div className="flex gap-2 mb-5" role="tablist" aria-label="Booking tabs"><button role="tab" aria-selected={tab === 'upcoming'} className={tab === 'upcoming' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('upcoming')}>Upcoming</button><button role="tab" aria-selected={tab === 'past'} className={tab === 'past' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('past')}>Past</button></div>
 {q.isLoading ? <Skeleton className="h-64"/> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : list.length === 0 ? <EmptyState title={tab === 'upcoming' ? 'No upcoming bookings' : 'No past bookings'} desc={tab === 'upcoming' ? 'Book a ground to see it here.' : 'Completed and cancelled bookings will appear here.'} action={tab === 'upcoming' ? <Link className="btn-primary" to="/facilities">Book a Ground</Link> : undefined}/> :
            <div className="space-y-4">{list.map((b) => <article key={idOf(b)} className="card p-5"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-extrabold text-lg">{nameOf(b.facilityId || b.facility)}</h2><p className="text-sm text-slate-600">{fmtDate(b.startAt)} · {fmtTime(b.startAt)} – {fmtTime(b.endAt)} NPT · {nameOf(b.sportId || b.sport)}</p><p className="text-sm">Code: <strong>{b.bookingCode || idOf(b)}</strong> · {formatNPR(bookingTotal(b))} · {statusLabel(b.paymentStatus || b.paymentMethod || '')}</p></div><Badge tone={statusTone(b.status)}>{statusLabel(b.status)}</Badge></div>
 <div className="flex flex-wrap gap-2 mt-4"><Link className="btn-secondary" to={`/my-bookings/${idOf(b)}/receipt`}>Receipt</Link>
 {tab === 'upcoming' && !String(b.status).startsWith('cancelled') && <><button className="btn-secondary" onClick={() => setResched(b)}>Reschedule</button><button className="btn-danger" onClick={() => setCancelId(b)}>Cancel booking</button></>}
 {String(b.status) === 'completed' && <button className="btn-secondary" onClick={() => setReviewFor(b)}>Write review</button>}
 {(String(b.paymentStatus || '').toLowerCase() === 'paid' || b.payment?.status === 'paid') && <button className="btn-secondary" onClick={() => setRefundId(b)}>Request refund</button>}
 {String(b.status) === 'pending_payment' && <button className="btn-primary" onClick={() => setPayFor(b)}>Pay now</button>}
 <Link className="btn-secondary" to={`/facilities/${idOf(b.facilityId || b.facility)}`}>Book again</Link></div></article>)}</div>}
 <ConfirmDialog open={!!cancelId} title="Cancel this booking?" desc={`${refundTextFor(cancelId)} This cannot be undone.`} confirmLabel="Yes, cancel booking" danger pending={cancelMut.isPending} onCancel={() => setCancelId(null)} onConfirm={() => cancelMut.mutate(idOf(cancelId))}/>
 <ConfirmDialog open={!!refundId} title="Request a refund?" desc="Our team will check this booking. If the refund is approved, eSewa payments are refunded back through eSewa (timing depends on eSewa). Demo card payments are refunded in demo mode only." confirmLabel="Request refund" pending={refundMut.isPending} onCancel={() => setRefundId(null)} onConfirm={() => refundMut.mutate(idOf(refundId))}/>
 {payFor && <PayModal booking={payFor} onClose={() => setPayFor(null)}/>}
 {resched && <RescheduleModal booking={resched} onClose={() => setResched(null)}/>}
 {reviewFor && <ReviewModal booking={reviewFor} onClose={() => setReviewFor(null)}/>}
 </div>;
}
function PayModal({ booking, onClose }) {
    const { toast } = useToast();
    const qc = useQueryClient();
    const providersQ = useQuery({ queryKey: ['payment-providers'], queryFn: fetchProviders, retry: false });
    const [redirecting, setRedirecting] = useState(false);
    const total = bookingTotal(booking);
    const payEsewa = async () => { setRedirecting(true); try { await startEsewaPayment(idOf(booking)); } catch (e) { setRedirecting(false); toast(errMsg(e), 'error'); } };
    const onPaid = () => { toast('Payment done — you are booked!'); qc.invalidateQueries({ queryKey: ['my-bookings'] }); onClose(); };
    return <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Pay for booking"><div className="bg-white rounded-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-auto"><h3 className="font-extrabold text-xl">Pay for this booking</h3><p className="text-slate-700 mt-1">{nameOf(booking.facilityId || booking.facility)} · {fmtDate(booking.startAt)} · {fmtTime(booking.startAt)} – {fmtTime(booking.endAt)}</p><p className="font-bold mt-2">Total: {formatNPR(total)}</p>
 <div className="space-y-4 mt-5">
  <button type="button" disabled={redirecting || (providersQ.data && !providersQ.data.esewa.available)} onClick={payEsewa} className="btn-primary w-full !text-lg">{redirecting ? 'Opening eSewa…' : 'Pay with eSewa'}</button>
  <p className="help -mt-2">Opens eSewa so you can pay safely.</p>
  {providersQ.data?.cardDemo?.available && <div className="border-2 border-slate-300 rounded-2xl p-4"><p className="font-extrabold text-lg">Card (Demo) — test card, no real money</p><p className="text-slate-700 mb-3">Use 4242 4242 4242 4242, any future date, any 3-digit code.</p><DemoCardForm bookingId={idOf(booking)} totalText={formatNPR(total)} onPaid={onPaid}/></div>}
 </div>
 <button className="btn-secondary w-full mt-5" onClick={onClose}>Pay later</button></div></div>;
}
function RescheduleModal({ booking, onClose }) {
    const { toast } = useToast();
    const qc = useQueryClient();
    const [date, setDate] = useState(todayKT());
    const [slot, setSlot] = useState(null);
    const fid = idOf(booking.facilityId || booking.facility);
    const aq = useQuery({ queryKey: ['avail', fid, date], queryFn: () => get(`/facilities/${fid}/availability`, { date }), retry: 1 });
    const slots = aq.data?.slots || normalizeList(aq.data).items;
    const m = useMutation({ mutationFn: () => post(`/bookings/${idOf(booking)}/reschedule`, { startAt: slot.startAt, endAt: slot.endAt }), onSuccess: () => { toast('Done — your booking time is changed.'); qc.invalidateQueries({ queryKey: ['my-bookings'] }); onClose(); }, onError: (e) => toast(errMsg(e), 'error') });
    return <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Reschedule booking"><div className="bg-white rounded-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-auto"><h3 className="font-extrabold text-lg">Reschedule {booking.bookingCode || ''}</h3><p className="text-sm text-slate-600 mt-1">Current: {fmtDateTime(booking.startAt)}. Pick a new available slot — the server validates the change.</p>
 <div className="mt-4"><label className="label" htmlFor="rs-date">New date</label><input id="rs-date" type="date" className="input" min={todayKT()} value={date} onChange={e => { setDate(e.target.value); setSlot(null); }}/></div>
 {aq.isLoading ? <Skeleton className="h-32 mt-4"/> : aq.isError ? <ErrorState msg={errMsg(aq.error)} onRetry={() => aq.refetch()}/> : slots.length === 0 ? <p className="text-sm mt-4">No slots on this date.</p> : <div className="grid grid-cols-2 gap-2 mt-4">{slots.map((s, i) => { const avail = String(s.status || 'available').toLowerCase() === 'available'; return <button key={i} disabled={!avail} aria-pressed={slot?.startAt === s.startAt} onClick={() => setSlot(s)} className={`border rounded-xl p-3 text-left ${slot?.startAt === s.startAt ? 'border-emerald-600 bg-emerald-50' : avail ? '' : 'opacity-60 bg-slate-100'}`}><span className="font-bold block text-sm">{fmtTime(s.startTime || s.startAt)} – {fmtTime(s.endTime || s.endAt)}</span><span className="text-xs font-bold">{statusLabel(s.status)}</span>{s.priceBreakdown?.totalPaisa != null && <span className="block text-sm text-emerald-700">{formatNPR(s.priceBreakdown.totalPaisa)}</span>}</button>; })}</div>}
 <div className="flex gap-3 mt-6"><button className="btn-secondary flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1" disabled={!slot || m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'Rescheduling…' : 'Confirm reschedule'}</button></div></div></div>;
}
function ReviewModal({ booking, onClose }) {
    const { toast } = useToast();
    const [rating, setRating] = useState(5);
    const [comment, setComment] = useState('');
    const [err, setErr] = useState('');
    const m = useMutation({ mutationFn: () => post('/reviews', { bookingId: idOf(booking), rating, comment }), onSuccess: () => { toast('Review submitted. Thank you!'); onClose(); }, onError: (e) => setErr(errMsg(e)) });
    return <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Write a review"><form className="bg-white rounded-2xl max-w-md w-full p-6" onSubmit={e => { e.preventDefault(); if (rating < 1 || rating > 5) {
        setErr('Choose a rating from 1 to 5.');
        return;
    } m.mutate(); }}><h3 className="font-extrabold text-lg">Review {nameOf(booking.facilityId || booking.facility)}</h3>
 <div className="mt-4"><span className="label">Your rating</span><div className="flex gap-1" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(n)} className={`text-3xl ${n <= rating ? 'text-amber-500' : 'text-slate-300'}`}>★</button>)}</div></div>
 <div className="mt-4"><label className="label" htmlFor="rv-comment">Comment</label><textarea id="rv-comment" className="input" rows={4} value={comment} onChange={e => setComment(e.target.value)} placeholder="How was the ground and the lights?"/></div>
 {err && <p role="alert" className="text-red-600 text-sm mt-2">{err}</p>}
 <div className="flex gap-3 mt-5"><button type="button" className="btn-secondary flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1" disabled={m.isPending}>{m.isPending ? 'Submitting…' : 'Submit review'}</button></div></form></div>;
}
export function Receipt() {
    const { id } = useParams();
    const { toast } = useToast();
    const rq = useQuery({ queryKey: ['receipt', id], queryFn: () => get(`/bookings/${id}/receipt`), retry: 1 });
    const bq = useQuery({ queryKey: ['booking', id], queryFn: () => get(`/bookings/${id}`), retry: false });
    const r = rq.data?.receipt || rq.data || {};
    const b = rq.data?.booking || bq.data?.booking || bq.data || r.booking || {};
    const bd = r.priceBreakdown || b.priceBreakdown || {};
    const dlIcs = async () => { try {
        await downloadBlob(`/bookings/${id}/ics`, `hamroarena-booking-${id}.ics`);
    }
    catch (e) {
        toast(errMsg(e), 'error');
    } };
    if (rq.isLoading && bq.isLoading)
        return <Skeleton className="h-96"/>;
    if (rq.isError && bq.isError)
        return <ErrorState msg={errMsg(rq.error)} onRetry={() => { rq.refetch(); bq.refetch(); }}/>;
    return <div><div className="flex flex-wrap justify-between gap-3 mb-5 no-print"><Link className="text-emerald-700 font-bold text-sm" to="/my-bookings">← My bookings</Link><div className="flex gap-2"><button className="btn-secondary" onClick={dlIcs}>Add to calendar</button><button className="btn-primary" onClick={() => window.print()}>Print receipt</button></div></div>
 <div className="card p-7 max-w-2xl mx-auto"><p className="font-black text-xl">HamroArena <span className="text-sm font-semibold text-slate-500">receipt</span></p>
 <dl className="mt-6 space-y-3 text-sm">
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-500">Receipt no.</dt><dd className="font-bold">{r.receiptNumber || r.receiptNo || b.bookingCode || id}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-500">Booking code</dt><dd className="font-bold">{b.bookingCode || r.bookingCode || id}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Booked by</dt><dd>{nameOf(r.user || b.userId || b.user)}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Ground</dt><dd className="text-right">{nameOf(b.facilityId || b.facility || r.facility)}<br /><span className="text-slate-500">{nameOf(b.venueId || b.venue || r.venue)}</span></dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-500">When</dt><dd>{fmtDateTime(b.startAt || r.startAt)} – {fmtTime(b.endAt || r.endAt)}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-500">Status</dt><dd>{statusLabel(b.status || r.status)} · {statusLabel(b.paymentStatus || r.paymentStatus || '')}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Paid with</dt><dd>{statusLabel(r.provider || b.paymentMethod || r.paymentMethod || b.provider || '')} {r.paymentReference || b.paymentId ? `· ${r.paymentReference || idOf(b.paymentId)}` : ''}</dd></div>
  <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">How you paid</dt><dd className="font-semibold">{statusLabel(r.payment?.provider || r.provider || b.paymentMethod || '')}{r.payment?.cardLast4 ? ` ···· ${r.payment.cardLast4}` : ''}</dd></div>
  {(r.providerRef || b.providerRef || r.payment?.providerRef || r.pidx) && <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Payment reference</dt><dd className="font-mono text-xs break-all text-right">{r.providerRef || b.providerRef || r.payment?.providerRef || r.pidx}</dd></div>}
  {(r.providerTxnId || b.providerTxnId || r.payment?.providerTxnId || r.transaction_id) && <div className="flex justify-between border-b pb-2"><dt className="text-slate-500">Transaction ID</dt><dd className="font-mono text-xs break-all text-right">{r.providerTxnId || b.providerTxnId || r.payment?.providerTxnId || r.transaction_id}</dd></div>}
  {bd.basePaisa != null && <div className="flex justify-between"><dt className="text-slate-500">Base</dt><dd>{formatNPR(bd.basePaisa)}</dd></div>}
  {bd.taxPaisa != null && <div className="flex justify-between"><dt className="text-slate-500">Tax/fees</dt><dd>{formatNPR(bd.taxPaisa)}</dd></div>}
  <div className="flex justify-between text-lg font-extrabold border-t pt-3"><dt>Total</dt><dd>{formatNPR(bd.totalPaisa ?? r.totalPaisa ?? bookingTotal(b))}</dd></div>
 </dl><p className="text-xs text-slate-500 mt-6">Issued {fmtDateTime(r.issuedAt || r.createdAt || new Date().toISOString())}. Show your booking code at the ground. Times are Nepal time.</p></div></div>;
}
export function MyRegistrations() {
    const q = useQuery({ queryKey: ['my-registrations'], queryFn: () => get('/registrations/me'), retry: 1 });
    const items = normalizeList(q.data).items;
    return <div><PageHead title="My competitions" desc="Competitions you have joined, on your own or with a team."/>
 {q.isLoading ? <Skeleton className="h-56"/> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : items.length === 0 ? <EmptyState title="No registrations yet" desc="Browse competitions and register before the deadline." action={<Link className="btn-primary" to="/competitions">Browse competitions</Link>}/> :
            <div className="space-y-4">{items.map((r) => <article key={idOf(r)} className="card p-5 flex flex-wrap justify-between gap-3"><div><h2 className="font-extrabold">{nameOf(r.competitionId || r.competition)}</h2><p className="text-sm text-slate-600">{r.teamId ? `Team: ${nameOf(r.teamId)}` : 'Individual entry'} · Submitted {fmtDate(r.submittedAt || r.createdAt)}</p>{r.reviewNotes && <p className="text-sm text-slate-600 mt-1">{r.reviewNotes}</p>}</div><div className="flex items-center gap-2"><Badge tone={statusTone(r.status)}>{statusLabel(r.status)}</Badge><Link className="btn-secondary" to={`/competitions/${idOf(r.competitionId || r.competition)}`}>View</Link></div></article>)}</div>}
 </div>;
}
export function MyTeams() {
    const { toast } = useToast();
    const qc = useQueryClient();
    const { user } = useAuth();
    const q = useQuery({ queryKey: ['my-teams'], queryFn: () => get('/teams/me'), retry: 1 });
    const teams = normalizeList(q.data).items;
    const sportsQ = useQuery({ queryKey: ['sports'], queryFn: () => get('/sports'), retry: false });
    const sports = normalizeList(sportsQ.data).items;
    const [form, setForm] = useState({ name: '', sportId: '', description: '' });
    const [code, setCode] = useState('');
    const [inviteFor, setInviteFor] = useState(null);
    const [inviteCode, setInviteCode] = useState('');
    const [removeTarget, setRemoveTarget] = useState(null);
    const createMut = useMutation({ mutationFn: () => post('/teams', { name: form.name, sportId: form.sportId || undefined, description: form.description || undefined }), onSuccess: () => { toast('Team created.'); setForm({ name: '', sportId: '', description: '' }); qc.invalidateQueries({ queryKey: ['my-teams'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    const joinMut = useMutation({ mutationFn: () => post('/teams/invites/accept', { code }), onSuccess: () => { toast('Joined team!'); setCode(''); qc.invalidateQueries({ queryKey: ['my-teams'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    const inviteMut = useMutation({ mutationFn: (tid) => post(`/teams/${tid}/invites`, {}), onSuccess: (d) => { setInviteCode(d?.code || d?.inviteCode || d?.token || JSON.stringify(d)); toast('Invite code generated.'); }, onError: (e) => toast(errMsg(e), 'error') });
    const removeMut = useMutation({ mutationFn: ({ tid, uid }) => post(`/teams/${tid}/members/${uid}/remove`, {}), onSuccess: () => { toast('Member removed.'); setRemoveTarget(null); qc.invalidateQueries({ queryKey: ['my-teams'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    return <div><PageHead title="My teams" desc="Create a team, invite players with a code, and register together."/>
 <div className="grid lg:grid-cols-2 gap-6 mb-6">
  <form className="card p-6 space-y-3" onSubmit={e => { e.preventDefault(); if (!form.name.trim()) {
        toast('Team name is required.', 'error');
        return;
    } createMut.mutate(); }}><h2 className="font-extrabold text-lg">Create a team</h2><div><label className="label" htmlFor="t-name">Team name</label><input id="t-name" className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div><div><label className="label" htmlFor="t-sport">Sport</label><select id="t-sport" className="input" value={form.sportId} onChange={e => setForm({ ...form, sportId: e.target.value })}><option value="">Select sport</option>{sports.map((s) => <option key={idOf(s)} value={idOf(s)}>{nameOf(s)}</option>)}</select></div><div><label className="label" htmlFor="t-desc">Description (optional)</label><textarea id="t-desc" className="input" rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}/></div><button className="btn-primary" disabled={createMut.isPending}>{createMut.isPending ? 'Creating…' : 'Create team'}</button></form>
  <form className="card p-6 space-y-3" onSubmit={e => { e.preventDefault(); if (!code.trim()) {
        toast('Enter an invite code.', 'error');
        return;
    } joinMut.mutate(); }}><h2 className="font-extrabold text-lg">Join with invite code</h2><div><label className="label" htmlFor="t-code">Invite code</label><input id="t-code" className="input" value={code} onChange={e => setCode(e.target.value)} placeholder="Paste the code from your captain"/></div><button className="btn-primary" disabled={joinMut.isPending}>{joinMut.isPending ? 'Joining…' : 'Join team'}</button></form>
 </div>
 {inviteCode && <div className="card p-5 mb-6 border-emerald-300 bg-emerald-50"><p className="font-bold">Invite code for {inviteFor?.name}:</p><p className="font-mono text-lg mt-1 break-all">{inviteCode}</p><p className="text-xs text-slate-600">Share this code with players — they can join from “Join with invite code”. Codes may expire.</p></div>}
 {q.isLoading ? <Skeleton className="h-56"/> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : teams.length === 0 ? <EmptyState title="No teams yet" desc="Create your first team above, or join with an invite code."/> :
            <div className="space-y-5">{teams.map((t) => {
                    const members = t.members || [];
                    const isCaptain = idOf(t.captainId || t.captain) === idOf(user) || String(t.captainId || '') === idOf(user);
                    return <article key={idOf(t)} className="card p-6"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-extrabold text-lg">{t.name}</h2><p className="text-sm text-slate-600">{nameOf(t.sportId || t.sport)} · Captain: {nameOf(t.captainId || t.captain)}</p>{t.description && <p className="text-sm text-slate-600 mt-1">{t.description}</p>}</div>{isCaptain && <button className="btn-secondary" disabled={inviteMut.isPending} onClick={() => { setInviteFor(t); inviteMut.mutate(idOf(t)); }}>Generate invite code</button>}</div>
 <h3 className="font-bold mt-4 mb-2">Roster ({members.length})</h3>{members.length === 0 ? <p className="text-sm text-slate-500">Roster details will appear here.</p> : <ul className="divide-y">{members.map((m, i) => { const mu = m.userId || m.user || m; const uid = idOf(mu); return <li key={uid || i} className="py-2 flex justify-between gap-3"><span className="text-sm">{nameOf(mu)} {m.role ? `· ${statusLabel(m.role)}` : ''} {m.status ? `· ${statusLabel(m.status)}` : ''}</span>{isCaptain && uid && uid !== idOf(user) && <button className="text-red-600 text-sm font-semibold" onClick={() => setRemoveTarget({ tid: idOf(t), uid, name: nameOf(mu) })}>Remove</button>}</li>; })}</ul>}
 </article>;
                })}</div>}
 <ConfirmDialog open={!!removeTarget} title={`Remove ${removeTarget?.name || 'member'}?`} desc="They will lose access to this team's roster and team registrations." confirmLabel="Remove" danger pending={removeMut.isPending} onCancel={() => setRemoveTarget(null)} onConfirm={() => removeMut.mutate(removeTarget)}/>
 </div>;
}
export function Notifications() {
    const { toast } = useToast();
    const qc = useQueryClient();
    const q = useQuery({ queryKey: ['notifications'], queryFn: () => get('/notifications/me'), retry: 1 });
    const items = normalizeList(q.data).items;
    const readMut = useMutation({ mutationFn: (id) => patch(`/notifications/${id}/read`, {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }), onError: (e) => toast(errMsg(e), 'error') });
    const allMut = useMutation({ mutationFn: () => patch('/notifications/me/read-all', {}), onSuccess: () => { toast('All notifications marked read.'); qc.invalidateQueries({ queryKey: ['notifications'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    return <div><div className="flex justify-between gap-3 flex-wrap"><PageHead title="Notifications" desc="Booking, competition and support updates."/><button className="btn-secondary h-fit" disabled={allMut.isPending} onClick={() => allMut.mutate()}>Mark all read</button></div>
 {q.isLoading ? <Skeleton className="h-56"/> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : items.length === 0 ? <EmptyState title="No notifications" desc="Updates about your bookings and competitions will appear here."/> :
            <ul className="space-y-3">{items.map((n) => { const unread = !n.readAt && !n.isRead; return <li key={idOf(n)} className={`card p-4 flex justify-between gap-3 ${unread ? 'border-emerald-300' : ''}`}><div><p className="font-bold text-sm">{n.title || 'Notification'} {unread && <Badge tone="emerald">New</Badge>}</p><p className="text-sm text-slate-600">{n.message || n.body}</p><p className="text-xs text-slate-400 mt-1">{fmtDateTime(n.createdAt)}</p></div>{unread && <button className="btn-secondary h-fit" disabled={readMut.isPending} onClick={() => readMut.mutate(idOf(n))}>Mark read</button>}</li>; })}</ul>}
 </div>;
}
export function Profile() {
    const { user, refetch } = useAuth();
    const { toast } = useToast();
    const sportsQ = useQuery({ queryKey: ['sports'], queryFn: () => get('/sports'), retry: false });
    const sports = normalizeList(sportsQ.data).items;
    const [name, setName] = useState(user?.name || '');
    const [phone, setPhone] = useState(user?.phone || '');
    const [prefs, setPrefs] = useState((user?.preferredSports || []).map(idOf));
    React.useEffect(() => { setName(user?.name || ''); setPhone(user?.phone || ''); setPrefs((user?.preferredSports || []).map(idOf)); }, [user?._id || user?.id]);
    const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
    const [errs, setErrs] = useState({});
    const saveMut = useMutation({ mutationFn: () => patch('/users/me', { name, phone: phone || undefined, preferredSports: prefs }), onSuccess: () => { toast('Profile saved.'); refetch(); }, onError: (e) => toast(errMsg(e), 'error') });
    const pwMut = useMutation({ mutationFn: () => post('/auth/change-password', { currentPassword: pw.current, newPassword: pw.next }), onSuccess: () => { toast('Password changed.'); setPw({ current: '', next: '', confirm: '' }); }, onError: (e) => setErrs({ pw: errMsg(e) }) });
    const toggle = (id) => setPrefs(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);
    return <div><PageHead title="My details" desc={`${user?.email || ''} · ${user?.role === 'admin' ? 'Admin account' : 'Normal user account'}`}/>
 <div className="grid lg:grid-cols-2 gap-6">
 <form className="card p-6 space-y-4" onSubmit={e => { e.preventDefault(); if (!name.trim()) {
        setErrs({ name: 'Name is required.' });
        return;
    } saveMut.mutate(); }}><h2 className="font-extrabold text-lg">Your details</h2><div><label className="label" htmlFor="p-name">Display name</label><input id="p-name" className="input" value={name} onChange={e => setName(e.target.value)}/><FieldError msg={errs.name}/></div><div><label className="label" htmlFor="p-phone">Phone</label><input id="p-phone" className="input" value={phone} onChange={e => setPhone(e.target.value)}/></div><fieldset><legend className="label">Preferred sports</legend><div className="flex flex-wrap gap-2">{sports.map((s) => <label key={idOf(s)} className={`border rounded-full px-3 py-1.5 text-sm cursor-pointer ${prefs.includes(idOf(s)) ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white'}`}><input type="checkbox" className="sr-only" checked={prefs.includes(idOf(s))} onChange={() => toggle(idOf(s))}/>{nameOf(s)}</label>)}</div></fieldset><button className="btn-primary" disabled={saveMut.isPending}>{saveMut.isPending ? 'Saving…' : 'Save profile'}</button></form>
 <form className="card p-6 space-y-4" onSubmit={e => { e.preventDefault(); if (pw.next.length < 8) {
        setErrs({ pw: 'New password must be at least 8 characters.' });
        return;
    } if (pw.next !== pw.confirm) {
        setErrs({ pw: 'New passwords do not match.' });
        return;
    } pwMut.mutate(); }}><h2 className="font-extrabold text-lg">Change password</h2><div><label className="label" htmlFor="pw-cur">Current password</label><input id="pw-cur" type="password" className="input" autoComplete="current-password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })}/></div><div><label className="label" htmlFor="pw-new">New password</label><input id="pw-new" type="password" className="input" autoComplete="new-password" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })}/></div><div><label className="label" htmlFor="pw-conf">Confirm new password</label><input id="pw-conf" type="password" className="input" autoComplete="new-password" value={pw.confirm} onChange={e => setPw({ ...pw, confirm: e.target.value })}/></div>{errs.pw && <p role="alert" className="text-red-600 text-sm">{errs.pw}</p>}<button className="btn-primary" disabled={pwMut.isPending}>{pwMut.isPending ? 'Updating…' : 'Change password'}</button></form>
 </div></div>;
}
export function Support() {
    const { toast } = useToast();
    const qc = useQueryClient();
    const [selected, setSelected] = useState(null);
    const q = useQuery({ queryKey: ['my-tickets'], queryFn: () => get('/support/tickets/me'), retry: 1 });
    const tickets = normalizeList(q.data).items;
    const [form, setForm] = useState({ category: 'booking', subject: '', message: '' });
    const createMut = useMutation({ mutationFn: () => post('/support/tickets', form), onSuccess: () => { toast('Message sent. We will reply here.'); setForm({ category: 'booking', subject: '', message: '' }); qc.invalidateQueries({ queryKey: ['my-tickets'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    return <div><PageHead title="Help & support" desc="Ask us about bookings, payments, competitions or your account."/>
 <div className="grid lg:grid-cols-2 gap-6 items-start">
 <form className="card p-6 space-y-3" onSubmit={e => { e.preventDefault(); if (!form.subject.trim() || !form.message.trim()) {
        toast('Subject and message are required.', 'error');
        return;
    } createMut.mutate(); }}><h2 className="font-extrabold text-lg">Send us a message</h2><div><label className="label" htmlFor="s-cat">What is this about?</label><select id="s-cat" className="input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}><option value="booking">Booking</option><option value="payment">Payment</option><option value="competition">Competition</option><option value="venue">Venue</option><option value="account">Account</option><option value="other">Other</option></select></div><div><label className="label" htmlFor="s-subj">Short title</label><input id="s-subj" className="input" value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })}/></div><div><label className="label" htmlFor="s-msg">Your message</label><textarea id="s-msg" className="input" rows={4} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })}/></div><button className="btn-primary" disabled={createMut.isPending}>{createMut.isPending ? 'Sending…' : 'Send message'}</button></form>
 <div>{q.isLoading ? <Skeleton className="h-56"/> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : tickets.length === 0 ? <EmptyState title="No tickets yet" desc="Create a ticket and our team will reply here."/> : <ul className="space-y-3">{tickets.map((t) => <li key={idOf(t)}><button className={`card p-4 w-full text-left ${selected && idOf(selected) === idOf(t) ? 'border-emerald-500' : ''}`} onClick={() => setSelected(t)}><span className="flex justify-between gap-2"><strong className="text-sm">{t.subject}</strong><Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge></span><span className="text-xs text-slate-500 block mt-1">{t.ticketCode || idOf(t)} · {statusLabel(t.category)} · {fmtDate(t.updatedAt || t.createdAt)}</span></button></li>)}</ul>}
 {selected && <TicketThread ticketId={idOf(selected)} base="/support/tickets"/>}
 </div></div></div>;
}
export function TicketThread({ ticketId, base, admin }) {
    const { toast } = useToast();
    const qc = useQueryClient();
    const [msg, setMsg] = useState('');
    const q = useQuery({ queryKey: ['ticket', ticketId, base], queryFn: async () => { try {
            return await get(`${base}/${ticketId}`);
        }
        catch (e) {
            return await get(`/support/tickets/${ticketId}`);
        } }, retry: 1 });
    const t = q.data?.ticket || q.data || {};
    const messages = t.messages || normalizeList(q.data).items;
    const m = useMutation({ mutationFn: () => post(`/support/tickets/${ticketId}/messages`, { message: msg, body: msg }), onSuccess: () => { setMsg(''); qc.invalidateQueries({ queryKey: ['ticket', ticketId] }); qc.invalidateQueries({ queryKey: ['my-tickets'] }); qc.invalidateQueries({ queryKey: ['admin-tickets'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    const statusMut = useMutation({ mutationFn: (status) => patch(`/admin/support/tickets/${ticketId}`, { status }), onSuccess: () => { toast('Ticket updated.'); qc.invalidateQueries({ queryKey: ['ticket', ticketId] }); qc.invalidateQueries({ queryKey: ['admin-tickets'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    if (q.isLoading)
        return <Skeleton className="h-40 mt-4"/>;
    if (q.isError)
        return <div className="mt-4"><ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/></div>;
    return <div className="card p-5 mt-4"><h3 className="font-extrabold">{t.subject || 'Ticket'}</h3><p className="text-xs text-slate-500">{t.ticketCode || ticketId} · {statusLabel(t.status)}</p>
 <ul className="space-y-3 mt-4">{messages.length === 0 && t.message ? <li className="text-sm bg-slate-50 rounded-xl p-3">{t.message}</li> : messages.map((mm, i) => <li key={idOf(mm) || i} className="text-sm bg-slate-50 rounded-xl p-3"><p className="font-semibold text-xs text-slate-500">{nameOf(mm.senderId || mm.sender || mm.author)} · {fmtDateTime(mm.createdAt)}</p><p className="mt-1">{mm.message || mm.body || mm.text}</p></li>)}</ul>
 {admin && <div className="flex flex-wrap gap-2 mt-4">{['in_progress', 'waiting_customer', 'resolved', 'closed'].map(s => <button key={s} className="btn-secondary !py-1.5" disabled={statusMut.isPending} onClick={() => statusMut.mutate(s)}>{statusLabel(s)}</button>)}</div>}
 <form className="mt-4 space-y-2" onSubmit={e => { e.preventDefault(); if (!msg.trim())
        return; m.mutate(); }}><label className="label" htmlFor={`reply-${ticketId}`}>Reply</label><textarea id={`reply-${ticketId}`} className="input" rows={3} value={msg} onChange={e => setMsg(e.target.value)}/><button className="btn-primary" disabled={m.isPending}>{m.isPending ? 'Sending…' : 'Send reply'}</button></form></div>;
}
