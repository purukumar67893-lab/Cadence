import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  Plus,
  Save,
  Scissors,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { EMOTION_OPTIONS } from '../data/voices';
import type {
  AudiobookChapter,
  AudiobookProject,
  StudioVoice,
} from '../types/studio';
import { triggerBlobDownload } from '../utils/audio';

interface AudiobookGeneratorViewProps {
  voices: StudioVoice[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
}

const SAMPLE_STORY = `Chapter 1: The Lantern at Monsoon Station

The last train pulled out of Pune just as the sky turned slate violet. Meera pressed her palms against the cool glass and watched the neon signs blur into streaks of amber rain.

Chapter 2: Messages in Static

Inside the small radio booth upstairs, Roger adjusted the brass dial until a crisp, unmistakable voice rose above the hiss. Every city keeps its own frequency after midnight.`;

export function AudiobookGeneratorView({
  voices,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
}: AudiobookGeneratorViewProps) {
  const [title, setTitle] = useState('Monsoon Frequency');
  const [author, setAuthor] = useState('Cadence Studio');
  const [outputFormat, setOutputFormat] = useState<'mp3' | 'm4b'>('m4b');
  const [storyInput, setStoryInput] = useState(SAMPLE_STORY);
  const [chapters, setChapters] = useState<AudiobookChapter[]>([
    {
      id: 'ch-1',
      title: 'Chapter 1: The Lantern at Monsoon Station',
      text: 'The last train pulled out of Pune just as the sky turned slate violet. Meera pressed her palms against the cool glass and watched the neon signs blur into streaks of amber rain.',
      voiceId: voices.find((v) => v.id === 'meera')?.id || voices[0]?.id || 'roger',
      emotion: 'Warm & Friendly',
      status: 'idle',
    },
    {
      id: 'ch-2',
      title: 'Chapter 2: Messages in Static',
      text: 'Inside the small radio booth upstairs, Roger adjusted the brass dial until a crisp, unmistakable voice rose above the hiss. Every city keeps its own frequency after midnight.',
      voiceId: voices.find((v) => v.id === 'roger')?.id || voices[0]?.id || 'roger',
      emotion: 'Suspenseful',
      status: 'idle',
    },
  ]);

  const [savedProjects, setSavedProjects] = useState<AudiobookProject[]>([]);
  const [isSplitting, setIsSplitting] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    void (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/audiobooks', { headers });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.audiobooks)) setSavedProjects(data.audiobooks);
      } catch {
        // Ignore
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  const handleUploadStory = async (file?: File | null) => {
    if (!file) return;
    const text = await file.text();
    setStoryInput(text.slice(0, 30000));
    setTitle(file.name.replace(/\.[^.]+$/, ''));
  };

  const handleAutoSplit = async () => {
    setError(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!storyInput.trim()) return;
    setIsSplitting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audiobooks/split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ storyText: storyInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not split story.');
      if (Array.isArray(data.chapters) && data.chapters.length > 0) {
        const defaultMale = voices.find((v) => v.gender === 'Male')?.id || voices[0].id;
        const defaultFemale = voices.find((v) => v.gender === 'Female')?.id || voices[0].id;
        setChapters(
          data.chapters.map((c: { title: string; text: string }, idx: number) => ({
            id: `ch-${Date.now()}-${idx}`,
            title: c.title,
            text: c.text,
            voiceId: idx % 2 === 0 ? defaultFemale : defaultMale,
            emotion: 'Balanced',
            status: 'idle',
          }))
        );
        setStatusMsg(`Split story into ${data.chapters.length} chapters.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setIsSplitting(false);
    }
  };

  const generateChapter = async (chapter: AudiobookChapter): Promise<boolean> => {
    if (!isSignedIn) {
      onPromptSignIn();
      return false;
    }
    const voice = voices.find((v) => v.id === chapter.voiceId) || voices[0];
    setChapters((prev) =>
      prev.map((c) => (c.id === chapter.id ? { ...c, status: 'generating', error: undefined } : c))
    );
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          text: chapter.text,
          voiceId: voice.id,
          geminiVoice: voice.geminiVoice,
          model: 'gemini-3.8-flash-tts',
          emotion: chapter.emotion,
          style: `${voice.defaultStyle}; audiobook narration`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chapter synthesis failed.');
      setChapters((prev) =>
        prev.map((c) =>
          c.id === chapter.id
            ? {
                ...c,
                audioBase64: data.audioBase64,
                mimeType: data.mimeType || 'audio/wav',
                durationSeconds: data.durationSeconds || 0,
                status: 'ready',
              }
            : c
        )
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate chapter.';
      setChapters((prev) =>
        prev.map((c) => (c.id === chapter.id ? { ...c, status: 'error', error: msg } : c))
      );
      setError(msg);
      return false;
    }
  };

  const handleGenerateAll = async () => {
    setError(null);
    setStatusMsg(null);
    setIsGeneratingAll(true);
    try {
      for (const ch of chapters) {
        if (!ch.text.trim()) continue;
        const ok = await generateChapter(ch);
        if (!ok) break;
      }
    } finally {
      setIsGeneratingAll(false);
    }
  };

  const handleSaveProject = async () => {
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audiobooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          title,
          author,
          outputFormat,
          chapters: chapters.map((c) => ({
            id: c.id,
            title: c.title,
            text: c.text,
            voiceId: c.voiceId,
            emotion: c.emotion,
            durationSeconds: c.durationSeconds,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save audiobook.');
      if (data.audiobook) {
        setSavedProjects((prev) => [
          data.audiobook as AudiobookProject,
          ...prev.filter((p) => p.id !== data.audiobook.id),
        ]);
        setStatusMsg(`Saved project "${title}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save project.');
    }
  };

  const handleExport = async () => {
    setError(null);
    setStatusMsg(null);
    const readyChapters = chapters.filter((c) => c.audioBase64);
    if (readyChapters.length === 0) {
      setError('Generate at least one chapter before exporting.');
      return;
    }
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    setIsExporting(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audiobooks/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          title,
          author,
          outputFormat,
          chapters: readyChapters.map((c) => ({
            title: c.title,
            audioBase64: c.audioBase64,
            mimeType: c.mimeType || 'audio/wav',
          })),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Export failed.' }));
        throw new Error(err.error || 'Audiobook export failed.');
      }
      const blob = await res.blob();
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'cadence-audiobook';
      triggerBlobDownload(blob, `${slug}.${outputFormat}`);
      setStatusMsg(`Exported complete ${outputFormat.toUpperCase()} audiobook with ${readyChapters.length} chapters.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const readyCount = chapters.filter((c) => c.audioBase64).length;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <BookOpen className="w-6 h-6 text-blue-500" />
              <span>Audiobook Generator</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Split scripts into chapters, cast distinct voices & emotions per chapter, and export chapter-marked M4B or MP3 audiobooks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSaveProject}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Project</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={isExporting || readyCount === 0}
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Export {outputFormat.toUpperCase()} ({readyCount}/{chapters.length})</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMsg && (
          <div className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Book Metadata + Story Import */}
        <section className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Book Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Author / Narrator Credit
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Export Container
              </label>
              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value as 'mp3' | 'm4b')}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              >
                <option value="m4b">M4B (AAC with Chapter Markers)</option>
                <option value="mp3">MP3 (192 kbps Concatenated)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Paste Full Story or Upload Text File
              </label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload .txt / .md</span>
                  <input
                    type="file"
                    accept=".txt,.md,text/plain"
                    className="sr-only"
                    onChange={(e) => {
                      void handleUploadStory(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleAutoSplit}
                  disabled={isSplitting || !storyInput.trim()}
                  className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 transition-colors"
                >
                  {isSplitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
                  <span>Auto-Split Chapters</span>
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={storyInput}
              onChange={(e) => setStoryInput(e.target.value)}
              placeholder="Paste your story here with Chapter headings or blank lines..."
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 resize-y"
            />
          </div>
        </section>

        {/* Chapters Editor */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Chapters ({chapters.length})
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setChapters((prev) => [
                    ...prev,
                    {
                      id: `ch-${Date.now()}`,
                      title: `Chapter ${prev.length + 1}`,
                      text: '',
                      voiceId: voices[0]?.id || 'roger',
                      emotion: 'Balanced',
                      status: 'idle',
                    },
                  ])
                }
                className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Chapter</span>
              </button>
              <button
                type="button"
                onClick={handleGenerateAll}
                disabled={isGeneratingAll || chapters.length === 0}
                className="h-9 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white font-display text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 transition-colors"
              >
                {isGeneratingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                <span>Generate All Chapters</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 pb-6">
            {chapters.map((ch, idx) => (
              <article
                key={ch.id}
                className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <span className="text-xs font-mono tabular-nums text-violet-500 shrink-0">
                    #{idx + 1}
                  </span>
                  <input
                    type="text"
                    value={ch.title}
                    onChange={(e) =>
                      setChapters((prev) =>
                        prev.map((c) => (c.id === ch.id ? { ...c, title: e.target.value } : c))
                      )
                    }
                    className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs font-semibold text-zinc-950 dark:text-white"
                  />
                  <select
                    value={ch.voiceId}
                    onChange={(e) =>
                      setChapters((prev) =>
                        prev.map((c) => (c.id === ch.id ? { ...c, voiceId: e.target.value } : c))
                      )
                    }
                    className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender})
                      </option>
                    ))}
                  </select>
                  <select
                    value={ch.emotion}
                    onChange={(e) =>
                      setChapters((prev) =>
                        prev.map((c) => (c.id === ch.id ? { ...c, emotion: e.target.value } : c))
                      )
                    }
                    className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-900 dark:text-zinc-100"
                  >
                    {EMOTION_OPTIONS.map((em) => (
                      <option key={em} value={em}>
                        {em}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => generateChapter(ch)}
                    disabled={ch.status === 'generating' || !ch.text.trim()}
                    className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-45 transition-colors"
                  >
                    {ch.status === 'generating' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>{ch.audioBase64 ? 'Regenerate' : 'Generate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChapters((prev) => prev.filter((c) => c.id !== ch.id))}
                    className="p-2 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
                    aria-label="Delete chapter"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={ch.text}
                  onChange={(e) =>
                    setChapters((prev) =>
                      prev.map((c) => (c.id === ch.id ? { ...c, text: e.target.value } : c))
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 resize-y"
                />

                {ch.audioBase64 && (
                  <div className="flex items-center gap-2.5 pt-1">
                    <audio
                      controls
                      src={`data:${ch.mimeType || 'audio/wav'};base64,${ch.audioBase64}`}
                      className="flex-1 h-9"
                    />
                    <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                      {(ch.durationSeconds || 0).toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setChapters((prev) =>
                          prev.map((c) =>
                            c.id === ch.id
                              ? {
                                  ...c,
                                  audioBase64: undefined,
                                  mimeType: undefined,
                                  durationSeconds: undefined,
                                  status: 'idle',
                                }
                              : c
                          )
                        )
                      }
                      aria-label={`Delete generated audio for ${ch.title}`}
                      title="Delete audio output"
                      className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Delete Audio</span>
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>

        {savedProjects.length > 0 && (
          <section className="space-y-2 pb-6">
            <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
              Saved Projects
            </h2>
            <div className="flex flex-wrap gap-2">
              {savedProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setTitle(p.title);
                    setAuthor(p.author);
                    setOutputFormat(p.outputFormat);
                    setChapters(
                      p.chapters.map((c) => ({ ...c, status: 'idle', audioBase64: undefined }))
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-800 dark:text-zinc-200 hover:border-violet-500"
                >
                  {p.title} ({p.chapters.length} ch)
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
