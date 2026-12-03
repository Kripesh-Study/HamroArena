import React, { useState } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { get, post, normalizeList, errMsg, downloadBlob } from '../lib/api';
import { formatNPR, fmtDate, fmtDateShort, fmtTime, todayKT, nameOf, idOf, statusLabel, slotLabel } from '../lib/format';
import { Skeleton, EmptyState, ErrorState, Badge, Stars, FacilityArt, BookingSteps, DemoCardForm, pricePerText } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { fetchProviders, startEsewaPayment } from '../lib/payment';
export default function FacilityDetail() {
    const { id } = useParams();
    const loc = useLocation();
    const qc = useQueryClient();
    const { user, isAuthed } = useAuth();
    const { toast } = useToast();
    const [date, setDate] = useState(todayKT());
    const [slot, setSlot] = useState(null);
    const [sportId, setSportId] = useState('');
    const [created, setCreated] = useState(null); // booking waiting for payment
    const [done, setDone] = useState(null); // paid booking
    const [payError, setPayError] = useState('');
    const [redirecting, setRedirecting] = useState(false);
    const providersQ = useQuery({ queryKey: ['payment-providers'], queryFn: fetchProviders, retry: false });
    const providers = providersQ.data;
    const facQ = useQuery({ queryKey: ['facility', id], queryFn: () => get(`/facilities/${id}`), retry: 1 });
    const f = facQ.data?.facility || facQ.data || {};
    const sports = (f.supportedSports || f.sports || []);
    const availQ = useQuery({ queryKey: ['avail', id, date], queryFn: () => get(`/facilities/${id}/availability`, { date }), enabled: !!id, retry: 1 });
    const slots = availQ.data?.slots || normalizeList(availQ.data).items;
    const revQ = useQuery({ queryKey: ['reviews', id], queryFn: () => get(`/facilities/${id}/reviews`), retry: false });
    const reviews = normalizeList(revQ.data).items;
    const avg = reviews.length ? reviews.reduce((a, r) => a + Number(r.rating || 0), 0) / reviews.length : 0;
    const effectiveSport = sportId || idOf(sports[0]) || sports[0]?.slug || '';
    // Step 1 of payment: create the booking. It is NOT confirmed yet — it
    // becomes confirmed only after payment succeeds.
    const createMut = useMutation({ mutationFn: async (method) => {
            let holdId;
            try {
                const h = await post('/bookings/holds', { facilityId: id, sportId: effectiveSport || undefined, startAt: slot.startAt, endAt: slot.endAt });
                holdId = h?.holdId || h?._id || h?.id;
            }
            catch (e) { /* hold optional; server re-validates on booking */ }
            const b = await post('/bookings', { facilityId: id, sportId: effectiveSport || undefined, startAt: slot.startAt, endAt: slot.endAt, paymentMethod: method, holdId });
            return b?.booking || b;
        }, onSuccess: (booking) => { setCreated(booking); setPayError(''); qc.invalidateQueries({ queryKey: ['avail', id, date] }); qc.invalidateQueries({ queryKey: ['my-bookings'] }); }, onError: (e) => { setPayError(errMsg(e)); availQ.refetch(); } });
    const payEsewa = async () => {
        if (!created) return;
        setPayError('');
        setRedirecting(true);
        try { await startEsewaPayment(idOf(created)); }
        catch (e) { setRedirecting(false); setPayError(errMsg(e)); }
    };
    const onDemoPaid = (d) => {
        setDone(d?.booking || created);
        setCreated(null);
        toast('Payment done — you are booked!');
        qc.invalidateQueries({ queryKey: ['my-bookings'] });
        qc.invalidateQueries({ queryKey: ['avail', id, date] });
    };
    const dlIcs = async (bookingId) => { try { await downloadBlob(`/bookings/${bookingId}/ics`, `hamroarena-booking-${bookingId}.ics`); } catch (e) { toast(errMsg(e), 'error'); } };
    if (facQ.isLoading)
        return <div className="max-w-6xl mx-auto px-4 py-8"><Skeleton className="h-96"/></div>;
    if (facQ.isError)
        return <div className="max-w-3xl mx-auto px-4 py-8"><ErrorState msg={errMsg(facQ.error)} onRetry={() => facQ.refetch()}/></div>;
    const price = f.basePricePaisa ?? f.pricePaisa;
    const hours = f.operatingHours || f.hours;
    const dayNames = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
    const hoursText = typeof hours === 'string' ? hours : hours ? Object.entries(hours).map(([k, v]) => `${dayNames[k] || k}: ${v && typeof v === 'object' ? (v.closed ? 'Closed' : `${fmtTime(v.open)}–${fmtTime(v.close)}`) : v}`).join(' · ') : 'Ask the venue for opening times';
    const bd = slot?.priceBreakdown || {};
    const totalPaisa = bd.totalPaisa ?? slot?.pricePaisa ?? price;
    const step = done ? 4 : (slot || created) ? 3 : 2;
    return <div className="max-w-7xl mx-auto px-4 py-8">
  <Link to="/facilities" className="text-emerald-700 font-bold">← All grounds</Link>
  <div className="mt-4"><BookingSteps current={step}/></div>
  <div className="grid lg:grid-cols-[1fr_400px] gap-6 mt-6 items-start">
   <div>
    <div className="card overflow-hidden"><FacilityArt name={f.name} sport={nameOf(sports[0])}/><div className="p-6">
     <div className="flex flex-wrap justify-between gap-3"><div><h1 className="text-3xl font-extrabold">{f.name || 'Ground'}</h1><p className="text-slate-700 mt-1">{nameOf(f.venueId || f.venue)}{(f.area || f.venueId?.area) ? ` · ${f.area || f.venueId?.area}` : ''}{(f.city || f.venueId?.city) ? `, ${f.city || f.venueId?.city}` : ''}</p></div><div className="text-right"><p className="text-slate-600">Price from</p><p className="text-2xl font-black text-emerald-700">{price != null ? `${formatNPR(price)} ${pricePerText(f)}` : '—'}</p><p className="text-slate-600">Each booking is {f.slotDurationMinutes || 60} minutes</p></div></div>
     {reviews.length > 0 && <p className="mt-2"><Stars value={avg}/> <span className="text-slate-600">({reviews.length} reviews)</span></p>}
     <div className="flex flex-wrap gap-1.5 mt-3">{sports.map((s) => <Badge key={idOf(s) || nameOf(s)} tone="emerald">{nameOf(s)}</Badge>)}{f.facilityType && <Badge>{f.facilityType}</Badge>}{f.surface && <Badge>{f.surface}</Badge>}{f.capacity && <Badge>Up to {f.capacity} players</Badge>}</div>
     {f.description && <p className="mt-4 text-slate-800">{f.description}</p>}
     <dl className="grid sm:grid-cols-2 gap-4 mt-6">
      <div><dt className="font-bold">Opening times</dt><dd className="text-slate-700">{hoursText}</dd></div>
      <div><dt className="font-bold">About the price</dt><dd className="text-slate-700">Weekends and busy hours can cost a little more. You always see the exact total before you pay — no surprises.</dd></div>
      <div><dt className="font-bold">What is there?</dt><dd className="text-slate-700">{(f.amenities || []).length ? (f.amenities || []).join(', ') : 'Ask the venue for details.'}</dd></div>
      <div><dt className="font-bold">Ground rules</dt><dd className="text-slate-700">{f.rules || 'Follow the venue rules, arrive on time, and wear suitable shoes for the surface.'}</dd></div>
      <div className="sm:col-span-2"><dt className="font-bold">If you need to cancel</dt><dd className="text-slate-700">{f.cancellationPolicy || 'Cancel more than 24 hours before your time for a full refund. Between 6 and 24 hours you get half back. Less than 6 hours before, there is no refund. Cancel any time from My Bookings.'}</dd></div>
     </dl></div></div>
    <section className="card p-6 mt-6" aria-labelledby="slots-h"><h2 id="slots-h" className="text-xl font-extrabold">Step 2: Choose a date & time</h2>
     <div className="grid sm:grid-cols-2 gap-3 mt-4 max-w-lg"><div><label className="label" htmlFor="bk-date">Choose a date</label><input id="bk-date" type="date" className="input" min={todayKT()} value={date} onChange={e => { setDate(e.target.value); setSlot(null); setCreated(null); setDone(null); }}/><p className="help">Times are Nepal time.</p></div>
     {sports.length > 1 && <div><label className="label" htmlFor="bk-sport">Sport</label><select id="bk-sport" className="input" value={effectiveSport} onChange={e => setSportId(e.target.value)}>{sports.map((s) => <option key={idOf(s) || nameOf(s)} value={idOf(s) || s.slug || nameOf(s)}>{nameOf(s)}</option>)}</select></div>}</div>
     <div className="flex flex-wrap gap-4 mt-5" aria-label="What the time labels mean">
       <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded bg-emerald-600 inline-block" aria-hidden="true"></span><strong>Free</strong> — you can book this time</span>
       <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded bg-slate-400 inline-block" aria-hidden="true"></span><strong>Taken</strong> — someone else booked it</span>
       <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded bg-emerald-100 border-2 border-emerald-600 inline-block" aria-hidden="true"></span><strong>Selected</strong> — the time you picked</span>
     </div>
     {availQ.isLoading ? <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-5">{[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-20"/>)}</div>
            : availQ.isError ? <div className="mt-5"><ErrorState msg={errMsg(availQ.error)} onRetry={() => availQ.refetch()}/></div>
                : slots.length === 0 ? <div className="mt-5"><EmptyState title="No times on this date" desc="The ground may be closed that day. Try another date."/></div>
                    : <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-5" role="group" aria-label="Times you can pick">{slots.map((s, i) => { const st = String(s.status || 'available').toLowerCase(); const avail = st === 'available'; const total = s.priceBreakdown?.totalPaisa ?? s.pricePaisa; const selected = slot && slot.startAt === s.startAt; return <button key={i} type="button" disabled={!avail} aria-pressed={!!selected} aria-label={`${fmtTime(s.startTime || s.startAt)} to ${fmtTime(s.endTime || s.endAt)}, ${selected ? 'Selected' : slotLabel(st)}${total != null ? `, ${formatNPR(total)}` : ''}`} onClick={() => { setSlot(s); setCreated(null); setDone(null); setPayError(''); }} className={`slot-btn ${selected ? 'border-emerald-600 bg-emerald-100 ring-2 ring-emerald-300' : avail ? 'border-emerald-600 bg-white hover:bg-emerald-50' : 'border-slate-200 bg-slate-100 opacity-70 cursor-not-allowed'}`}><span className="font-bold block text-lg">{fmtTime(s.startTime || s.startAt)} – {fmtTime(s.endTime || s.endAt)}</span><span className={`font-bold block mt-1 ${avail ? 'text-emerald-800' : 'text-slate-600'}`}>{selected ? 'Selected' : slotLabel(st)}</span>{total != null && <span className="text-emerald-800 font-semibold">{formatNPR(total)}</span>}</button>; })}</div>}
     <p className="text-slate-600 mt-3">We check the time again when you pay, so two people can never book the same time.</p>
    </section>
    <section className="card p-6 mt-6" aria-labelledby="rev-h"><h2 id="rev-h" className="text-xl font-extrabold">What players say</h2>
     {revQ.isLoading ? <Skeleton className="h-24 mt-4"/> : reviews.length === 0 ? <p className="text-slate-700 mt-2">No reviews yet. Reviews appear after people play here.</p> :
            <ul className="divide-y mt-3">{reviews.map((r) => <li key={idOf(r)} className="py-4"><Stars value={Number(r.rating || 0)}/><p className="mt-1">{r.comment}</p><p className="text-slate-600 mt-1">{nameOf(r.userId || r.user)} · {fmtDate(r.createdAt)}</p><ReportReview id={idOf(r)}/></li>)}</ul>}
    </section>
   </div>
   <aside className="card p-6 lg:sticky lg:top-24" aria-labelledby="sum-h"><h2 id="sum-h" className="text-xl font-extrabold">{done ? 'You\u2019re booked!' : 'Step 3: Pay'}</h2>
    {done ? <div className="mt-4"><div className="rounded-xl bg-emerald-50 border-2 border-emerald-300 p-5 text-center"><p className="font-bold text-emerald-900 text-lg">Payment done — see you on the ground!</p><p className="mt-2">Your booking code</p><p className="text-3xl font-black tracking-wide">{done.bookingCode || idOf(done)}</p><p className="mt-2">{fmtDate(done.startAt)} · {fmtTime(done.startAt)} – {fmtTime(done.endAt)}</p><p>Total paid: <strong>{formatNPR(done.priceBreakdown?.totalPaisa ?? done.totalPaisa ?? totalPaisa)}</strong></p><p className="text-slate-700 mt-2">Show this code at the ground when you arrive.</p></div>
      <button className="btn-primary w-full mt-4" onClick={() => dlIcs(idOf(done))}>Add to calendar</button>
      <Link className="btn-secondary w-full mt-2" to={`/my-bookings/${idOf(done)}/receipt`}>See receipt</Link>
      <Link className="btn-secondary w-full mt-2" to="/my-bookings">Go to my bookings</Link></div>
            : !slot ? <div className="mt-3"><p className="text-slate-700">First pick a <strong>Free</strong> time on the left. Then you can pay here.</p><p className="text-slate-700 mt-2">Prices start from <strong>{price != null ? `${formatNPR(price)} ${pricePerText(f)}` : '—'}</strong>.</p></div>
                : <div className="mt-4 space-y-4">
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4"><p className="font-bold">You picked:</p><p className="text-lg">{fmtDateShort(date)} · {fmtTime(slot.startTime || slot.startAt)} – {fmtTime(slot.endTime || slot.endAt)}</p><p className="text-slate-700">{f.name}</p>
      <dl className="border-t pt-3 mt-3 space-y-1">{bd.basePaisa != null && <div className="flex justify-between"><dt>Ground price</dt><dd>{formatNPR(bd.basePaisa)}</dd></div>}{bd.adjustmentsPaisa ? <div className="flex justify-between"><dt>Weekend / busy-hour extra</dt><dd>{formatNPR(bd.adjustmentsPaisa)}</dd></div> : null}<div className="flex justify-between font-extrabold text-lg border-t pt-2"><dt>Total to pay</dt><dd>{formatNPR(totalPaisa)}</dd></div></dl></div>
      {!isAuthed ? <div><p className="text-slate-700">Sign in to finish booking. We will bring you back to this page.</p><Link className="btn-primary w-full mt-3" to={`/login?next=${encodeURIComponent(loc.pathname)}`}>Sign in to book</Link><Link className="btn-secondary w-full mt-2" to={`/register?next=${encodeURIComponent(loc.pathname)}`}>Create account</Link></div>
                        : !created ? <div className="space-y-3">
        <p className="font-bold">How do you want to pay?</p>
        {providers?.sandbox && <p className="font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">Test mode: payments here use test accounts. No real money moves.</p>}
        <button type="button" disabled={createMut.isPending || (providers && !providers.esewa.available)} onClick={() => createMut.mutate('esewa')} className="w-full text-left border-2 border-emerald-600 rounded-2xl p-4 hover:bg-emerald-50 disabled:opacity-50">
          <span className="font-extrabold text-lg block">Pay with eSewa</span>
          <span className="text-slate-700">Opens eSewa so you can pay safely with your eSewa account. {providers && !providers.esewa.available ? 'eSewa is not available right now.' : ''}</span>
        </button>
        {providers?.cardDemo?.available && <button type="button" disabled={createMut.isPending} onClick={() => createMut.mutate('card_demo')} className="w-full text-left border-2 border-slate-400 rounded-2xl p-4 hover:bg-slate-50 disabled:opacity-50">
          <span className="font-extrabold text-lg block">Card (Demo) — test card, no real money</span>
          <span className="text-slate-700">For trying out HamroArena. Use card 4242 4242 4242 4242, any future date, any 3-digit code.</span>
        </button>}
        {createMut.isPending && <p role="status" className="text-emerald-800 font-semibold">Saving your time…</p>}
        {payError && <p role="alert" className="text-red-700 font-medium bg-red-50 border border-red-200 rounded-xl px-3 py-2">{payError}</p>}
        <p className="text-slate-600">Booking for {user?.name || user?.email}. Your time is held while you pay. The booking is confirmed only after payment succeeds.</p>
      </div>
                        : <div className="space-y-4">
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-4"><p className="font-bold">Your time is saved. Now pay to confirm.</p><p>Booking code: <strong>{created.bookingCode || idOf(created)}</strong></p><p className="text-slate-700">If you leave now, you can pay later from My Bookings — but the time is only held for a short while.</p></div>
        {created.paymentMethod === 'card_demo' && providers?.cardDemo?.available ? <div className="border-2 border-slate-300 rounded-2xl p-4"><p className="font-extrabold text-lg">Card (Demo) — no real money</p><p className="text-slate-700 mb-3">Test card: 4242 4242 4242 4242, any future date, any 3-digit code.</p><DemoCardForm bookingId={idOf(created)} totalText={formatNPR(totalPaisa)} onPaid={onDemoPaid}/></div>
        : <button type="button" disabled={redirecting || (providers && !providers.esewa.available)} onClick={payEsewa} className="btn-primary w-full !text-lg">{redirecting ? 'Opening eSewa…' : `Pay ${formatNPR(totalPaisa)} with eSewa`}</button>}
        {created.paymentMethod !== 'card_demo' && providers?.cardDemo?.available && <div className="border-2 border-slate-300 rounded-2xl p-4"><p className="font-extrabold text-lg">Or use a demo card</p><p className="text-slate-700 mb-3">Test card only — no real money.</p><DemoCardForm bookingId={idOf(created)} totalText={formatNPR(totalPaisa)} onPaid={onDemoPaid}/></div>}
        {created.paymentMethod === 'card_demo' && providers?.esewa?.available && <button type="button" disabled={redirecting} onClick={payEsewa} className="btn-secondary w-full">{redirecting ? 'Opening eSewa…' : 'Pay with eSewa instead'}</button>}
        {redirecting && <p role="status" className="text-emerald-800 font-semibold">Opening eSewa… please do not close this tab.</p>}
        {payError && <p role="alert" className="text-red-700 font-medium bg-red-50 border border-red-200 rounded-xl px-3 py-2">{payError}</p>}
        <Link className="btn-secondary w-full" to="/my-bookings">Pay later from My Bookings</Link>
      </div>}
     </div>}
   </aside>
  </div></div>;
}
function ReportReview({ id }) { const { toast } = useToast(); const m = useMutation({ mutationFn: () => post(`/reviews/${id}/report`, { reason: 'Reported from ground page' }), onSuccess: () => toast('Thanks — we will look at this review.'), onError: (e) => toast(errMsg(e), 'error') }); if (!id)
    return null; return <button className="text-slate-600 underline mt-1" disabled={m.isPending} onClick={() => m.mutate()}>Report this review</button>; }
