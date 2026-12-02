import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useOverlayBack } from '../lib/overlayHistory';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (value: boolean) => void;
  } | null>(null);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const handleConfirmChoice = useCallback(
    (accepted: boolean) => {
      if (confirmState) {
        confirmState.resolve(accepted);
        setConfirmState(null);
      }
    },
    [confirmState]
  );

  useOverlayBack('confirm-dialog', Boolean(confirmState), () => handleConfirmChoice(false));

  return (
    <ToastContext.Provider value={{ notify, confirm }}>
      {children}

      {/* Toast Stack */}
      <div
        className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:bottom-5 sm:right-5 z-[80] flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none pb-safe sm:pb-0"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border bg-white shadow-lg transition-all duration-200 ${
              toast.tone === 'error'
                ? 'border-rose-200 text-rose-900'
                : toast.tone === 'success'
                ? 'border-[#C4A477]/50 text-[#51483F]'
                : 'border-[#E8DED0] text-[#51483F]'
            }`}
          >
            {toast.tone === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-[#A98B68] shrink-0 mt-0.5" />
            )}
            {toast.tone === 'error' && (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            {toast.tone === 'info' && (
              <Info className="w-4 h-4 text-[#C4A477] shrink-0 mt-0.5" />
            )}
            <p className="text-sm leading-snug flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              aria-label="Dismiss notification"
              className="text-[#7B7065] hover:text-[#51483F] p-0.5 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Confirmation Dialog */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#51483F]/40 backdrop-blur-xs p-4"
          onClick={() => handleConfirmChoice(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <div
            className="bg-white border border-[#E8DED0] rounded-2xl max-w-md w-full p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="confirm-dialog-title"
              className="font-serif-display text-2xl font-medium text-[#51483F]"
            >
              {confirmState.options.title}
            </h3>
            <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">
              {confirmState.options.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => handleConfirmChoice(false)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-medium text-[#51483F] bg-[#FAF8F3] border border-[#E8DED0] hover:bg-[#E8DED0]/50 transition-colors whitespace-nowrap"
              >
                {confirmState.options.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmChoice(true)}
                className={`px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-medium text-white transition-colors whitespace-nowrap ${
                  confirmState.options.destructive
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-[#A98B68] hover:bg-[#8E7354]'
                }`}
              >
                {confirmState.options.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
