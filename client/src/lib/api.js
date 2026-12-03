import axios from 'axios';
// Default is a relative path: in local dev and Codespaces the Vite
// proxy forwards /api to the backend on port 5000. Production builds
// set VITE_API_URL to the real API address.
const baseURL = import.meta.env?.VITE_API_URL || '/api/v1';
export const api = axios.create({ baseURL, withCredentials: true });
api.interceptors.request.use((cfg) => { const t = localStorage.getItem('hamroarena_token'); if (t)
    cfg.headers.Authorization = `Bearer ${t}`; return cfg; });
export function errMsg(e) { return e?.response?.data?.error?.message || e?.response?.data?.message || e?.message || 'Something went wrong. Please try again.'; }
export async function get(url, params) { const r = await api.get(url, { params }); return (r.data?.data ?? r.data); }
export async function post(url, body) { const r = await api.post(url, body); return (r.data?.data ?? r.data); }
export async function patch(url, body) { const r = await api.patch(url, body); return (r.data?.data ?? r.data); }
export async function del(url) { const r = await api.delete(url); return (r.data?.data ?? r.data); }
export function normalizeList(data) {
    if (!data)
        return { items: [], total: 0, page: 1, pages: 1 };
    if (Array.isArray(data))
        return { items: data, total: data.length, page: 1, pages: 1 };
    const keys = ['items', 'results', 'facilities', 'venues', 'competitions', 'bookings', 'users', 'payments', 'reviews', 'tickets', 'announcements', 'notifications', 'teams', 'registrations', 'fixtures', 'standings', 'sports', 'slots', 'data', 'rows', 'logs', 'auditLogs', 'awards'];
    for (const k of keys) {
        if (Array.isArray(data[k]))
            return { items: data[k], total: Number(data.total ?? data[k].length), page: Number(data.page ?? 1), pages: Number(data.pages ?? data.totalPages ?? 1) };
    }
    if (Array.isArray(data.data))
        return { items: data.data, total: data.data.length, page: 1, pages: 1 };
    return { items: [], total: 0, page: 1, pages: 1 };
}
export async function downloadBlob(url, filename, params) { const r = await api.get(url, { params, responseType: 'blob' }); const blob = new Blob([r.data]); const href = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = href; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(href); }
