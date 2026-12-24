import {
  Check,
  Loader2,
  Play,
  Plus,
  Square,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { StudioView, StudioVoice } from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface MyVoicesViewProps {
  voices: StudioVoice[];
  favoriteVoiceIds: string[];
  selectedVoiceId: string;
  previewingVoiceId: string | null;
  playingPreviewVoiceId: string | null;
  onToggleFavorite: (voiceId: string) => void;
  onPreviewVoice: (voice: StudioVoice) => void;
  onUseVoice: (voice: StudioVoice) => void;
  onDeleteCustomVoice: (id: string) => void;
  onNavigate: (view: StudioView) => void;
  onOpenCreateCustomVoice: () => void;
}

export function MyVoicesView({
  voices,
  favoriteVoiceIds,
  selectedVoiceId,
  previewingVoiceId,
  playingPreviewVoiceId,
  onToggleFavorite,
  onPreviewVoice,
  onUseVoice,
  onDeleteCustomVoice,
  onNavigate,
  onOpenCreateCustomVoice,
}: MyVoicesViewProps) {
  const customVoices = voices.filter((v) => v.isCustom);
  const favSet = new Set(favoriteVoiceIds);
  const favoriteVoices = voices.filter((v) => favSet.has(v.id) && !v.isCustom);

  const renderCard = (voice: StudioVoice) => {
    const isSelected = voice.id === selectedVoiceId;
    const isFav = favSet.has(voice.id);
    const isLoading = previewingVoiceId === voice.id;
    const isPlaying = playingPreviewVoiceId === voice.id;

    return (
      <article
        key={voice.id}
        className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex flex-col justify-between gap-4 hover:border-violet-400/60 transition-colors"
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <VoiceAvatar voice={voice} size="md" />
              <div className="min-w-0">
                <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white truncate">
                  {voice.name}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {voice.accent} · {voice.gender} · {voice.profileKind || voice.category}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(voice.id)}
                aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                className={`p-1.5 rounded-md transition-colors ${
                  isFav ? 'text-amber-500' : 'text-zinc-400 hover:text-amber-500'
                }`}
              >
                <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
              </button>
              {voice.isCustom && (
                <button
                  type="button"
                  onClick={() => onDeleteCustomVoice(voice.id)}
                  aria-label={`Delete ${voice.name}`}
                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed line-clamp-2">
            {voice.description}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPreviewVoice(voice)}
            disabled={isLoading}
            className="flex-1 h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPlaying ? (
              <Square className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
            <span>{isPlaying ? 'Stop' : 'Preview'}</span>
          </button>
          <button
            type="button"
            onClick={() => onUseVoice(voice)}
            className="h-8 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1"
          >
            {isSelected && <Check className="w-3.5 h-3.5" />}
            <span>{isSelected ? 'Active' : 'Use'}</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <UserCheck className="w-6 h-6 text-violet-500" />
              <span>My Voices</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Manage your cloned voices, designed personas, custom voices, and starred favorites.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('cloning')}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Clone a Voice
            </button>
            <button
              type="button"
              onClick={() => onNavigate('design')}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Design a Voice
            </button>
            <button
              type="button"
              onClick={onOpenCreateCustomVoice}
              className="h-9 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Custom</span>
            </button>
          </div>
        </div>

        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
            Custom, Cloned & Designed ({customVoices.length})
          </h2>
          {customVoices.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-2">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                No custom voices saved yet.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('cloning')}
                  className="h-8 px-3 rounded-lg bg-violet-600 text-white text-xs font-medium"
                >
                  Open Voice Cloning
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('design')}
                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                >
                  Try Voice Design
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {customVoices.map(renderCard)}
            </div>
          )}
        </section>

        <section className="space-y-3 pb-6">
          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
            Starred Library Voices ({favoriteVoices.length})
          </h2>
          {favoriteVoices.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-2">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Star voices in the Voice Library to pin them here for quick access.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('voices')}
                className="h-8 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Browse Voice Library
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {favoriteVoices.map(renderCard)}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
