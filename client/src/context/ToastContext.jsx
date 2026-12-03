import React, { createContext, useCallback, useContext, useState } from 'react';
const Ctx = createContext({ toast: () => { } });
export const useToast = () => useContext(Ctx);
export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);
    const toast = useCallback((msg, kind = 'success') => { const id = Date.now() + Math.random(); setToasts(t => [...t, { id, msg, kind }]); setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500); }, []);
    return <Ctx.Provider value={{ toast }}>{children}<div aria-live="polite" className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]">{toasts.map(t => <div key={t.id} role="status" className={`rounded-xl px-4 py-3 shadow-lg text-sm font-medium text-white ${t.kind === 'error' ? 'bg-red-600' : t.kind === 'info' ? 'bg-slate-800' : 'bg-emerald-600'}`}>{t.msg}</div>)}</div></Ctx.Provider>;
}
