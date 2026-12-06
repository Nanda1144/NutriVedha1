import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, AlertCircle, Info, TriangleAlert, X } from 'lucide-react';
import { useToastStore, ToastVariant } from '../../store/useToastStore';

const icons: Record<ToastVariant, React.ReactNode> = {
  success: <CheckCircle2 className="w-4 h-4 text-state-success" />,
  error: <AlertCircle className="w-4 h-4 text-state-error" />,
  info: <Info className="w-4 h-4 text-teal" />,
  warning: <TriangleAlert className="w-4 h-4 text-state-warning" />,
};

const accents: Record<ToastVariant, string> = {
  success: 'border-l-state-success',
  error: 'border-l-state-error',
  info: 'border-l-teal',
  warning: 'border-l-state-warning',
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismiss } = useToastStore();

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-6 z-[100] w-[calc(100%-2rem)] sm:w-96 space-y-2 pointer-events-none">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            role="status"
            className={`pointer-events-auto bg-white border border-surface-border border-l-4 ${accents[toast.variant]} rounded-lg shadow-earth-lg p-3.5 flex items-start gap-2.5`}
          >
            <span className="mt-0.5 shrink-0">{icons[toast.variant]}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-ink leading-snug">{toast.title}</p>
              {toast.message && <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">{toast.message}</p>}
            </div>
            <button
              onClick={() => dismiss(toast.id)}
              className="p-1 rounded-sm text-ink-muted hover:bg-surface-base hover:text-ink cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
