import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, Modal } from '@shared';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  isLoading?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  isLoading = false,
}) => (
  <Modal isOpen={isOpen} onClose={onClose} title={title} description={description} maxWidth="md">
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg border border-surface-border bg-surface-base/60 px-3 py-2.5">
        <AlertTriangle
          className={`w-4 h-4 shrink-0 mt-0.5 ${tone === 'danger' ? 'text-state-error' : 'text-teal'}`}
          aria-hidden="true"
        />
        <p className="text-xs text-ink leading-relaxed">
          This action affects the local demonstration data only. It can be reversed by resetting the demo
          dataset from Settings.
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button
          size="sm"
          variant={tone === 'danger' ? 'danger' : 'primary'}
          onClick={onConfirm}
          isLoading={isLoading}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  </Modal>
);
