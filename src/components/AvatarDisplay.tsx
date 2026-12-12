import React from 'react';

export function isImageAvatar(avatar?: string | null): boolean {
  if (!avatar) return false;
  return /^(data:image\/|https?:\/\/)/i.test(avatar.trim());
}

export const AvatarDisplay: React.FC<{
  avatar?: string | null;
  alt?: string;
  className?: string;
  emojiClassName?: string;
}> = ({ avatar = '👑', alt = 'Player Avatar', className = 'w-full h-full', emojiClassName = '' }) => {
  const val = String(avatar || '👑').trim();
  if (isImageAvatar(val)) {
    return (
      <img
        src={val}
        alt={alt}
        className={`${className} rounded-full object-cover block select-none`}
        draggable={false}
      />
    );
  }
  return <span className={`leading-none select-none ${emojiClassName}`}>{val}</span>;
};
