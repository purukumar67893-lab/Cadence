import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Play,
  Plus,
  Search,
  Square,
  Star,
  Trash2,
} from 'lucide-react';
import type { StudioVoice, VoiceCategory } from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface VoiceLibraryViewProps {
  voices: StudioVoice[];
  selectedVoiceId: string;
  favoriteVoiceIds?: string[];
  onToggleFavorite?: (voiceId: string) => void;
  onUseVoice: (voice: StudioVoice) => void;
  previewingVoiceId: string | null;
  playingPreviewVoiceId: string | null;
  onPreviewVoice: (voice: StudioVoice) => void;
  onOpenCreateCustomVoice: () => void;
  onDeleteCustomVoice: (id: string) => void;
  error?: string | null;
  onClearError?: () => void;
}

const LIBRARY_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'All', label: 'All Voices' },
  { id: 'Favorites', label: 'Favorites' },
  { id: 'Female', label: 'Female Voices' },
  { id: 'Male', label: 'Male Voices' },
  { id: 'Storytelling', label: 'Storytelling' },
  { id: 'Podcast', label: 'Podcast' },
  { id: 'Professional Narration', label: 'Professional Narration' },
  { id: 'Indian', label: 'Indian Voices' },
  { id: 'English', label: 'English Voices' },
  { id: 'Anime', label: 'Anime-style Fictional' },
  { id: 'Conversational', label: 'Conversational' },
  { id: 'Broadcast', label: 'Broadcast' },
  { id: 'Character', label: 'Character' },
  { id: 'Wellness', label: 'Wellness' },
];

export function VoiceLibraryView({
  voices,
  selectedVoiceId,
  favoriteVoiceIds = [],
  onToggleFavorite,
  onUseVoice,
  previewingVoiceId,
  playingPreviewVoiceId,
  onPreviewVoice,
  onOpenCreateCustomVoice,
  onDeleteCustomVoice,
  error,
  onClearError,
}: VoiceLibraryViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');

  const rogerVoice = useMemo(
    () => voices.find((v) => v.id === 'roger') || voices[0],
    [voices]
  );

  const filteredVoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return voices.filter((v) => {
      if (category === 'Favorites' && !favoriteVoiceIds.includes(v.id)) return false;
      else if (category === 'Female' && v.gender !== 'Female') return false;
      else if (category === 'Male' && v.gender !== 'Male') return false;
      else if (
        category === 'Indian' &&
        !`${v.accent} ${v.language || ''} ${v.description}`.toLowerCase().includes('india') &&
        !`${v.accent} ${v.language || ''} ${v.description}`.toLowerCase().includes('hindi')
      )
        return false;
      else if (
        category === 'English' &&
        !['american', 'british', 'australian', 'canadian', 'irish', 'scottish', 'transatlantic', 'neutral'].some((a) =>
          v.accent.toLowerCase().includes(a)
        ) &&
        !(v.language || '').toLowerCase().includes('english')
      )
        return false;
      else if (
        category === 'Storytelling' &&
        v.category !== 'Storytelling' &&
        v.category !== 'Narrative'
      )
        return false;
      else if (
        category === 'Podcast' &&
        v.category !== 'Podcast' &&
        !v.description.toLowerCase().includes('podcast')
      )
        return false;
      else if (
        category === 'Professional Narration' &&
        v.category !== 'Professional Narration' &&
        v.category !== 'Broadcast' &&
        v.category !== 'Narrative'
      )
        return false;
      else if (
        !['All', 'Favorites', 'Female', 'Male', 'Indian', 'English', 'Storytelling', 'Podcast', 'Professional Narration'].includes(
          category
        ) &&
        v.category !== (category as VoiceCategory)
      )
        return false;

      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q) ||
        v.toneSummary.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        (v.language || '').toLowerCase().includes(q)
      );
    });
  }, [voices, query, category, favoriteVoiceIds]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-zinc-950">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        {/* Header & Search */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Voice Library
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1 max-w-xl">
              {voices.length} studio voices available · Create unlimited custom AI voices for English, Hindi, dialogue, and conversational agents.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter 42+ voices..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              />
            </div>

            <button
              type="button"
              onClick={onOpenCreateCustomVoice}
              className="h-10 px-4 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors font-display text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Create Custom Voice</span>
            </button>
          </div>
        </div>

        {/* Error notice */}
        {error && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {onClearError && (
              <button
                type="button"
                onClick={onClearError}
                className="text-xs font-medium underline shrink-0"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        {/* Featured Roger Strip */}
        {rogerVoice && (
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <VoiceAvatar voice={rogerVoice} size="md" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                  {rogerVoice.name} · {rogerVoice.toneSummary}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  Featured Conversational Voice · {rogerVoice.accent} · English & Hindi ready
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onPreviewVoice(rogerVoice)}
                disabled={previewingVoiceId === rogerVoice.id}
                className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                {previewingVoiceId === rogerVoice.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : playingPreviewVoiceId === rogerVoice.id ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                <span>
                  {playingPreviewVoiceId === rogerVoice.id ? 'Stop' : 'Preview Roger'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onUseVoice(rogerVoice)}
                className="h-9 px-4 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {selectedVoiceId === rogerVoice.id && (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {selectedVoiceId === rogerVoice.id ? 'Open with Roger' : 'Use Roger'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Category Segmented Controls */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 w-full overflow-x-auto">
          {LIBRARY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                category === cat.id
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Grid */}
        {filteredVoices.length === 0 ? (
          <div className="py-16 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              No voices match your current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('All');
              }}
              className="mt-3 text-xs font-medium text-zinc-950 dark:text-zinc-100 underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredVoices.map((voice) => {
              const isSelected = voice.id === selectedVoiceId;
              const isLoading = previewingVoiceId === voice.id;
              const isPlaying = playingPreviewVoiceId === voice.id;

              return (
                <article
                  key={voice.id}
                  className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-4 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <VoiceAvatar voice={voice} size="lg" />
                        <div className="min-w-0">
                          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                            {voice.name}
                          </h2>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {voice.accent}
                            <span aria-hidden="true"> · </span>
                            {voice.gender}
                            <span aria-hidden="true"> · </span>
                            {voice.category}
                            {voice.isCustom && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-zinc-900 dark:text-zinc-200 font-medium">
                                  Custom
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {onToggleFavorite && (
                          <button
                            type="button"
                            onClick={() => onToggleFavorite(voice.id)}
                            aria-label={
                              favoriteVoiceIds.includes(voice.id)
                                ? `Remove ${voice.name} from favorites`
                                : `Save ${voice.name} to favorites`
                            }
                            title={
                              favoriteVoiceIds.includes(voice.id)
                                ? 'Remove from My Voices'
                                : 'Save to My Voices'
                            }
                            className={`p-1.5 rounded-md transition-colors ${
                              favoriteVoiceIds.includes(voice.id)
                                ? 'text-amber-500 hover:bg-amber-500/10'
                                : 'text-zinc-400 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                            }`}
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                favoriteVoiceIds.includes(voice.id) ? 'fill-current' : ''
                              }`}
                            />
                          </button>
                        )}
                        {voice.isCustom && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomVoice(voice.id)}
                            aria-label={`Delete custom voice ${voice.name}`}
                            className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      {voice.description}
                    </p>

                    <div className="text-xs text-zinc-500 dark:text-zinc-400 italic leading-relaxed border-t border-zinc-100 dark:border-zinc-900 pt-3">
                      "{voice.sampleText}"
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => onPreviewVoice(voice)}
                      disabled={isLoading}
                      className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPlaying ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>{isPlaying ? 'Stop Sample' : 'Preview Voice'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUseVoice(voice)}
                      className={`h-9 px-4 rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 hover:bg-zinc-700 dark:hover:bg-zinc-300'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                      <span>{isSelected ? 'Use Voice ✓' : 'Use Voice'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
