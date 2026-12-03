import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { useAuth, hasRole } from '../context/AuthContext';
import { Skeleton } from './ui';
export function ProtectedRoute({ children }) { const { isAuthed, isLoading } = useAuth(); const loc = useLocation(); if (isLoading)
    return <div className="max-w-3xl mx-auto p-6"><Skeleton className="h-64"/></div>; if (!isAuthed)
    return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace/>; return <>{children}</>; }
export function RoleGuard({ roles, children }) { const { user, isLoading } = useAuth(); if (isLoading)
    return <div className="p-6"><Skeleton className="h-64"/></div>; if (!hasRole(user, roles))
    return <div className="max-w-2xl mx-auto p-6"><div className="card p-8 text-center"><h1 className="font-bold text-2xl">This page is for admins only</h1><p className="text-slate-700 mt-2">Your account is a normal user account, so this page is not available. If you think this is a mistake, please contact support.</p><div className="flex flex-wrap gap-3 justify-center mt-6"><Link className="btn-primary" to="/my-bookings">Go to my bookings</Link><Link className="btn-secondary" to="/contact">Contact support</Link></div></div></div>; return <>{children}</>; }
