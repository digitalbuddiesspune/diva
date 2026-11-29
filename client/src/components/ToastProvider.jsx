import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

const ToastContext = createContext(null);

let idSeq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const remove = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const push = useCallback((message, opts = {}) => {
    const id = ++idSeq;
    const type = opts.type || "info"; // info | success | error | warn
    const duration = Number.isFinite(opts.duration) ? opts.duration : 3500;
    const toast = { id, type, message, duration };
    setToasts((prev) => [...prev, toast]);
    const timer = setTimeout(() => remove(id), duration);
    timersRef.current.set(id, timer);
    return id;
  }, [remove]);

  const api = useMemo(() => {
    return {
      show: (message, opts) => push(message, opts),
      info: (message, opts) => push(message, { ...opts, type: "info" }),
      success: (message, opts) => push(message, { ...opts, type: "success" }),
      error: (message, opts) => push(message, { ...opts, type: "error" }),
      warn: (message, opts) => push(message, { ...opts, type: "warn" }),
      remove,
    };
  }, [push, remove]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed right-4 top-4 z-[1000] flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={[
              "min-w-[240px] max-w-[360px] rounded-md px-4 py-3 shadow-lg ring-1 text-sm",
              t.type === "error" && "bg-rose-600 text-white ring-rose-400/40",
              t.type === "success" && "bg-emerald-600 text-white ring-emerald-400/40",
              t.type === "warn" && "bg-amber-500 text-white ring-amber-300/40",
              t.type === "info" && "bg-slate-800 text-slate-100 ring-white/10",
            ].filter(Boolean).join(" ")}
            role="status"
          >
            <div className="flex items-start gap-3">
              <div className="grow break-words">{t.message}</div>
              <button
                className="shrink-0 rounded p-1 hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white/30"
                aria-label="Close notification"
                onClick={() => remove(t.id)}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}

