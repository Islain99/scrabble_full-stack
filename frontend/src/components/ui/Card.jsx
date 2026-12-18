import React from 'react';

function CardHeader({ children, style = {}, ...props }) {
  return (
    <div
      style={{
        background:   'var(--bg-invert)',
        color:        'var(--text-invert)',
        padding:      '12px 20px',
        // Coins arrondis du bandeau : suivent ceux de la carte (--card-r, posé par <Card>)
        borderRadius: 'calc(var(--card-r, 0px) - 1px) calc(var(--card-r, 0px) - 1px) 0 0',
        display:    'flex',
        alignItems: 'center',
        gap:        '10px',
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  );
}

function CardBody({ children, style = {}, ...props }) {
  return (
    <div style={{ padding: '16px 20px', ...style }} {...props}>
      {children}
    </div>
  );
}

export function Card({ children, size = 'sm', gold = false, style = {}, ...props }) {
  // Style moderne (maquette Verbatile) : coins arrondis, fin liseré, ombre douce
  const radius      = size === 'lg' ? '22px' : '18px';
  const borderColor = gold ? 'var(--gold)' : 'var(--border-muted)';

  return (
    <div
      style={{
        '--card-r':   radius,
        background:   'var(--bg-card)',
        border:       `${gold ? '2px' : '1px'} solid ${borderColor}`,
        borderRadius: radius,
        boxShadow:    size === 'lg'
          ? '0 24px 60px -20px color-mix(in srgb, var(--shadow-card) 45%, transparent), 0 2px 6px color-mix(in srgb, var(--shadow-card) 10%, transparent)'
          : '0 12px 32px -16px color-mix(in srgb, var(--shadow-card) 40%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-card) 10%, transparent)',
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  );
}

Card.Header = CardHeader;
Card.Body   = CardBody;

export default Card;