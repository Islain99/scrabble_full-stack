// src/components/ui/RetroButton.jsx
// Bouton réutilisable — extrait de App.jsx.
// Usage :
//   <RetroButton variant="primary" onClick={fn}>Valider</RetroButton>
//   <RetroButton variant="danger" fullWidth disabled>Abandonner</RetroButton>

import React, { useState } from 'react';

const VARIANTS = {
  default: {
    bg:        'var(--bg-card)',
    color:     'var(--text-primary)',
    border:    'var(--border-primary)',
    hoverBg:   'var(--text-primary)',
    hoverText: 'var(--bg-page)',
  },
  primary: {
    bg:        'var(--olive)',
    color:     'var(--text-invert)',
    border:    'var(--olive-dk)',
    hoverBg:   'var(--olive-dk)',
    hoverText: 'var(--text-invert)',
  },
  danger: {
    bg:        'transparent',
    color:     'var(--brick)',
    border:    'var(--brick)',
    hoverBg:   'var(--brick)',
    hoverText: 'var(--bg-page)',
  },
  tobacco: {
    bg:        'transparent',
    color:     'var(--tobacco-dk)',
    border:    'var(--tobacco)',
    hoverBg:   'var(--tobacco)',
    hoverText: 'var(--text-invert)',
  },
};

/**
 * @param {{
 *   variant?: 'default' | 'primary' | 'danger' | 'tobacco',
 *   fullWidth?: boolean,
 *   disabled?: boolean,
 *   onClick?: () => void,
 *   children: React.ReactNode,
 *   style?: React.CSSProperties,
 *   type?: 'button' | 'submit',
 * }} props
 */
export default function RetroButton({
  onClick,
  disabled = false,
  children,
  variant = 'default',
  fullWidth = false,
  style = {},
  type,
}) {
  const [hovered, setHovered] = useState(false);
  const v = VARIANTS[variant] ?? VARIANTS.default;

  const baseStyle = {
    width:          fullWidth ? '100%' : 'auto',
    background:     disabled ? 'transparent' : hovered ? v.hoverBg : v.bg,
    color:          disabled ? 'var(--text-muted)' : hovered ? v.hoverText : v.color,
    border:         `2px solid ${disabled ? 'var(--border-muted)' : v.border}`,
    fontFamily:     "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
    fontSize:       '0.92rem',
    fontWeight:     600,
    letterSpacing:  '0',
    lineHeight:     1.2,
    padding:        '12px 20px',
    borderRadius:   '12px',
    cursor:         disabled ? 'not-allowed' : 'pointer',
    transition:     'background 0.15s, color 0.15s, transform 0.18s var(--ease-bounce), box-shadow 0.18s var(--ease-bounce)',
    boxShadow:      disabled
      ? 'none'
      : hovered
        ? `0 6px 0 ${v.border}`
        : `0 4px 0 ${v.border}`,
    transform:      hovered && !disabled ? 'translateY(-2px)' : 'none',
    '--rb-shadow':  v.border,
    ...style,
  };

  return (
    <button
      type={type}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="rb"
      style={baseStyle}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {children}
    </button>
  );
}