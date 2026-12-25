import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  Play,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type { GeneratedAudioItem } from '../types/studio';
import { downloadConvertedAudio } from '../utils/audio';

interface HistoryViewProps {
  items: GeneratedAudioItem[];
  activeTrackId?: string;
  onPlayItem: (item: GeneratedAudioItem) => void;
  onLoadIntoEditor: (item: GeneratedAudioItem) => void;
  onRegenerateItem?: (item: GeneratedAudioItem) => void;
  onToggleFavorite?: (item: GeneratedAudioItem) => void;
  onDeleteItem: (id: string) => void;
  onClearAll?: () => void;
  onGoToStudio: () => void;
}

function formatDateLabel(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function HistoryView({
  items,
  activeTrackId,
  onPlayItem,
  onLoadIntoEditor,
  onRegenerateItem,
  onToggleFavorite,
  onDeleteItem,
  onClearAll,
  onGoToStudio,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (favoritesOnly && !item.isFavorite) return false;
      if (!q) return true;
      return (
        item.text.toLowerCase().includes(q) ||
        item.voiceName.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q)
      );
    });
  }, [items, search, favoritesOnly]);

  const handleDownload = async (item: GeneratedAudioItem, format: 'wav' | 'mp3') => {
    if (!item.audioBase64) {
      onPlayItem(item);
      return;
    }
    try {
      await downloadConvertedAudio({
        audioBase64: item.audioBase64,
        mimeType: item.mimeType || 'audio/wav',
        outputFormat: format,
        filenameBase: `cadence-${item.voiceName}-${item.id.slice(0, 6)}`,
      });
    } catch {
      const link = document.createElement('a');
      link.href = `data:${item.mimeType || 'audio/wav'};base64,${item.audioBase64}`;
      link.download = `cadence-${item.voiceName.toLowerCase()}-${item.id.slice(0, 6)}.wav`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Generation History
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Replay synthesized takes, star favorites, regenerate scripts, or export WAV and MP3 masters.
            </p>
          </div>

          {items.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFavoritesOnly((f) => !f)}
                className={`h-10 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  favoritesOnly
                    ? 'border-amber-400 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
                <span>Favorites</span>
              </button>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search scripts or voices..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>

              {onClearAll &&
                (confirmClearAll ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll();
                        setConfirmClearAll(false);
                      }}
                      className="h-10 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      Confirm Delete All
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="h-10 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="h-10 px-3 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                ))}
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className="py-16 px-6 text-center rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              No synthesized audio yet
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-md mx-auto">
              Generate speech clips in Text to Speech, Dialogue Studio, or Audio Effects Studio and they will appear here.
            </p>
            <button
              type="button"
              onClick={onGoToStudio}
              className="mt-5 h-10 px-4 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-medium hover:from-violet-500 hover:to-blue-500 transition-colors"
            >
              Open Text to Speech
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No history entries match your current filter.
          </div>
        ) : (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/40">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    <th className="py-3 px-4 w-12">Play</th>
                    <th className="py-3 px-4">Voice & Script</th>
                    <th className="py-3 px-4 text-right tabular-nums">Duration</th>
                    <th className="py-3 px-4 text-right hidden sm:table-cell tabular-nums">Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                  {filtered.map((item) => {
                    const isCurrent = item.id === activeTrackId;
                    const canPlay = Boolean(item.audioBase64 || item.hasServerAudio);
                    const modeLabel =
                      item.mode === 'dialogue'
                        ? 'Dialogue'
                        : item.mode === 'agent'
                          ? 'Voice Agent'
                            : item.mode === 'podcast'
                              ? 'Podcast'
                              : item.mode === 'effects'
                                ? 'Audio Studio'
                                : item.mode === 'story'
                                  ? 'Story Mix'
                                  : item.mode === 'audiobook'
                                    ? 'Audiobook'
                                    : item.mode === 'changer'
                                      ? 'Voice Change'
                                      : item.mode === 'dubbing'
                                        ? 'Dubbing'
                                        : item.mode === 'sfx'
                                          ? 'Sound FX'
                                          : 'TTS';
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isCurrent
                            ? 'bg-violet-50/70 dark:bg-violet-950/25'
                            : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => onPlayItem(item)}
                            disabled={!canPlay}
                            aria-label={`Play ${item.title}`}
                            className="w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:bg-violet-600 hover:border-violet-600 hover:text-white transition-colors flex items-center justify-center disabled:opacity-35"
                          >
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </button>
                        </td>

                        <td className="py-3 px-4 max-w-md">
                          <div className="font-medium text-zinc-950 dark:text-zinc-50 truncate">
                            {item.voiceName}
                            {item.secondaryVoiceName ? ` & ${item.secondaryVoiceName}` : ''}
                            <span className="text-zinc-400 font-normal"> · {modeLabel}</span>
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {item.text}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                          {item.durationSeconds.toFixed(1)}s
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400 hidden sm:table-cell whitespace-nowrap">
                          {formatDateLabel(item.createdAt)}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {onToggleFavorite && (
                              <button
                                type="button"
                                onClick={() => onToggleFavorite(item)}
                                title={item.isFavorite ? 'Remove favorite' : 'Favorite take'}
                                className={`p-1.5 rounded-md transition-colors ${
                                  item.isFavorite
                                    ? 'text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                    : 'text-zinc-400 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                }`}
                              >
                                <Star
                                  className={`w-4 h-4 ${item.isFavorite ? 'fill-current' : ''}`}
                                />
                              </button>
                            )}
                            {item.mode === 'single' && onRegenerateItem && (
                              <button
                                type="button"
                                onClick={() => onRegenerateItem(item)}
                                title="Regenerate in TTS"
                                className="p-1.5 rounded-md text-zinc-500 hover:text-violet-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            )}
                            {item.mode === 'single' && (
                              <button
                                type="button"
                                onClick={() => onLoadIntoEditor(item)}
                                title="Load script into editor"
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                              >
                                <ArrowUpRight className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownload(item, 'wav')}
                              disabled={!canPlay}
                              title="Download WAV"
                              className="px-1.5 py-1 rounded-md text-[11px] font-mono text-zinc-600 dark:text-zinc-300 hover:text-violet-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35"
                            >
                              WAV
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(item, 'mp3')}
                              disabled={!canPlay}
                              title="Download MP3"
                              className="px-1.5 py-1 rounded-md text-[11px] font-mono text-zinc-600 dark:text-zinc-300 hover:text-violet-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-0.5 disabled:opacity-35"
                            >
                              <Download className="w-3 h-3" />
                              <span>MP3</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.id)}
                              title="Delete entry"
                              className="p-1.5 rounded-md text-zinc-500 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
