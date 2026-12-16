import { resolveAvatarPresentation } from './avatarProfile';
import { useState } from 'react';

export function StepAvatar({ user, size = 40, theme, rank, onClick, title }) {
  const [broken, setBroken] = useState(false);
  const avatar = resolveAvatarPresentation(user?.avatar || '');
  const name = String(user?.displayName || user?.name || user?.username || 'U');
  const fallback = name.slice(0, 1).toUpperCase();
  const src = !broken && avatar.displaySrc ? avatar.displaySrc : '';
  const ring = rank === 1 ? '#fbbf24' : rank === 2 ? '#e2e8f0' : rank === 3 ? '#fdba74' : 'rgba(148,163,184,0.35)';
  const clickable = typeof onClick === 'function';
  const Tag = clickable ? 'button' : 'div';

  return (
    <Tag
      type={clickable ? 'button' : undefined}
      title={title || (clickable ? `View ${name}'s stats` : undefined)}
      onClick={clickable ? (event) => {
        event.stopPropagation();
        onClick(event);
      } : undefined}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        overflow: 'hidden',
        flexShrink: 0,
        border: `2px solid ${ring}`,
        background: 'linear-gradient(135deg, #fb923c, #38bdf8)',
        display: 'grid',
        placeItems: 'center',
        boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
        padding: 0,
        margin: 0,
        cursor: clickable ? 'pointer' : 'default',
        appearance: 'none',
        WebkitAppearance: 'none',
      }}
    >
      {src ? (
        <img
          src={src}
          alt={name}
          onError={() => setBroken(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
        />
      ) : (
        <span style={{ color: '#fff', fontWeight: 800, fontSize: Math.max(12, size * 0.36), pointerEvents: 'none' }}>{fallback}</span>
      )}
    </Tag>
  );
}
