import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { formatNPR, nameOf, sportInitial, statusLabel, fmtDate } from '../lib/format';
import { errMsg } from '../lib/api';
import { payWithDemoCard } from '../lib/payment';
export function Skeleton({ className = 'h-40' }) { return <div aria-hidden="true" className={`skeleton ${className}`}/>; }
export function EmptyState({ title, desc, action }) { return <div className="card p-8 text-center"><div className="mx-auto mb-3 h-12 w-12 rounded-full bg-emerald-50 flex items-center justify-center"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l2 2"/></svg></div><h3 className="font-bold text-lg">{title}</h3>{desc && <p className="text-slate-700 mt-1">{desc}</p>}{action && <div className="mt-4">{action}</div>}</div>; }
export function ErrorState({ msg, onRetry }) { return <div role="alert" className="card p-8 text-center border-red-200 bg-red-50"><h3 className="font-bold text-red-800">Something went wrong</h3><p className="text-red-700 mt-1">{msg || 'Please check your connection and try again.'}</p>{onRetry && <button className="btn-primary mt-4" onClick={onRetry}>Try again</button>}</div>; }
export function Badge({ children, tone = 'slate' }) { const tones = { emerald: 'bg-emerald-100 text-emerald-900', red: 'bg-red-100 text-red-900', amber: 'bg-amber-100 text-amber-900', blue: 'bg-blue-100 text-blue-900', slate: 'bg-slate-100 text-slate-800' }; return <span className={`badge ${tones[tone] || tones.slate}`}>{children}</span>; }
export function statusTone(s) { const v = String(s || '').toLowerCase(); if (['available', 'confirmed', 'approved', 'paid', 'completed', 'checked_in', 'registration_open', 'published', 'resolved'].includes(v))
    return 'emerald'; if (['booked', 'rejected', 'cancelled_by_user', 'cancelled_by_admin', 'cancelled_by_customer', 'cancelled_by_staff', 'no_show', 'expired', 'blocked', 'failed'].includes(v))
    return 'red'; if (['held', 'pending_payment', 'pending_review', 'waitlisted', 'submitted', 'open', 'in_progress', 'refund_pending', 'refund_requested'].includes(v))
    return 'amber'; return 'slate'; }
export function ConfirmDialog({ open, title, desc, confirmLabel = 'Confirm', danger, onCancel, onConfirm, pending }) { if (!open)
    return null; return <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}><div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl"><h3 className="font-bold text-lg">{title}</h3>{desc && <p className="text-slate-700 mt-2">{desc}</p>}<div className="flex gap-3 mt-6"><button className="btn-secondary flex-1" onClick={onCancel}>Go back</button><button disabled={pending} className={`${danger ? 'btn-danger' : 'btn-primary'} flex-1`} onClick={onConfirm}>{pending ? 'Working…' : confirmLabel}</button></div></div></div>; }
export function FieldError({ msg }) { return msg ? <p role="alert" className="text-red-700 text-sm mt-1 font-medium">{msg}</p> : null; }
export function FacilityArt({ name, sport }) { return <div aria-hidden="true" className="h-44 rounded-t-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-lime-500 relative overflow-hidden"><svg className="absolute inset-0 w-full h-full opacity-20" viewBox="0 0 400 200" preserveAspectRatio="none"><circle cx="200" cy="100" r="60" fill="none" stroke="white" strokeWidth="3"/><line x1="200" y1="0" x2="200" y2="200" stroke="white" strokeWidth="3"/></svg><span className="absolute bottom-3 left-4 text-white font-black text-5xl opacity-90">{sportInitial(sport || name)}</span><span className="absolute top-3 right-3 bg-white/90 text-emerald-800 text-sm font-bold px-2 py-1 rounded-full">{sport || 'Sport'}</span></div>; }
export function pricePerText(f) { const mins = Number(f?.slotDurationMinutes || 60); return mins === 60 ? 'per hour' : `per ${mins} minutes`; }
export function FacilityCard({ f }) { const id = f._id || f.id; const sports = (f.supportedSports || f.sports || []).map(nameOf); const venue = nameOf(f.venueId || f.venue); const area = f.area || f.venueId?.area || f.venue?.area || f.city || f.venueId?.city || ''; const price = f.basePricePaisa ?? f.pricePaisa ?? f.pricing?.basePricePaisa; return <article className="card overflow-hidden flex flex-col"><FacilityArt name={f.name} sport={sports[0]}/><div className="p-5 flex flex-col gap-2 flex-1"><h3 className="font-bold text-lg leading-tight">{f.name || 'Ground'}</h3><p className="text-slate-700">{venue !== '—' ? venue : ''}{area ? ` · ${area}` : ''}</p>{f.description && <p className="text-slate-700 line-clamp-2">{f.description}</p>}<div className="flex flex-wrap gap-1.5">{sports.slice(0, 4).map((s) => <Badge key={s} tone="emerald">{s}</Badge>)}{f.facilityType && <Badge>{f.facilityType}</Badge>}</div>{(f.amenities || []).length > 0 && <p className="text-sm text-slate-600">{(f.amenities || []).slice(0, 4).join(' · ')}</p>}<div className="mt-auto pt-2 flex items-end justify-between gap-2"><div><p className="text-sm text-slate-600">Price from</p><p className="font-extrabold text-emerald-700 text-lg">{price != null ? `${formatNPR(price)} ${pricePerText(f)}` : 'Price on request'}</p></div><Link className="btn-primary" to={`/facilities/${id}`}>Check times</Link></div></div></article>; }
export function CompetitionCard({ c }) { const id = c.slug || c._id || c.id; const fee = c.entryFeePaisa ?? c.entryFee; return <article className="card p-5 flex flex-col gap-2"><div className="flex justify-between gap-2"><Badge tone={statusTone(c.status)}>{statusLabel(c.status || 'published')}</Badge><span className="font-bold text-emerald-700">{fee ? formatNPR(fee) : 'Free to join'}</span></div><h3 className="font-bold text-lg">{c.title || c.name || 'Competition'}</h3><p className="text-slate-700">{nameOf(c.sportId || c.sport)} · {c.participantType === 'team' ? 'Team event' : 'Play on your own'}</p><p className="text-slate-700">{fmtDate(c.startAt || c.startDate)} — {fmtDate(c.endAt || c.endDate)}</p>{(c.registrationEndAt || c.registrationDeadline) && <p className="text-amber-800 font-semibold">Join by {fmtDate(c.registrationEndAt || c.registrationDeadline)}</p>}{c.capacity && <p className="text-slate-600">Places: {c.capacity}</p>}<Link className="btn-primary mt-auto" to={`/competitions/${id}`}>See details and join</Link></article>; }
export function PageHead({ title, desc }) { return <div className="mb-6"><h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>{desc && <p className="text-slate-700 mt-1">{desc}</p>}</div>; }
export function Stars({ value }) { return <span aria-label={`${value} out of 5 stars`} className="text-amber-500 font-bold">{'★'.repeat(Math.round(value))}{'☆'.repeat(Math.max(0, 5 - Math.round(value)))} <span className="text-slate-800">{value ? value.toFixed(1) : ''}</span></span>; }
// Simple 4-step guide shown during booking so first-time users always know
// where they are: 1 Pick a ground → 2 Choose date & time → 3 Pay → 4 You're booked.
export function BookingSteps({ current = 1 }) {
    const steps = ['Pick a ground', 'Choose date & time', 'Pay', 'You\u2019re booked'];
    return <ol className="grid grid-cols-2 md:grid-cols-4 gap-2" aria-label="Booking steps">{steps.map((label, i) => { const n = i + 1; const state = n < current ? 'done' : n === current ? 'current' : 'todo'; return <li key={label} aria-current={state === 'current' ? 'step' : undefined} className={`rounded-xl border-2 px-3 py-2.5 flex items-center gap-2 ${state === 'current' ? 'border-emerald-600 bg-emerald-50' : state === 'done' ? 'border-emerald-300 bg-white' : 'border-slate-200 bg-white'}`}><span aria-hidden="true" className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center font-black ${state === 'todo' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white'}`}>{state === 'done' ? '✓' : n}</span><span className="font-semibold">{label}</span></li>; })}</ol>;
}
// Demo card form (test mode only). Used at checkout and when paying later
// from My Bookings. The full card number is sent once for the demo check and
// is never stored by the server.
export function DemoCardForm({ bookingId, totalText, onPaid }) {
    const [card, setCard] = useState({ cardNumber: '', expiry: '', cvc: '', cardholderName: '' });
    const [msg, setMsg] = useState('');
    const set = (k) => (e) => setCard({ ...card, [k]: e.target.value });
    const m = useMutation({
        mutationFn: () => payWithDemoCard(bookingId, card),
        onSuccess: (d) => {
            if (d?.outcome === 'declined') { setMsg(d.message || 'That card was declined in demo mode. Try the test card 4242 4242 4242 4242.'); return; }
            setMsg('');
            if (onPaid) onPaid(d);
        },
        onError: (e) => setMsg(errMsg(e)),
    });
    return <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!m.isPending) m.mutate(); }}>
  <div><label className="label" htmlFor={`dc-num-${bookingId}`}>Card number</label><input id={`dc-num-${bookingId}`} className="input" inputMode="numeric" autoComplete="cc-number" placeholder="4242 4242 4242 4242" value={card.cardNumber} onChange={set('cardNumber')}/><p className="help">Test card: 4242 4242 4242 4242 works. 4000 0000 0000 0002 shows a declined card.</p></div>
  <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor={`dc-exp-${bookingId}`}>Expiry (MM/YY)</label><input id={`dc-exp-${bookingId}`} className="input" inputMode="numeric" autoComplete="cc-exp" placeholder="12/30" value={card.expiry} onChange={set('expiry')}/><p className="help">Any future date.</p></div><div><label className="label" htmlFor={`dc-cvc-${bookingId}`}>3-digit code</label><input id={`dc-cvc-${bookingId}`} className="input" inputMode="numeric" autoComplete="cc-csc" placeholder="123" value={card.cvc} onChange={set('cvc')}/><p className="help">Any 3 digits.</p></div></div>
  <div><label className="label" htmlFor={`dc-name-${bookingId}`}>Name on card (optional)</label><input id={`dc-name-${bookingId}`} className="input" autoComplete="cc-name" value={card.cardholderName} onChange={set('cardholderName')}/></div>
  {msg && <p role="alert" className="text-red-700 font-medium bg-red-50 border border-red-200 rounded-xl px-3 py-2">{msg}</p>}
  <button className="btn-primary w-full" disabled={m.isPending} type="submit">{m.isPending ? 'Checking test card…' : `Pay ${totalText || ''} with demo card`}</button>
  <p className="help">Demo mode: no real money moves. We never store your full card number.</p>
 </form>;
}
