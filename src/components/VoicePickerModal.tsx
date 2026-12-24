import { useMemo, useState } from 'react';
import { AlertCircle, Check, Loader2, Play, Plus, Search, Square, X } from 'lucide-react';
import type { StudioVoice, VoiceCategory } from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface VoicePickerModalProps {
  open: boolean;
  voices: StudioVoice[];
  selectedVoiceId: string;
  onSelectVoice: (voice: StudioVoice) => void;
  onClose: () => void;
  previewingVoiceId: string | null;
  playingPreviewVoiceId: string | null;
  onPreviewVoice: (voice: StudioVoice) => void;
  onOpenCreateCustomVoice: () => void;
  error?: string | null;
  onClearError?: () => void;
}

const CATEGORIES: Array<'All' | VoiceCategory> = [
  'All',
  'Narrative',
  'Conversational',
  'Broadcast',
  'Character',
  'Wellness',
];

export function VoicePickerModal({
  open,
  voices,
  selectedVoiceId,
  onSelectVoice,
  onClose,
  previewingVoiceId,
  playingPreviewVoiceId,
  onPreviewVoice,
  onOpenCreateCustomVoice,
  error,
  onClearError,
}: VoicePickerModalProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | VoiceCategory>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return voices.filter((v) => {
      if (category !== 'All' && v.category !== category) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q) ||
        v.toneSummary.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q)
      );
    });
  }, [voices, search, category]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Select Voice"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-50">
              Select a Voice ({voices.length})
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Choose from all library voices or design unlimited custom AI voices.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCreateCustomVoice();
              }}
              className="h-8 px-3 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Custom Voice</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close voice selector"
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Tabs */}
        <div className="px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 space-y-3 shrink-0 bg-zinc-50/70 dark:bg-zinc-900/40">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by voice name, accent, or tone..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-zinc-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Error Notice */}
        {error && (
          <div
            role="alert"
            className="mx-5 mt-3 px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2">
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

        {/* Voice List */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900">
          {filtered.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No voices match "{search}". Try clearing your search filter.
            </div>
          ) : (
            filtered.map((voice) => {
              const isSelected = voice.id === selectedVoiceId;
              const isLoading = previewingVoiceId === voice.id;
              const isPlaying = playingPreviewVoiceId === voice.id;

              return (
                <div
                  key={voice.id}
                  className={`px-5 py-3.5 flex items-center justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'bg-zinc-50 dark:bg-zinc-900/70'
                      : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectVoice(voice);
                      onClose();
                    }}
                    className="flex-1 flex items-center gap-3.5 text-left min-w-0 focus-visible:outline-none"
                  >
                    <VoiceAvatar voice={voice} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                          {voice.name}
                        </span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-zinc-950 dark:text-zinc-100 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {voice.accent}
                        <span aria-hidden="true"> · </span>
                        {voice.gender}
                        <span aria-hidden="true"> · </span>
                        {voice.toneSummary}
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
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewVoice(voice)}
                      disabled={isLoading}
                      className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {isLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPlaying ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>{isPlaying ? 'Stop' : 'Sample'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectVoice(voice);
                        onClose();
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-950 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-zinc-950'
                      }`}
                    >
                      {isSelected ? 'Selected' : 'Use'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
