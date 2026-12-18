// src/components/Toast.jsx
import React, { useEffect, useState } from 'react';

// Style : styles/modern.css (.vb-toast) ; la pastille prend la couleur du type
const TOAST_STYLES = {
  error:   { accent: 'var(--brick)',   icon: '!', duration: 6000 },
  success: { accent: 'var(--olive)',   icon: '✓', duration: 3500 },
  info:    { accent: 'var(--gold-dk)', icon: 'i', duration: 4000 },
  warn:    { accent: 'var(--tobacco)', icon: '⏱', duration: 4000 },
};

export function Toast({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" style={{
      position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
      zIndex: 300, display: 'flex', flexDirection: 'column', gap: '8px',
      alignItems: 'center', pointerEvents: 'none',
    }}>
      {toasts.map(toast => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }) {
  const [visible, setVisible] = useState(true);   // entrée : animation CSS (.vb-toast)
  const style = TOAST_STYLES[toast.type] || TOAST_STYLES.info;

  useEffect(() => {
    // Auto-dismiss
    const t = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onDismiss(toast.id), 300);
    }, style.duration);
    return () => clearTimeout(t);
  }, [toast.id, onDismiss, style.duration]);

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      className="vb-toast"
      data-leaving={visible ? undefined : ''}
      onClick={() => { setVisible(false); setTimeout(() => onDismiss(toast.id), 300); }}
      style={{ '--toast-accent': style.accent }}
    >
      <span className="vb-toast-icon" aria-hidden="true">{style.icon}</span>
      <span style={{ flex: 1 }}>{toast.message}</span>
      <span className="vb-toast-close" aria-hidden="true">✕</span>
    </div>
  );
}
