import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { get, post, normalizeList, errMsg } from '../lib/api';
import { formatNPR, fmtDate, fmtDateTime, nameOf, idOf, statusLabel } from '../lib/format';
import { CompetitionCard, Skeleton, EmptyState, ErrorState, PageHead, Badge, statusTone, ConfirmDialog } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
export function CompetitionsList() {
    const [params, setParams] = useSearchParams();
    const q = useQuery({ queryKey: ['competitions', params.toString()], queryFn: () => get('/competitions', { sport: params.get('sport') || undefined, status: params.get('status') || undefined, search: params.get('search') || undefined }), retry: 1 });
    const items = normalizeList(q.data).items;
    const upd = (k, v) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p); };
    return <div className="max-w-7xl mx-auto px-4 py-8"><PageHead title="Competitions" desc="Leagues, tournaments and friendly events. Join before the deadline — places are limited."/>
 <form className="card p-4 grid gap-3 md:grid-cols-3 mb-6" onSubmit={e => e.preventDefault()} aria-label="Competition filters"><div><label className="label" htmlFor="c-search">Search</label><input id="c-search" className="input" value={params.get('search') || ''} onChange={e => upd('search', e.target.value)} placeholder="Competition name"/></div><div><label className="label" htmlFor="c-status">Status</label><select id="c-status" className="input" value={params.get('status') || ''} onChange={e => upd('status', e.target.value)}><option value="">All</option><option value="registration_open">Registration open</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="published">Published</option></select></div><div className="flex items-end"><button type="button" className="btn-secondary w-full" onClick={() => setParams({})}>Clear</button></div></form>
 {q.isLoading ? <div className="grid md:grid-cols-3 gap-5">{[1, 2, 3].map(i => <Skeleton key={i} className="h-56"/>)}</div> : q.isError ? <ErrorState msg={errMsg(q.error)} onRetry={() => q.refetch()}/> : items.length === 0 ? <EmptyState title="No competitions found" desc="Try clearing the search, or check back when new events are announced."/> : <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{items.map((c) => <CompetitionCard key={idOf(c)} c={c}/>)}</div>}
 </div>;
}
export function CompetitionDetail() {
    const { id } = useParams();
    const { isAuthed } = useAuth();
    const { toast } = useToast();
    const qc = useQueryClient();
    const [teamId, setTeamId] = useState('');
    const [details, setDetails] = useState('');
    const [agree, setAgree] = useState(false);
    const [withdrawOpen, setWithdrawOpen] = useState(false);
    const cq = useQuery({ queryKey: ['competition', id], queryFn: () => get(`/competitions/${id}`), retry: 1 });
    const c = cq.data?.competition || cq.data || {};
    const cid = idOf(c) || id;
    const fq = useQuery({ queryKey: ['fixtures', cid], queryFn: () => get(`/competitions/${cid}/fixtures`), enabled: !!cid, retry: false });
    const sq = useQuery({ queryKey: ['standings', cid], queryFn: () => get(`/competitions/${cid}/standings`), enabled: !!cid, retry: false });
    const myRegQ = useQuery({ queryKey: ['my-registrations'], queryFn: () => get('/registrations/me'), enabled: isAuthed, retry: false });
    const teamsQ = useQuery({ queryKey: ['my-teams'], queryFn: () => get('/teams/me'), enabled: isAuthed, retry: false });
    const fixtures = normalizeList(fq.data).items;
    const standings = normalizeList(sq.data).items;
    const myRegs = normalizeList(myRegQ.data).items;
    const myTeams = normalizeList(teamsQ.data).items;
    const myReg = myRegs.find((r) => idOf(r.competitionId || r.competition) === cid || String(r.competitionId || '') === String(cid));
    const regMut = useMutation({ mutationFn: () => post(`/competitions/${cid}/register`, { teamId: teamId || undefined, participantDetails: details ? { notes: details } : undefined }), onSuccess: () => { toast('You are in! Your entry was sent.'); qc.invalidateQueries({ queryKey: ['my-registrations'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    const withdrawMut = useMutation({ mutationFn: () => post(`/competitions/${cid}/withdraw`, {}), onSuccess: () => { toast('You have left this competition.'); setWithdrawOpen(false); qc.invalidateQueries({ queryKey: ['my-registrations'] }); }, onError: (e) => toast(errMsg(e), 'error') });
    if (cq.isLoading)
        return <div className="max-w-5xl mx-auto px-4 py-8"><Skeleton className="h-96"/></div>;
    if (cq.isError)
        return <div className="max-w-3xl mx-auto px-4 py-8"><ErrorState msg={errMsg(cq.error)} onRetry={() => cq.refetch()}/></div>;
    const fee = c.entryFeePaisa ?? c.entryFee;
    const prizes = c.prizes || c.awards || [];
    return <div className="max-w-7xl mx-auto px-4 py-8"><Link to="/competitions" className="text-emerald-700 font-bold text-sm">← All competitions</Link>
 <div className="grid lg:grid-cols-[1fr_360px] gap-6 mt-4 items-start"><div className="space-y-6">
  <div className="card p-6"><div className="flex flex-wrap gap-2 justify-between"><Badge tone={statusTone(c.status)}>{statusLabel(c.status || 'published')}</Badge><span className="font-bold text-emerald-700">{fee ? formatNPR(fee) : 'Free entry'}</span></div><h1 className="text-3xl font-extrabold mt-3">{c.title || c.name}</h1><p className="text-slate-600 mt-1">{nameOf(c.sportId || c.sport)} · {c.format || ''} · {c.participantType === 'team' ? 'Team event' : 'Individual / open'}</p>{c.description && <p className="mt-4 text-slate-700">{c.description}</p>}
  <dl className="grid sm:grid-cols-2 gap-4 mt-6 text-sm"><div><dt className="font-bold">Dates</dt><dd>{fmtDate(c.startAt || c.startDate)} — {fmtDate(c.endAt || c.endDate)}</dd></div><div><dt className="font-bold">Join by</dt><dd>{fmtDateTime(c.registrationEndAt || c.registrationDeadline)}</dd></div><div><dt className="font-bold">Places</dt><dd>{c.capacity || c.maxParticipants || '—'}{c.registeredCount != null ? ` (${c.registeredCount} registered)` : ''}</dd></div><div><dt className="font-bold">Venue</dt><dd>{nameOf(c.venueId || c.venue)}</dd></div>{c.eligibility && <div className="sm:col-span-2"><dt className="font-bold">Eligibility</dt><dd className="text-slate-600">{typeof c.eligibility === 'string' ? c.eligibility : JSON.stringify(c.eligibility)}</dd></div>}{c.rules && <div className="sm:col-span-2"><dt className="font-bold">Rules</dt><dd className="text-slate-600 whitespace-pre-wrap">{c.rules}</dd></div>}</dl>
  {prizes.length > 0 && <div className="mt-6"><h2 className="font-extrabold">Prizes & awards</h2><ul className="list-disc pl-5 text-sm mt-2 space-y-1">{prizes.map((p, i) => <li key={i}>{typeof p === 'string' ? p : `${p.category || p.position || 'Award'}: ${p.prizeDescription || p.description || p.title || ''} ${p.recipientName || nameOf(p.recipientTeamId || p.recipientUserId) !== '—' ? '— ' + (p.recipientName || nameOf(p.recipientTeamId || p.recipientUserId)) : ''}`}</li>)}</ul></div>}
  </div>
  <section className="card p-6"><h2 className="text-xl font-extrabold">Matches & results</h2>{fq.isLoading ? <Skeleton className="h-32 mt-4"/> : fixtures.length === 0 ? <p className="text-slate-700 mt-2">Matches will be added by the organizers soon.</p> : <div className="overflow-x-auto mt-4"><table className="w-full text-sm"><thead><tr className="text-left border-b"><th className="py-2 pr-3">When</th><th className="pr-3">Match</th><th className="pr-3">Score</th><th>Status</th></tr></thead><tbody>{fixtures.map((f) => <tr key={idOf(f)} className="border-b last:border-0"><td className="py-2 pr-3">{fmtDateTime(f.scheduledAt || f.startAt)}</td><td className="pr-3">{nameOf(f.participantAId || f.homeTeamId || f.participantA)} vs {nameOf(f.participantBId || f.awayTeamId || f.participantB)}{f.round ? ` · ${f.round}` : ''}</td><td className="pr-3">{typeof f.score === 'object' ? `${f.score?.home ?? f.score?.a ?? ''} – ${f.score?.away ?? f.score?.b ?? ''}` : (f.score || f.result || '—')}</td><td><Badge tone={statusTone(f.status)}>{statusLabel(f.status)}</Badge></td></tr>)}</tbody></table></div>}</section>
  <section className="card p-6"><h2 className="text-xl font-extrabold">League table</h2>{sq.isLoading ? <Skeleton className="h-32 mt-4"/> : standings.length === 0 ? <p className="text-slate-700 mt-2">The table will appear once match results are approved.</p> : <div className="overflow-x-auto mt-4"><table className="w-full text-sm"><thead><tr className="text-left border-b"><th className="py-2 pr-3">#</th><th className="pr-3">Participant</th><th className="pr-3">P</th><th className="pr-3">W</th><th className="pr-3">D</th><th className="pr-3">L</th><th className="pr-3">Diff</th><th>Pts</th></tr></thead><tbody>{standings.map((s, i) => <tr key={idOf(s) || i} className="border-b last:border-0"><td className="py-2 pr-3">{s.rank ?? i + 1}</td><td className="pr-3 font-semibold">{s.participantName || nameOf(s.participantId || s.teamId || s.userId)}</td><td className="pr-3">{s.played ?? 0}</td><td className="pr-3">{s.wins ?? 0}</td><td className="pr-3">{s.draws ?? 0}</td><td className="pr-3">{s.losses ?? 0}</td><td className="pr-3">{(s.scoreFor ?? 0) - (s.scoreAgainst ?? 0)}</td><td className="font-bold">{s.points ?? 0}</td></tr>)}</tbody></table></div>}</section>
 </div>
 <aside className="card p-6 lg:sticky lg:top-24"><h2 className="text-xl font-extrabold">Join this competition</h2>
  {myReg ? <div className="mt-4"><p>Your entry:</p><p className="mt-2"><Badge tone={statusTone(myReg.status)}>{statusLabel(myReg.status)}</Badge></p>{myReg.reviewNotes && <p className="text-sm text-slate-600 mt-2">{myReg.reviewNotes}</p>}<button className="btn-danger w-full mt-4" onClick={() => setWithdrawOpen(true)}>Leave this competition</button></div>
            : !isAuthed ? <div className="mt-4"><p className="text-slate-700">Sign in to join this competition.</p><Link className="btn-primary w-full mt-3" to={`/login?next=${encodeURIComponent('/competitions/' + id)}`}>Sign in to join</Link></div>
                : <form className="mt-4 space-y-3" onSubmit={e => { e.preventDefault(); if (!agree) {
                    toast('Please tick the box to accept the rules.', 'error');
                    return;
                } if (!regMut.isPending)
                    regMut.mutate(); }}>
    <div><label className="label" htmlFor="reg-type">Join as</label><select id="reg-type" className="input" value={teamId} onChange={e => setTeamId(e.target.value)}><option value="">Just me</option>{myTeams.map((t) => <option key={idOf(t)} value={idOf(t)}>Team: {t.name}</option>)}</select>{myTeams.length === 0 && <p className="text-xs text-slate-500 mt-1">Need a team? <Link className="underline" to="/my-teams">Create one in My teams</Link>.</p>}</div>
    <div><label className="label" htmlFor="reg-notes">Anything we should know? (optional)</label><textarea id="reg-notes" className="input" rows={3} value={details} onChange={e => setDetails(e.target.value)} placeholder="Experience, category, contact notes…"/></div>
    <label className="flex gap-2"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)}/> I accept the competition rules and will play fair.</label>
    {regMut.isError && <p role="alert" className="text-red-600 text-sm">{errMsg(regMut.error)}</p>}
    <button className="btn-primary w-full !py-3" disabled={regMut.isPending} type="submit">{regMut.isPending ? 'Joining…' : 'Join competition'}</button>
    <p className="help">If the competition is full, you may be placed on a waiting list. We will show the result here.</p></form>}
 </aside></div>
 <ConfirmDialog open={withdrawOpen} title="Leave this competition?" desc="Your entry will be removed. Entry-fee refunds follow the competition rules." confirmLabel="Yes, leave" danger pending={withdrawMut.isPending} onCancel={() => setWithdrawOpen(false)} onConfirm={() => withdrawMut.mutate()}/>
 </div>;
}
