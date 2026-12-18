// src/components/ui/Modal.jsx
// Fenêtre modale au style Verbatile (styles/modern.css) : fond flouté teinté
// aubergine, carte arrondie, entrée à ressort. Échap et un clic sur le fond ferment.
import React, { useEffect, useId } from 'react';
import RetroButton from './RetroButton';

// escape = false : le parent gère déjà le clavier
export function Modal({ open = true, onClose, escape = true, title, icon = null, tone = null, children, className = '', style }) {
  const titleId = useId();
  useEffect(() => {
    if (!open || !onClose || !escape) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, escape]);

  if (!open) return null;
  return (
    <div className="vb-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} onClick={onClose}>
      <div
        className={`vb-modal${tone ? ` vb-modal--${tone}` : ''}${className ? ` ${className}` : ''}`}
        style={style}
        onClick={(e) => e.stopPropagation()}
      >
        {icon && <div className="vb-modal-icon" aria-hidden="true"><span>{icon}</span></div>}
        {title && <h2 id={titleId} className="vb-modal-title">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

/** Demande de confirmation (remplace window.confirm). */
export function ConfirmDialog({ open = true, title, text, confirmLabel, cancelLabel, onConfirm, onCancel, danger = false, busy = false, icon }) {
  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={title} tone={danger ? 'danger' : null} icon={icon ?? (danger ? '!' : '?')}>
      {text && <p className="vb-modal-text">{text}</p>}
      <div className="vb-modal-actions">
        <RetroButton variant="default" onClick={onCancel} disabled={busy}>{cancelLabel}</RetroButton>
        <RetroButton variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>{confirmLabel}</RetroButton>
      </div>
    </Modal>
  );
}

export default Modal;
