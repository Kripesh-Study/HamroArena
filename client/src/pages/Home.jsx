import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get, normalizeList } from '../lib/api';
import { todayKT, nameOf, idOf } from '../lib/format';
import { FacilityCard, CompetitionCard, Skeleton, EmptyState, ErrorState, BookingSteps } from '../components/ui';
const faqs = [
    ['How do I book a ground?', 'Pick a ground, choose a date and a free time, then pay. You get a booking code right away. It takes about a minute.'],
    ['How do I pay?', 'Pay with eSewa — we send you to eSewa to pay safely, then bring you back. In demo mode you can also use a test card (no real money). Your booking is confirmed only after we check the payment.'],
    ['Can I cancel?', 'Yes, from My Bookings. Cancel more than 24 hours before your time and you can get a full refund. Between 6 and 24 hours you get half back. Less than 6 hours before, there is no refund.'],
    ['How do competitions work?', 'Find a competition you like and tap “See details and join”. You can join on your own or with your team before the joining deadline.'],
];
export default function Home() {
    const nav = useNavigate();
    const [sport, setSport] = useState('');
    const [area, setArea] = useState('');
    const [date, setDate] = useState(todayKT());
    const [openFaq, setOpenFaq] = useState(0);
    const sportsQ = useQuery({ queryKey: ['sports'], queryFn: () => get('/sports'), retry: 1 });
    const facQ = useQuery({ queryKey: ['fac-home'], queryFn: () => get('/facilities', { limit: 6, sort: 'recommended' }), retry: 1 });
    const compQ = useQuery({ queryKey: ['comp-home'], queryFn: () => get('/competitions', { limit: 3 }), retry: 1 });
    const annQ = useQuery({ queryKey: ['announcements'], queryFn: () => get('/announcements'), retry: false });
    const sports = normalizeList(sportsQ.data).items;
    const facs = normalizeList(facQ.data).items;
    const comps = normalizeList(compQ.data).items;
    const anns = normalizeList(annQ.data).items;
    const search = (e) => { e.preventDefault(); const p = new URLSearchParams(); if (sport)
        p.set('sport', sport); if (area)
        p.set('search', area); if (date)
        p.set('date', date); nav(`/facilities?${p.toString()}`); };
    return <div>
  <section className="bg-gradient-to-br from-slate-950 via-emerald-950 to-emerald-700 text-white"><div className="max-w-7xl mx-auto px-4 py-16 md:py-24">
   <p className="text-emerald-300 font-bold tracking-wide">SPORTS GROUNDS IN NEPAL</p>
   <h1 className="text-4xl md:text-6xl font-black leading-tight mt-3 max-w-3xl">Find a ground. Pick a time. Play.</h1>
   <p className="text-emerald-100 mt-4 max-w-2xl text-xl">HamroArena helps you find futsal courts, football grounds and other sports grounds near you, see which times are free, and book in about a minute.</p>
   <div className="mt-8 max-w-3xl bg-white/10 rounded-2xl p-3"><BookingSteps current={1}/></div>
   <div className="flex flex-wrap gap-3 mt-7"><Link to="/facilities" className="btn-primary !px-6 !text-lg">Find a ground</Link><Link to="/competitions" className="btn !px-6 !text-lg bg-white text-slate-900 hover:bg-emerald-50">See competitions</Link></div>
   <form onSubmit={search} className="mt-10 bg-white text-slate-900 rounded-2xl p-5 grid gap-4 md:grid-cols-[1fr_1fr_1fr_auto] shadow-xl" aria-label="Search grounds">
    <div><label className="label" htmlFor="h-sport">What do you want to play?</label><select id="h-sport" className="input" value={sport} onChange={e => setSport(e.target.value)}><option value="">Any sport</option>{sports.map((s) => <option key={idOf(s) || nameOf(s)} value={idOf(s) || s.slug || nameOf(s)}>{nameOf(s)}</option>)}</select></div>
    <div><label className="label" htmlFor="h-area">Where? (area or city)</label><input id="h-area" className="input" placeholder="e.g. Lalitpur, Thamel" value={area} onChange={e => setArea(e.target.value)}/></div>
    <div><label className="label" htmlFor="h-date">Which day?</label><input id="h-date" type="date" className="input" value={date} min={todayKT()} onChange={e => setDate(e.target.value)}/></div>
    <div className="flex items-end"><button className="btn-primary w-full md:w-auto" type="submit">Search grounds</button></div>
   </form></div></section>
  {anns.length > 0 && <section className="bg-amber-50 border-b border-amber-200"><div className="max-w-7xl mx-auto px-4 py-3"><strong>News:</strong> {anns.slice(0, 3).map((a) => <span key={idOf(a)} className="mr-3">{a.title}{a.body ? ` — ${String(a.body).slice(0, 90)}` : ''}</span>)}</div></section>}
  <section className="max-w-7xl mx-auto px-4 py-12"><h2 className="text-2xl font-extrabold mb-5">What do you want to play?</h2>
   {sportsQ.isLoading ? <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-24"/>)}</div> : sports.length === 0 ? <EmptyState title="Sports coming soon" desc="Sports will appear here once the HamroArena team adds them."/> :
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{sports.map((s) => <Link key={idOf(s) || nameOf(s)} to={`/facilities?sport=${encodeURIComponent(idOf(s) || s.slug || nameOf(s))}`} className="card p-5 hover:border-emerald-500 hover:shadow-md transition"><span className="h-11 w-11 rounded-full bg-emerald-600 text-white font-black flex items-center justify-center text-lg">{String(nameOf(s)).charAt(0)}</span><p className="font-bold mt-3">{nameOf(s)}</p>{s.description && <p className="text-slate-600 mt-1 line-clamp-2">{s.description}</p>}</Link>)}</div>}
  </section>
  <section className="max-w-7xl mx-auto px-4 py-6"><div className="flex justify-between items-end mb-5"><h2 className="text-2xl font-extrabold">Popular grounds</h2><Link className="text-emerald-700 font-bold" to="/facilities">See all grounds →</Link></div>
   {facQ.isLoading ? <div className="grid md:grid-cols-3 gap-5">{[1, 2, 3].map(i => <Skeleton key={i} className="h-80"/>)}</div> : facQ.isError ? <ErrorState msg="Grounds could not be loaded. Please try again in a moment." onRetry={() => facQ.refetch()}/> : facs.length === 0 ? <EmptyState title="No grounds yet" desc="Grounds added by admins will appear here."/> :
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{facs.slice(0, 6).map((f) => <FacilityCard key={idOf(f)} f={f}/>)}</div>}
  </section>
  <section className="bg-white border-y border-slate-200 mt-10"><div className="max-w-7xl mx-auto px-4 py-12"><h2 className="text-2xl font-extrabold mb-6">Booking is easy — 3 steps</h2><ol className="grid md:grid-cols-3 gap-5">{[['1. Pick a ground', 'Search by sport and area. Prices are shown clearly, like “NPR 1,800 per hour”.'], ['2. Choose a date & time', 'Green “Free” times can be booked. “Taken” times are already booked by someone else.'], ['3. Pay and play', 'Pay with eSewa and get your booking code. Show the code at the ground and play.']].map(([t, d]) => <li key={t} className="card p-6"><h3 className="font-bold text-emerald-700 text-lg">{t}</h3><p className="text-slate-700 mt-2">{d}</p></li>)}</ol></div></section>
  <section className="max-w-7xl mx-auto px-4 py-12"><div className="flex justify-between items-end mb-5"><h2 className="text-2xl font-extrabold">Competitions you can join</h2><Link className="text-emerald-700 font-bold" to="/competitions">All competitions →</Link></div>
   {compQ.isLoading ? <div className="grid md:grid-cols-3 gap-5">{[1, 2, 3].map(i => <Skeleton key={i} className="h-56"/>)}</div> : compQ.isError ? <ErrorState onRetry={() => compQ.refetch()}/> : comps.length === 0 ? <EmptyState title="No competitions yet" desc="Check back soon for community tournaments and leagues."/> :
            <div className="grid md:grid-cols-3 gap-5">{comps.slice(0, 3).map((c) => <CompetitionCard key={idOf(c)} c={c}/>)}</div>}
  </section>
  <section className="max-w-3xl mx-auto px-4 py-10"><h2 className="text-2xl font-extrabold mb-5">Common questions</h2><div className="space-y-3">{faqs.map(([q, a], i) => <div key={q} className="card"><button className="w-full text-left p-4 font-bold flex justify-between gap-3" aria-expanded={openFaq === i} onClick={() => setOpenFaq(openFaq === i ? -1 : i)}>{q}<span aria-hidden="true">{openFaq === i ? '−' : '+'}</span></button>{openFaq === i && <p className="px-4 pb-4 text-slate-700">{a}</p>}</div>)}</div><p className="mt-5">More help: <Link className="text-emerald-700 font-bold" to="/faq">open the Help page</Link>.</p></section>
 </div>;
}
