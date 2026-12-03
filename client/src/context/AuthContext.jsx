import React, { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post, get } from '../lib/api';
const Ctx = createContext({});
export const useAuth = () => useContext(Ctx);
// HamroArena has two kinds of accounts: "user" and "admin".
// Older databases may hold legacy role names — anything that is not
// "admin" is treated as a normal user.
export function normalizeRole(role) { return String(role || '').toLowerCase() === 'admin' ? 'admin' : 'user'; }
export function userRole(u) { if (!u)
    return 'user'; return normalizeRole(u.role || (Array.isArray(u.roles) ? u.roles[0] : '')); }
export function isAdminUser(u) { return userRole(u) === 'admin'; }
export function hasRole(u, roles) { return roles.map(normalizeRole).includes(userRole(u)); }
export function AuthProvider({ children }) {
    const qc = useQueryClient();
    const q = useQuery({ queryKey: ['me'], queryFn: async () => { try {
            const d = await get('/auth/me');
            const u = d?.user || d;
            return u ? { ...u, role: normalizeRole(u.role) } : u;
        }
        catch (e) {
            if (e?.response?.status === 401)
                return null;
            throw e;
        } }, retry: false, staleTime: 60000 });
    const saveToken = (d) => { const t = d?.token || d?.accessToken || d?.user?.token; if (t)
        localStorage.setItem('hamroarena_token', t); };
    const login = async (email, password) => { const d = await post('/auth/login', { email, password }); saveToken(d); await qc.invalidateQueries({ queryKey: ['me'] }); const u = d?.user || d; return u ? { ...u, role: normalizeRole(u.role) } : u; };
    const register = async (b) => { const d = await post('/auth/register', b); saveToken(d); await qc.invalidateQueries({ queryKey: ['me'] }); return d?.user || d; };
    const logout = async () => { try {
        await post('/auth/logout');
    }
    catch { } localStorage.removeItem('hamroarena_token'); qc.setQueryData(['me'], null); qc.clear(); };
    const user = q.data || null;
    return <Ctx.Provider value={{ user, isAdmin: isAdminUser(user), isLoading: q.isLoading, isAuthed: !!user, login, register, logout, refetch: () => q.refetch() }}>{children}</Ctx.Provider>;
}
export { api };
