import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get, normalizeList, errMsg } from '../lib/api';
import { nameOf, idOf, rsToPaisa, todayKT } from '../lib/format';
import { FacilityCard, Skeleton, EmptyState, ErrorState, PageHead } from '../components/ui';
export default function Facilities() {
    const [params, setParams] = useSearchParams();
    const getP = (k, d = '') => params.get(k) || d;
    const page = Number(getP('page', '1')) || 1;
    const sportsQ = useQuery({ queryKey: ['sports'], queryFn: () => get('/sports'), retry: 1 });
    const sports = normalizeList(sportsQ.data).items;
    const queryParams = { page, limit: 12 };
    ['search', 'sport', 'city', 'type', 'sort', 'date', 'amenities'].forEach(k => { const v = getP(k); if (v)
        queryParams[k] = v; });
    if (getP('maxPrice'))
        queryParams.maxPricePaisa = rsToPaisa(getP('maxPrice'));
    if (getP('minPrice'))
        queryParams.minPricePaisa = rsToPaisa(getP('minPrice'));
    const q = useQuery({ queryKey: ['facilities', queryParams], queryFn: () => get('/facilities', queryParams), retry: 1 });
    const { items, total, pages } = normalizeList(q.data);
    const update = (k, v) => { const p = new URLSearchParams(params); if (v)
        p.set(k, v);
    else
        p.delete(k); if (k !== 'page')
        p.set('page', '1'); setParams(p); };
    return <div className="max-w-7xl mx-auto px-4 py-8"><PageHead title="Grounds" desc="Find a sports ground near you. Tap “Check times” on any ground to see which times are free."/>
  <form className="card p-4 grid gap-3 md:grid-cols-3 lg:grid-cols-6 mb-6" aria-label="Facility filters" onSubmit={e => e.preventDefault()}>
   <div className="lg:col-span-2"><label className="label" htmlFor="f-search">Search by name or area</label><input id="f-search" className="input" placeholder="e.g. Futsal, Baneshwor" value={getP('search')} onChange={e => update('search', e.target.value)}/></div>
   <div><label className="label" htmlFor="f-sport">What do you want to play?</label><select id="f-sport" className="input" value={getP('sport')} onChange={e => update('sport', e.target.value)}><option value="">Any sport</option>{sports.map((s) => <option key={idOf(s) || nameOf(s)} value={idOf(s) || s.slug || nameOf(s)}>{nameOf(s)}</option>)}</select></div>
   <div><label className="label" htmlFor="f-city">City</label><input id="f-city" className="input" placeholder="Kathmandu" value={getP('city')} onChange={e => update('city', e.target.value)}/></div>
   <div><label className="label" htmlFor="f-type">Indoor or outdoor?</label><select id="f-type" className="input" value={getP('type')} onChange={e => update('type', e.target.value)}><option value="">Either is fine</option><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option></select></div>
   <div><label className="label" htmlFor="f-date">Which day?</label><input id="f-date" type="date" className="input" min={todayKT()} value={getP('date')} onChange={e => update('date', e.target.value)}/></div>
   <div><label className="label" htmlFor="f-max">Highest price (NPR)</label><input id="f-max" type="number" min="0" className="input" placeholder="2000" value={getP('maxPrice')} onChange={e => update('maxPrice', e.target.value)}/></div>
   <div><label className="label" htmlFor="f-sort">Sort</label><select id="f-sort" className="input" value={getP('sort', 'recommended')} onChange={e => update('sort', e.target.value)}><option value="recommended">Recommended for you</option><option value="price_asc">Cheapest first</option><option value="price_desc">Most expensive first</option><option value="rating">Highest rated first</option><option value="name">Name (A–Z)</option></select></div>
   <div className="flex items-end"><button type="button" className="btn-secondary w-full" onClick={() => setParams({})}>Clear filters</button></div>
  </form>
  {q.isLoading ? <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-80"/>)}</div>
            : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/>
                : items.length === 0 ? <EmptyState title="No grounds match your search" desc="Try a different sport, area or price — or clear the search to see everything." action={<button className="btn-primary" onClick={() => setParams({})}>Clear filters</button>}/>
                    : <><p className="text-slate-700 mb-4" aria-live="polite">{total} ground{total === 1 ? '' : 's'} found</p><div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{items.map((f) => <FacilityCard key={idOf(f)} f={f}/>)}</div>
  {pages > 1 && <nav className="flex gap-2 justify-center mt-8" aria-label="Pagination"><button className="btn-secondary" disabled={page <= 1} onClick={() => update('page', String(page - 1))}>Previous</button><span className="px-3 py-2 text-sm font-semibold">Page {page} of {pages}</span><button className="btn-secondary" disabled={page >= pages} onClick={() => update('page', String(page + 1))}>Next</button></nav>}</>}
 </div>;
}
