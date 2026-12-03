import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fetchProviders } from '../lib/payment';
import { post, errMsg } from '../lib/api';
import { useAuth, hasRole } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { FieldError } from '../components/ui';
function Shell({ title, desc, children }) { return <div className="max-w-md mx-auto px-4 py-12"><div className="card p-7"><h1 className="text-2xl font-extrabold">{title}</h1>{desc && <p className="text-slate-700 mt-1">{desc}</p>}<div className="mt-6">{children}</div></div></div>; }
function DemoLogins() {
    const q = useQuery({ queryKey: ['payment-providers'], queryFn: fetchProviders, retry: false });
    if (!q.data?.demoMode) return null;
    return <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 mt-5"><p className="font-bold text-amber-900">Demo mode — try these test accounts</p><ul className="text-slate-800 mt-2 space-y-1"><li>Normal user: <strong>user@hamroarena.local</strong> / User@12345</li><li>Admin: <strong>admin@hamroarena.local</strong> / Admin@12345</li></ul><p className="text-slate-700 mt-2">These accounts are only for trying out HamroArena. Change or remove them before real launch.</p></div>;
}
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export function Login() {
    const { login } = useAuth();
    const nav = useNavigate();
    const [params] = useSearchParams();
    const { toast } = useToast();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [errs, setErrs] = useState({});
    const m = useMutation({ mutationFn: () => login(email, password), onSuccess: (u) => { toast('Welcome back!'); const next = params.get('next'); nav(next || (hasRole(u, ['admin']) ? '/admin' : '/dashboard')); }, onError: (e) => setErrs({ form: 'That email or password did not work. Please check and try again.' }) });
    const submit = (e) => { e.preventDefault(); const er = {}; if (!emailOk(email))
        er.email = 'Enter a valid email.'; if (!password)
        er.password = 'Password is required.'; setErrs(er); if (!Object.keys(er).length && !m.isPending)
        m.mutate(); };
    return <Shell title="Sign in" desc="Sign in to book grounds and see your bookings."><form onSubmit={submit} noValidate className="space-y-4"><div><label className="label" htmlFor="l-email">Email</label><input id="l-email" type="email" autoComplete="email" className="input" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)}/><p className="help">The email you used when you created your account.</p><FieldError msg={errs.email}/></div><div><label className="label" htmlFor="l-pass">Password</label><input id="l-pass" type="password" autoComplete="current-password" className="input" value={password} onChange={e => setPassword(e.target.value)}/><p className="help">Forgot it? Use “Forgot password?” below.</p><FieldError msg={errs.password}/></div>{errs.form && <p role="alert" className="text-red-600 text-sm">{errs.form}</p>}<button className="btn-primary w-full !py-3" disabled={m.isPending}>{m.isPending ? 'Signing in…' : 'Sign in'}</button><p className="text-sm text-center"><Link className="text-emerald-700 font-semibold" to="/forgot-password">Forgot password?</Link></p><p className="text-center text-slate-700">New here? <Link className="text-emerald-700 font-semibold" to={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next'))}` : ''}`}>Create an account</Link></p><DemoLogins/></form></Shell>;
}
export function Register() {
    const { register } = useAuth();
    const nav = useNavigate();
    const [params] = useSearchParams();
    const { toast } = useToast();
    const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
    const [errs, setErrs] = useState({});
    const m = useMutation({ mutationFn: () => register({ name: f.name, email: f.email, phone: f.phone || undefined, password: f.password }), onSuccess: () => { toast('Account created. Welcome to HamroArena!'); nav(params.get('next') || '/dashboard'); }, onError: (e) => setErrs({ form: errMsg(e) }) });
    const submit = (e) => { e.preventDefault(); const er = {}; if (!f.name.trim())
        er.name = 'Name is required.'; if (!emailOk(f.email))
        er.email = 'Enter a valid email.'; if (f.password.length < 8)
        er.password = 'Password must be at least 8 characters.'; if (f.password !== f.confirm)
        er.confirm = 'Passwords do not match.'; setErrs(er); if (!Object.keys(er).length && !m.isPending)
        m.mutate(); };
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    return <Shell title="Create account" desc="It takes a minute. Then you can book grounds and join competitions."><form onSubmit={submit} noValidate className="space-y-4"><div><label className="label" htmlFor="r-name">Your name</label><input id="r-name" className="input" autoComplete="name" placeholder="e.g. Sita Sharma" value={f.name} onChange={set('name')}/><p className="help">Shown on your bookings and receipts.</p><FieldError msg={errs.name}/></div><div><label className="label" htmlFor="r-email">Email</label><input id="r-email" type="email" className="input" autoComplete="email" placeholder="you@example.com" value={f.email} onChange={set('email')}/><p className="help">You will use this email to sign in.</p><FieldError msg={errs.email}/></div><div><label className="label" htmlFor="r-phone">Phone number (you can skip this)</label><input id="r-phone" className="input" autoComplete="tel" placeholder="98XXXXXXXX" value={f.phone} onChange={set('phone')}/><p className="help">Helps the ground reach you if something changes.</p></div><div><label className="label" htmlFor="r-pass">Choose a password</label><input id="r-pass" type="password" className="input" autoComplete="new-password" value={f.password} onChange={set('password')}/><p className="help">At least 8 characters. Use something you will remember.</p><FieldError msg={errs.password}/></div><div><label className="label" htmlFor="r-conf">Type the password again</label><input id="r-conf" type="password" className="input" autoComplete="new-password" value={f.confirm} onChange={set('confirm')}/><FieldError msg={errs.confirm}/></div>{errs.form && <p role="alert" className="text-red-600 text-sm">{errs.form}</p>}<button className="btn-primary w-full !py-3" disabled={m.isPending}>{m.isPending ? 'Creating your account…' : 'Create account'}</button><p className="text-center text-slate-700">Already have an account? <Link className="text-emerald-700 font-semibold" to="/login">Sign in</Link></p></form></Shell>;
}
export function ForgotPassword() {
    const [email, setEmail] = useState('');
    const [sent, setSent] = useState(false);
    const [err, setErr] = useState('');
    const m = useMutation({ mutationFn: () => post('/auth/forgot-password', { email }), onSuccess: () => setSent(true), onError: (e) => setErr(errMsg(e)) });
    return <Shell title="Forgot password" desc="Tell us your email and we will send you a link to choose a new password.">{sent ? <div><p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-4">If an account exists for {email}, a reset link has been sent. Check your inbox (and spam folder).</p><Link className="btn-primary w-full mt-4" to="/login">Back to sign in</Link></div> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!emailOk(email)) {
        setErr('Enter a valid email.');
        return;
    } m.mutate(); }}><div><label className="label" htmlFor="fp-email">Email</label><input id="fp-email" type="email" className="input" value={email} onChange={e => setEmail(e.target.value)}/></div>{err && <p role="alert" className="text-red-600 text-sm">{err}</p>}<button className="btn-primary w-full !py-3" disabled={m.isPending}>{m.isPending ? 'Sending…' : 'Send reset link'}</button></form>}</Shell>;
}
export function ResetPassword() {
    const [params] = useSearchParams();
    const nav = useNavigate();
    const { toast } = useToast();
    const token = params.get('token') || '';
    const [pw, setPw] = useState('');
    const [confirm, setConfirm] = useState('');
    const [err, setErr] = useState('');
    const m = useMutation({ mutationFn: () => post('/auth/reset-password', { token, newPassword: pw }), onSuccess: () => { toast('Password updated. Please sign in.'); nav('/login'); }, onError: (e) => setErr(errMsg(e)) });
    return <Shell title="Reset password" desc={token ? 'Choose a new password for your account.' : 'This reset link is missing its token. Request a new link below.'}>{!token ? <Link className="btn-primary w-full" to="/forgot-password">Request a new reset link</Link> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (pw.length < 8) {
        setErr('Password must be at least 8 characters.');
        return;
    } if (pw !== confirm) {
        setErr('Passwords do not match.');
        return;
    } m.mutate(); }}><div><label className="label" htmlFor="rp-pass">New password</label><input id="rp-pass" type="password" className="input" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)}/></div><div><label className="label" htmlFor="rp-conf">Confirm new password</label><input id="rp-conf" type="password" className="input" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)}/></div>{err && <p role="alert" className="text-red-600 text-sm">{err}</p>}<button className="btn-primary w-full !py-3" disabled={m.isPending}>{m.isPending ? 'Updating…' : 'Set new password'}</button></form>}</Shell>;
}
