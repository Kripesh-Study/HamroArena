import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { get, normalizeList } from '../lib/api';
const navCls = ({ isActive }) => `px-3 py-2 rounded-lg font-semibold ${isActive ? 'bg-emerald-600 text-white' : 'text-slate-800 hover:bg-slate-100'}`;
export function PublicLayout() {
    const { user, isAuthed, isAdmin, logout } = useAuth();
    const nav = useNavigate();
    const [open, setOpen] = useState(false);
    const notif = useQuery({ queryKey: ['notif-count'], queryFn: () => get('/notifications/me'), enabled: isAuthed, retry: false });
    const unread = normalizeList(notif.data).items.filter((n) => !n.readAt && !n.isRead).length;
    const doLogout = async () => { await logout(); nav('/'); };
    const links = [['/', 'Home'], ['/facilities', 'Grounds'], ['/competitions', 'Competitions'], ['/faq', 'Help']];
    return <div className="min-h-screen flex flex-col">
  <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
  <header className="no-print sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200"><div className="max-w-7xl mx-auto px-4 min-h-16 py-2 flex items-center gap-3 flex-wrap">
   <Link to="/" className="flex items-center gap-2 font-black text-lg" aria-label="HamroArena home"><span className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black">H</span>Hamro<span className="text-emerald-600 -ml-2">Arena</span></Link>
   <nav className="hidden md:flex gap-1 ml-4" aria-label="Main">{links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={navCls}>{label}</NavLink>)}{isAuthed && <NavLink to="/my-bookings" className={navCls}>My Bookings</NavLink>}</nav>
   <div className="ml-auto flex items-center gap-2">
    {isAuthed ? <><Link to="/notifications" className="relative btn-secondary !px-3" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>Notifications{unread > 0 && <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-bold rounded-full h-5 w-5 flex items-center justify-center">{unread}</span>}</Link><Link to="/dashboard" className="btn-secondary hidden sm:inline-flex">My account</Link>{isAdmin && <Link to="/admin" className="btn-dark hidden sm:inline-flex">Admin</Link>}<span className="hidden lg:block font-semibold">{user?.name || user?.email}{isAdmin ? ' (Admin)' : ''}</span><button className="btn-secondary" onClick={doLogout}>Log out</button></>
            : <><Link to="/login" className="btn-secondary">Sign in</Link><Link to="/register" className="btn-primary">Create account</Link></>}
    <button className="md:hidden btn-secondary !px-3" aria-expanded={open} aria-label="Toggle menu" onClick={() => setOpen(o => !o)}>Menu</button>
   </div></div>
   {open && <nav className="md:hidden border-t px-4 py-3 flex flex-col gap-1" aria-label="Mobile">{links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={navCls} onClick={() => setOpen(false)}>{label}</NavLink>)}{isAuthed && <><NavLink to="/my-bookings" className={navCls} onClick={() => setOpen(false)}>My Bookings</NavLink><NavLink to="/dashboard" className={navCls} onClick={() => setOpen(false)}>My account</NavLink>{isAdmin && <NavLink to="/admin" className={navCls} onClick={() => setOpen(false)}>Admin</NavLink>}</>}</nav>}
  </header>
  <main id="main" className="flex-1"><Outlet /></main>
  <footer className="no-print bg-slate-900 text-slate-200 mt-16"><div className="max-w-7xl mx-auto px-4 py-10 grid gap-8 md:grid-cols-4"><div><p className="text-white font-black text-lg">HamroArena</p><p className="mt-2">Find a sports ground, book a time, and play — anywhere in Nepal. Times are Nepal time (Asia/Kathmandu). Prices are in NPR.</p></div><nav aria-label="Explore"><p className="text-white font-bold mb-2">Explore</p><ul className="space-y-1"><li><Link className="hover:text-white" to="/facilities">Grounds</Link></li><li><Link className="hover:text-white" to="/competitions">Competitions</Link></li><li><Link className="hover:text-white" to="/about">About</Link></li><li><Link className="hover:text-white" to="/faq">Help</Link></li></ul></nav><nav aria-label="Policies"><p className="text-white font-bold mb-2">Good to know</p><ul className="space-y-1"><li><Link className="hover:text-white" to="/policies">Terms & privacy</Link></li><li><Link className="hover:text-white" to="/policies#cancellation">Cancellation & refunds</Link></li><li><Link className="hover:text-white" to="/policies#competitions">Competition rules</Link></li><li><Link className="hover:text-white" to="/contact">Contact us</Link></li></ul></nav><div><p className="text-white font-bold mb-2">Note</p><p>Demo grounds are starter examples — replace them with real grounds before launch.</p></div></div><div className="border-t border-slate-800 py-4 text-center text-sm">© {new Date().getFullYear()} HamroArena</div></footer>
 </div>;
}
export function CustomerLayout() {
    const links = [['/dashboard', 'My account'], ['/my-bookings', 'My bookings'], ['/my-registrations', 'My competitions'], ['/my-teams', 'My teams'], ['/notifications', 'Notifications'], ['/support', 'Help & support'], ['/profile', 'My details']];
    return <div className="max-w-7xl mx-auto px-4 py-6 grid gap-6 lg:grid-cols-[220px_1fr]"><aside className="no-print"><nav className="card p-3 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Account">{links.map(([to, label]) => <NavLink key={to} to={to} className={navCls}>{label}</NavLink>)}</nav></aside><section><Outlet /></section></div>;
}
export function AdminLayout() {
    const { user } = useAuth();
    const links = [['/admin', 'Overview'], ['/admin/bookings', 'Bookings'], ['/admin/venues', 'Venues'], ['/admin/facilities', 'Grounds'], ['/admin/competitions', 'Competitions'], ['/admin/users', 'Users'], ['/admin/payments', 'Payments'], ['/admin/reviews', 'Reviews'], ['/admin/announcements', 'Announcements'], ['/admin/support', 'Support'], ['/admin/reports', 'Reports'], ['/admin/audit-logs', 'Audit logs']];
    return <div className="max-w-7xl mx-auto px-4 py-6 grid gap-6 lg:grid-cols-[230px_1fr]"><aside className="no-print"><p className="font-black mb-1 px-1 text-lg">Admin area</p><p className="text-slate-600 px-1 mb-3">Signed in as admin{user?.email ? `: ${user.email}` : ''}</p><nav className="card p-3 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Admin">{links.map(([to, label]) => <NavLink key={to} to={to} end={to === '/admin'} className={navCls}>{label}</NavLink>)}</nav></aside><section className="min-w-0"><Outlet /></section></div>;
}
