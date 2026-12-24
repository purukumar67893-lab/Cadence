import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FolderKanban,
  Layers,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AudiobookProject,
  GeneratedAudioItem,
  StudioView,
} from '../types/studio';

interface ProjectsViewProps {
  historyItems: GeneratedAudioItem[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onNavigate: (view: StudioView) => void;
  onPlayItem: (item: GeneratedAudioItem) => void;
  onDeleteHistoryItem: (id: string) => void;
}

export function ProjectsView({
  historyItems,
  isSignedIn,
  getAuthHeaders,
  onNavigate,
  onPlayItem,
  onDeleteHistoryItem,
}: ProjectsViewProps) {
  const [audiobooks, setAudiobooks] = useState<AudiobookProject[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isSignedIn) {
      setAudiobooks([]);
      return;
    }
    setLoading(true);
    void (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/audiobooks', { headers });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.audiobooks)) setAudiobooks(data.audiobooks);
        }
      } catch {
        // Ignore load errors
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  const handleDeleteAudiobook = async (id: string) => {
    setAudiobooks((prev) => prev.filter((p) => p.id !== id));
    if (!isSignedIn) return;
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/audiobooks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // Ignore
    }
  };

  const storyMixes = historyItems.filter(
    (i) => i.mode === 'story' || i.mode === 'dialogue' || i.mode === 'audiobook'
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <FolderKanban className="w-6 h-6 text-violet-500" />
              <span>Projects</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Unified workspace for your saved audiobook projects, story mixes, and multi-speaker productions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('stories')}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>New Story</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('audiobook')}
              className="h-9 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Audiobook</span>
            </button>
          </div>
        </div>

        {/* Saved Audiobooks */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Saved Audiobooks ({audiobooks.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('audiobook')}
              className="text-xs font-medium text-violet-500 hover:underline inline-flex items-center gap-1"
            >
              <span>Open Audiobook Studio</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {loading ? (
            <div className="p-8 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 text-center">
              Loading saved projects...
            </div>
          ) : audiobooks.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-2">
              <BookOpen className="w-6 h-6 text-zinc-400 mx-auto" />
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                No saved audiobook projects yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('audiobook')}
                className="h-8 px-3.5 rounded-lg bg-violet-600 text-white text-xs font-medium"
              >
                Create First Audiobook
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {audiobooks.map((book) => (
                <article
                  key={book.id}
                  className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white truncate">
                        {book.title}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {book.author} · {book.chapters.length} chapters · {book.outputFormat.toUpperCase()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAudiobook(book.id)}
                      aria-label={`Delete project ${book.title}`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('audiobook')}
                    className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1"
                  >
                    <span>Open in Studio</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Story Mixes & Dialogue Productions */}
        <section className="space-y-3 pb-6">
          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
            Story Mixes & Dialogue Exports ({storyMixes.length})
          </h2>
          {storyMixes.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-2">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Exported story mixes and dual-speaker dialogues will appear here.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('stories')}
                className="h-8 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                Open Stories Editor
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/40">
              {storyMixes.map((item) => (
                <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-950 dark:text-white truncate">
                      {item.title}
                      <span className="text-zinc-400 font-normal"> · {item.voiceName}</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {item.durationSeconds.toFixed(1)}s · {item.mode}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayItem(item)}
                      className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteHistoryItem(item.id)}
                      aria-label={`Delete ${item.title}`}
                      className="h-8 w-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-500 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
