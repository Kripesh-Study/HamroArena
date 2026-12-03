import React, { useState } from 'react';
import { Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { get, post, errMsg, downloadBlob } from '../lib/api';
import { formatNPR, fmtDate, fmtTime, idOf, statusLabel } from '../lib/format';
import { Skeleton, ErrorState, Badge, statusTone, BookingSteps, DemoCardForm } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { fetchProviders, startEsewaPayment, paymentStatusLabel } from '../lib/payment';
export default function PayResult() {
    const params = useParams();
    const [search] = useSearchParams();
    const nav = useNavigate();
    const qc = useQueryClient();
    const { toast } = useToast();
    const paymentId = params.paymentId || search.get('paymentId') || search.get('id') || '';
    const [retrying, setRetrying] = useState(false);
    const statusQ = useQuery({ queryKey: ['payment-status', paymentId], queryFn: () => get(`/payments/${paymentId}/status`), enabled: !!paymentId, retry: 1, refetchInterval: (q) => { const s = paymentStatusLabel(q.state.data?.status || q.state.data?.payment?.status); return s === 'Pending' || s === 'Unknown' ? 3000 : false; } });
    const payQ = useQuery({ queryKey: ['payment', paymentId], queryFn: () => get(`/payments/${paymentId}`), enabled: !!paymentId, retry: false });
    const providersQ = useQuery({ queryKey: ['payment-providers'], queryFn: fetchProviders, retry: false });
    const pay = payQ.data?.payment || payQ.data || statusQ.data?.payment || statusQ.data || {};
    const rawStatus = statusQ.data?.status || pay.status;
    const label = paymentStatusLabel(rawStatus);
    const bookingId = idOf(pay.bookingId || pay.booking || statusQ.data?.bookingId);
    const bookingQ = useQuery({ queryKey: ['booking', bookingId], queryFn: () => get(`/bookings/${bookingId}`), enabled: !!bookingId && label === 'Paid', retry: false });
    const booking = bookingQ.data?.booking || bookingQ.data || {};
    const sandbox = providersQ.data?.sandbox || pay.provider === 'card_demo';
    const recheckMut = useMutation({ mutationFn: () => post(`/payments/${paymentId}/recheck`, {}), onSuccess: () => { toast('We checked with eSewa again.'); statusQ.refetch(); payQ.refetch(); }, onError: (e) => toast(errMsg(e), 'error') });
    const retryEsewa = async () => {
        if (!bookingId) { toast('Open My Bookings to pay for this booking.', 'error'); return; }
        setRetrying(true);
        try { await startEsewaPayment(bookingId); }
        catch (e) { setRetrying(false); toast(errMsg(e), 'error'); }
    };
    const onDemoPaid = (d) => {
        toast('Payment done — you are booked!');
        qc.invalidateQueries({ queryKey: ['my-bookings'] });
        const bid = idOf(d?.booking) || bookingId;
        if (bid) nav(`/my-bookings/${bid}/receipt`);
        else { statusQ.refetch(); payQ.refetch(); }
    };
    const dlIcs = async () => { try { await downloadBlob(`/bookings/${bookingId}/ics`, `hamroarena-booking-${bookingId}.ics`); } catch (e) { toast(errMsg(e), 'error'); } };
    if (!paymentId)
        return <div className="max-w-2xl mx-auto px-4 py-10"><h1 className="text-3xl font-extrabold">Payment result</h1><div className="card p-6 mt-5"><p>We could not find a payment to show. Open My Bookings to check your booking.</p><Link className="btn-primary mt-4" to="/my-bookings">Go to my bookings</Link></div></div>;
    return <div className="max-w-2xl mx-auto px-4 py-10">
  <BookingSteps current={label === 'Paid' ? 4 : 3}/>
  <div className="mt-6">
  {sandbox && <p className="font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 mb-4">Test mode: this payment used a test account. No real money moved.</p>}
  {statusQ.isLoading && payQ.isLoading ? <Skeleton className="h-64"/>
            : statusQ.isError && payQ.isError ? <ErrorState msg={errMsg(statusQ.error)} onRetry={() => { statusQ.refetch(); payQ.refetch(); }}/>
                : <div className="card p-7">
   <div className="flex items-center gap-3 flex-wrap"><span aria-hidden="true" className={`h-14 w-14 rounded-full flex items-center justify-center font-black text-2xl text-white ${label === 'Paid' ? 'bg-emerald-600' : label === 'Pending' ? 'bg-amber-500' : 'bg-red-600'}`}>{label === 'Paid' ? '✓' : label === 'Pending' ? '…' : '!'}</span><div><h1 className="text-3xl font-extrabold">{label === 'Paid' ? 'You\u2019re booked!' : label === 'Pending' ? 'Checking your payment…' : label === 'Expired' ? 'This payment link expired' : label === 'Refunded' ? 'Refund in progress' : 'Payment did not go through'}</h1><p className="text-slate-700">{label === 'Paid' ? 'Payment done. Your ground time is confirmed.' : label === 'Pending' ? 'We are checking with eSewa. This page updates by itself — please wait a few seconds.' : label === 'Expired' ? 'No problem — you can pay again below to get a new link.' : 'No money was taken. You can try paying again below.'}</p></div><Badge tone={statusTone(rawStatus)}>{statusLabel(rawStatus || label)}</Badge></div>
   {label === 'Paid' && booking.bookingCode && <div className="rounded-xl bg-emerald-50 border-2 border-emerald-300 p-5 text-center mt-5"><p>Your booking code</p><p className="text-4xl font-black tracking-wide">{booking.bookingCode}</p>{booking.startAt && <p className="mt-1">{fmtDate(booking.startAt)} · {fmtTime(booking.startAt)} – {fmtTime(booking.endAt)}</p>}<p className="text-slate-700 mt-1">Show this code at the ground when you arrive.</p></div>}
   <dl className="mt-6 space-y-2">
    <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Paid with</dt><dd className="font-bold">{statusLabel(pay.provider || 'esewa')}{pay.cardLast4 ? ` ···· ${pay.cardLast4}` : ''}</dd></div>
    <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Amount</dt><dd className="font-bold">{formatNPR(pay.amountPaisa ?? pay.amount ?? statusQ.data?.amountPaisa)}</dd></div>
    {(pay.providerRef || pay.transaction_uuid) && <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Payment reference</dt><dd className="font-mono text-sm break-all text-right">{pay.providerRef || pay.transaction_uuid}</dd></div>}
    {(pay.providerTxnId || pay.ref_id) && <div className="flex justify-between border-b pb-2"><dt className="text-slate-600">Transaction ID</dt><dd className="font-mono text-sm break-all text-right">{pay.providerTxnId || pay.ref_id}</dd></div>}
   </dl>
   {label === 'Pending' && <p className="text-slate-600 mt-4" aria-live="polite">Checking again every few seconds…</p>}
   {label === 'Paid' ? <div className="flex flex-wrap gap-2 mt-6">
     {bookingId && <button className="btn-primary" onClick={dlIcs}>Add to calendar</button>}
     {bookingId && <Link className="btn-secondary" to={`/my-bookings/${bookingId}/receipt`}>See receipt</Link>}
     <Link className="btn-secondary" to="/my-bookings">Go to my bookings</Link>
   </div>
   : <div className="mt-6 space-y-4">
     <p className="font-bold">Try paying again:</p>
     <div className="flex flex-wrap gap-2">
       <button className="btn-primary" disabled={retrying || (providersQ.data && !providersQ.data.esewa.available)} onClick={retryEsewa}>{retrying ? 'Opening eSewa…' : 'Pay with eSewa'}</button>
       <button className="btn-secondary" disabled={recheckMut.isPending} onClick={() => recheckMut.mutate()}>{recheckMut.isPending ? 'Checking…' : 'Check payment again'}</button>
       <Link className="btn-secondary" to="/my-bookings">Go to my bookings</Link>
     </div>
     {providersQ.data?.cardDemo?.available && bookingId && <div className="border-2 border-slate-300 rounded-2xl p-4"><p className="font-extrabold text-lg">Card (Demo) — test card, no real money</p><p className="text-slate-700 mb-3">Use 4242 4242 4242 4242, any future date, any 3-digit code.</p><DemoCardForm bookingId={bookingId} totalText={formatNPR(pay.amountPaisa)} onPaid={onDemoPaid}/></div>}
     <p className="text-slate-600">If money left your eSewa account but this page still says “Checking” after a few minutes, contact support with the payment reference above. Please do not pay twice.</p>
   </div>}
  </div>}
  </div>
 </div>;
}
