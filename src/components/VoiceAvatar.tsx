import { useState } from 'react';
import type { StudioVoice } from '../types/studio';

interface VoiceAvatarProps {
  voice: StudioVoice;
  size?: 'sm' | 'md' | 'lg';
}

export function VoiceAvatar({ voice, size = 'md' }: VoiceAvatarProps) {
  const [imgError, setImgError] = useState(false);

  const sizeClass =
    size === 'sm'
      ? 'w-8 h-8 text-xs rounded-lg'
      : size === 'lg'
        ? 'w-12 h-12 text-sm rounded-xl'
        : 'w-10 h-10 text-xs rounded-lg';

  if (voice.avatarUrl && !imgError) {
    return (
      <img
        src={voice.avatarUrl}
        alt={`${voice.name} studio voice portrait`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} object-cover shrink-0 border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900`}
      />
    );
  }

  const initials = voice.name.slice(0, 2).toUpperCase();
  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} ${voice.monogramBg} shrink-0 flex items-center justify-center font-display font-semibold tracking-tight border border-zinc-200/50 dark:border-zinc-700/50`}
    >
      {initials}
    </div>
  );
}
