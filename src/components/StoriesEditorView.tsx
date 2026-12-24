import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  Download,
  Layers,
  Loader2,
  Play,
  Plus,
  Scissors,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  GeneratedAudioItem,
  StoryClip,
  StoryTrack,
} from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  base64ToBlob,
  downloadBase64Direct,
  fetchServerAudioAsBase64,
  inferAudioMimeType,
  isSupportedAudioFile,
  measureBlobDuration,
  readFileAsBase64,
} from '../utils/audio';

interface StoriesEditorViewProps {
  historyItems: GeneratedAudioItem[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
  onSaveMixToHistory: (item: GeneratedAudioItem) => void;
}

const CLIP_COLORS = [
  'bg-violet-600/85 border-violet-400/70',
  'bg-blue-600/85 border-blue-400/70',
  'bg-indigo-600/85 border-indigo-400/70',
  'bg-purple-600/85 border-purple-400/70',
];

const PX_PER_SEC = 48;

export function StoriesEditorView({
  historyItems,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
  onSaveMixToHistory,
}: StoriesEditorViewProps) {
  const [storyTitle, setStoryTitle] = useState('Episode 01 — Studio Story');
  const [tracks, setTracks] = useState<StoryTrack[]>([
    { id: 't-1', name: 'Host Track', muted: false, gainDb: 0 },
    { id: 't-2', name: 'Guest / Narration', muted: false, gainDb: 0 },
  ]);
  const [clips, setClips] = useState<StoryClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [outputFormat, setOutputFormat] = useState<'wav' | 'mp3'>('mp3');

  const [mixedBase64, setMixedBase64] = useState<string | null>(null);
  const [mixedMimeType, setMixedMimeType] = useState('audio/mpeg');
  const [isMixing, setIsMixing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dragStateRef = useRef<{
    clipId: string;
    originX: number;
    originStartSec: number;
  } | null>(null);
  const trackUploadInputRef = useRef<HTMLInputElement | null>(null);
  const pendingTrackIdRef = useRef<string | null>(null);

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || null,
    [clips, selectedClipId]
  );

  const timelineEndSec = useMemo(() => {
    const maxEnd = clips.reduce(
      (acc, c) => Math.max(acc, c.startSec + Math.max(0.5, c.trimEndSec - c.trimStartSec)),
      12
    );
    return Math.max(15, Math.ceil(maxEnd + 4));
  }, [clips]);

  const addClipToTrack = async (params: {
    trackId: string;
    title: string;
    audioBase64: string;
    mimeType: string;
    durationHint?: number;
  }) => {
    let dur = params.durationHint && params.durationHint > 0.2 ? params.durationHint : 0;
    if (!dur) {
      dur = await measureBlobDuration(base64ToBlob(params.audioBase64, params.mimeType));
    }
    const safeDur = dur > 0.2 ? dur : 4;
    const trackClips = clips.filter((c) => c.trackId === params.trackId);
    const appendAt = trackClips.reduce(
      (max, c) => Math.max(max, c.startSec + (c.trimEndSec - c.trimStartSec)),
      0
    );
    const newClip: StoryClip = {
      id: `clip-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      trackId: params.trackId,
      title: params.title.slice(0, 32),
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      durationSec: safeDur,
      startSec: Math.round(appendAt * 10) / 10,
      trimStartSec: 0,
      trimEndSec: safeDur,
      gainDb: 0,
      color: CLIP_COLORS[clips.length % CLIP_COLORS.length],
    };
    setClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
    setError(null);
  };

  const handleUploadToTrack = async (trackId: string, file?: File | null) => {
    if (!file) return;
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported audio file. Use WAV, MP3, M4A, AAC, OGG, FLAC, or WebM.');
      return;
    }
    if (file.size === 0) {
      setError('The selected audio file is empty.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('Clip must be under 15 MB.');
      return;
    }
    try {
      const mimeType = inferAudioMimeType(file, file.name);
      const { base64 } = await readFileAsBase64(file, file.name);
      await addClipToTrack({
        trackId,
        title: file.name.replace(/\.[^.]+$/, ''),
        audioBase64: base64,
        mimeType,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add audio clip.');
    }
  };

  const handleImportHistory = async (item: GeneratedAudioItem) => {
    const targetTrack = tracks[0]?.id;
    if (!targetTrack) return;
    try {
      if (item.audioBase64) {
        await addClipToTrack({
          trackId: targetTrack,
          title: `${item.voiceName}: ${item.title}`,
          audioBase64: item.audioBase64,
          mimeType: item.mimeType || 'audio/wav',
          durationHint: item.durationSeconds,
        });
      } else if (item.hasServerAudio && isSignedIn) {
        const headers = await getAuthHeaders();
        const loaded = await fetchServerAudioAsBase64(
          `/api/history/${encodeURIComponent(item.id)}/audio`,
          headers
        );
        await addClipToTrack({
          trackId: targetTrack,
          title: `${item.voiceName}: ${item.title}`,
          audioBase64: loaded.base64,
          mimeType: loaded.mimeType,
          durationHint: item.durationSeconds,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import clip.');
    }
  };

  const handleSplitSelected = () => {
    if (!selectedClip) return;
    const clipLen = selectedClip.trimEndSec - selectedClip.trimStartSec;
    const localSplit = playheadSec - selectedClip.startSec;
    const splitPoint =
      localSplit > 0.25 && localSplit < clipLen - 0.25 ? localSplit : clipLen / 2;
    if (clipLen < 0.6) return;

    const absTrimSplit = selectedClip.trimStartSec + splitPoint;
    const firstPart: StoryClip = {
      ...selectedClip,
      trimEndSec: Number(absTrimSplit.toFixed(2)),
    };
    const secondPart: StoryClip = {
      ...selectedClip,
      id: `clip-${Date.now()}-b`,
      title: `${selectedClip.title} (2)`,
      startSec: Number((selectedClip.startSec + splitPoint).toFixed(2)),
      trimStartSec: Number(absTrimSplit.toFixed(2)),
    };
    setClips((prev) => [
      ...prev.filter((c) => c.id !== selectedClip.id),
      firstPart,
      secondPart,
    ]);
    setSelectedClipId(secondPart.id);
  };

  const onClipPointerDown = (e: ReactPointerEvent, clip: StoryClip) => {
    e.stopPropagation();
    setSelectedClipId(clip.id);
    dragStateRef.current = {
      clipId: clip.id,
      originX: e.clientX,
      originStartSec: clip.startSec,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onClipPointerMove = (e: ReactPointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const deltaSec = (e.clientX - drag.originX) / PX_PER_SEC;
    const nextStart = Math.max(0, Math.round((drag.originStartSec + deltaSec) * 10) / 10);
    setClips((prev) =>
      prev.map((c) => (c.id === drag.clipId ? { ...c, startSec: nextStart } : c))
    );
  };

  const onClipPointerUp = () => {
    dragStateRef.current = null;
  };

  const handleMixAndExport = async (downloadImmediately: boolean) => {
    setError(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (clips.length === 0) {
      setError('Add at least one clip to the timeline first.');
      return;
    }
    setIsMixing(true);
    try {
      const headers = await getAuthHeaders();
      const trackMap = new Map(tracks.map((t) => [t.id, t]));
      const payloadClips = clips.map((c) => {
        const track = trackMap.get(c.trackId);
        return {
          id: c.id,
          audioBase64: c.audioBase64,
          mimeType: c.mimeType,
          startSec: c.startSec,
          trimStartSec: c.trimStartSec,
          trimEndSec: c.trimEndSec,
          gainDb: (c.gainDb || 0) + (track?.gainDb || 0),
          muted: Boolean(track?.muted),
        };
      });
      const res = await fetch('/api/audio/mix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          clips: payloadClips,
          outputFormat,
          saveToHistory: downloadImmediately,
          title: storyTitle,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Mixing failed.');
      setMixedBase64(data.audioBase64);
      setMixedMimeType(data.mimeType || (outputFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav'));

      if (downloadImmediately && data.audioBase64) {
        const slug = storyTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'cadence-story';
        downloadBase64Direct(data.audioBase64, data.mimeType || 'audio/mpeg', `${slug}.${outputFormat}`);
        onSaveMixToHistory({
          id: data.historyItem?.id || `mix-${Date.now()}`,
          mode: 'story',
          title: storyTitle,
          text: `Multitrack story mix (${clips.length} clips)`,
          voiceId: 'multitrack',
          voiceName: 'Multitrack Mix',
          model: 'ffmpeg-mixer',
          style: 'Timeline Export',
          characterCount: 0,
          durationSeconds: Number(data.durationSeconds) || 0,
          createdAt: new Date().toISOString(),
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/mpeg',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mix timeline.');
    } finally {
      setIsMixing(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <Layers className="w-6 h-6 text-purple-500" />
              <span>Stories & Podcast Editor</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Drag clips across tracks, trim start/end points, split at playhead, and export a real FFmpeg-mixed master.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="text"
              value={storyTitle}
              onChange={(e) => setStoryTitle(e.target.value)}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white"
            />
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as 'wav' | 'mp3')}
              className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white"
            >
              <option value="mp3">MP3</option>
              <option value="wav">WAV</option>
            </select>
            <button
              type="button"
              onClick={() => handleMixAndExport(false)}
              disabled={isMixing || clips.length === 0}
              className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-45"
            >
              {isMixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3 fill-current" />}
              <span>Preview Mix</span>
            </button>
            <button
              type="button"
              onClick={() => handleMixAndExport(true)}
              disabled={isMixing || clips.length === 0}
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export {outputFormat.toUpperCase()}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Toolbar */}
        <input
          ref={trackUploadInputRef}
          type="file"
          accept={AUDIO_FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            const tid = pendingTrackIdRef.current || tracks[0]?.id;
            if (tid && file) void handleUploadToTrack(tid, file);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setTracks((prev) => [
                  ...prev,
                  {
                    id: `t-${Date.now()}`,
                    name: `Track ${prev.length + 1}`,
                    muted: false,
                    gainDb: 0,
                  },
                ])
              }
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Track</span>
            </button>

            {historyItems.length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => {
                  const found = historyItems.find((i) => i.id === e.target.value);
                  if (found) void handleImportHistory(found);
                  e.target.value = '';
                }}
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-800 dark:text-zinc-200"
              >
                <option value="">+ Import clip from History...</option>
                {historyItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.voiceName} · {i.title.slice(0, 32)} ({i.durationSeconds.toFixed(1)}s)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSplitSelected}
              disabled={!selectedClip}
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Split Selected Clip</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!selectedClipId) return;
                setClips((prev) => prev.filter((c) => c.id !== selectedClipId));
                setSelectedClipId(null);
              }}
              disabled={!selectedClip}
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-red-600 dark:text-red-400 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove</span>
            </button>
          </div>
        </div>

        {/* Multitrack Timeline */}
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[780px]">
              {/* Time Ruler */}
              <div className="flex border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/70">
                <div className="w-48 shrink-0 px-3 py-2 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 border-r border-zinc-200 dark:border-zinc-800">
                  Playhead: {playheadSec.toFixed(1)}s
                </div>
                <div
                  className="relative h-8 cursor-pointer"
                  style={{ width: `${timelineEndSec * PX_PER_SEC}px` }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const sec = Math.max(0, (e.clientX - rect.left) / PX_PER_SEC);
                    setPlayheadSec(Math.round(sec * 10) / 10);
                  }}
                >
                  {Array.from({ length: timelineEndSec + 1 }).map((_, sec) => (
                    <div
                      key={sec}
                      className="absolute top-0 bottom-0 border-l border-zinc-300/70 dark:border-zinc-800 text-[10px] font-mono text-zinc-500 pl-1 pt-1"
                      style={{ left: `${sec * PX_PER_SEC}px` }}
                    >
                      {sec % 2 === 0 ? `${sec}s` : ''}
                    </div>
                  ))}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-violet-500 pointer-events-none"
                    style={{ left: `${playheadSec * PX_PER_SEC}px` }}
                  />
                </div>
              </div>

              {/* Track Lanes */}
              {tracks.map((track) => (
                <div
                  key={track.id}
                  className="flex border-b last:border-b-0 border-zinc-200 dark:border-zinc-800 min-h-[76px]"
                >
                  <div className="w-48 shrink-0 p-2.5 border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {track.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTracks((prev) =>
                            prev.map((t) =>
                              t.id === track.id ? { ...t, muted: !t.muted } : t
                            )
                          )
                        }
                        className={`p-1 rounded ${
                          track.muted
                            ? 'text-red-500 bg-red-500/10'
                            : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                        aria-label={track.muted ? 'Unmute track' : 'Mute track'}
                      >
                        {track.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          pendingTrackIdRef.current = track.id;
                          trackUploadInputRef.current?.click();
                        }}
                        className="text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:underline inline-flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Add audio</span>
                      </button>
                      <span className="text-[10px] font-mono text-zinc-400 ml-auto">
                        {track.gainDb > 0 ? `+${track.gainDb}` : track.gainDb}dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={6}
                      step={1}
                      value={track.gainDb}
                      onChange={(e) =>
                        setTracks((prev) =>
                          prev.map((t) =>
                            t.id === track.id ? { ...t, gainDb: Number(e.target.value) } : t
                          )
                        )
                      }
                      className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
                    />
                  </div>

                  <div
                    className="relative flex-1 bg-zinc-50/40 dark:bg-[#0b0b11]"
                    style={{ width: `${timelineEndSec * PX_PER_SEC}px` }}
                  >
                    <div
                      className="absolute top-0 bottom-0 w-px bg-violet-500/60 pointer-events-none z-10"
                      style={{ left: `${playheadSec * PX_PER_SEC}px` }}
                    />
                    {clips
                      .filter((c) => c.trackId === track.id)
                      .map((clip) => {
                        const visibleLen = Math.max(0.4, clip.trimEndSec - clip.trimStartSec);
                        const isSel = clip.id === selectedClipId;
                        return (
                          <div
                            key={clip.id}
                            onPointerDown={(e) => onClipPointerDown(e, clip)}
                            onPointerMove={onClipPointerMove}
                            onPointerUp={onClipPointerUp}
                            style={{
                              left: `${clip.startSec * PX_PER_SEC}px`,
                              width: `${Math.max(44, visibleLen * PX_PER_SEC)}px`,
                            }}
                            className={`absolute top-2.5 bottom-2.5 rounded-lg border px-2.5 py-1.5 cursor-grab active:cursor-grabbing select-none text-white flex flex-col justify-between overflow-hidden ${clip.color} ${
                              isSel ? 'ring-2 ring-white shadow-lg' : 'opacity-90 hover:opacity-100'
                            }`}
                          >
                            <span className="text-[11px] font-semibold truncate">
                              {clip.title}
                            </span>
                            <span className="text-[10px] font-mono opacity-85 truncate">
                              {clip.startSec.toFixed(1)}s · {visibleLen.toFixed(1)}s
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Selected Clip Trim Inspector */}
        {selectedClip && (
          <section className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Start Offset (s)
              </label>
              <input
                type="number"
                step={0.1}
                min={0}
                value={selectedClip.startSec}
                onChange={(e) =>
                  setClips((prev) =>
                    prev.map((c) =>
                      c.id === selectedClip.id
                        ? { ...c, startSec: Math.max(0, Number(e.target.value) || 0) }
                        : c
                    )
                  )
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Trim Start (s)
              </label>
              <input
                type="number"
                step={0.1}
                min={0}
                max={Math.max(0, selectedClip.trimEndSec - 0.2)}
                value={selectedClip.trimStartSec}
                onChange={(e) =>
                  setClips((prev) =>
                    prev.map((c) =>
                      c.id === selectedClip.id
                        ? {
                            ...c,
                            trimStartSec: Math.max(
                              0,
                              Math.min(c.trimEndSec - 0.2, Number(e.target.value) || 0)
                            ),
                          }
                        : c
                    )
                  )
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Trim End (s)
              </label>
              <input
                type="number"
                step={0.1}
                min={selectedClip.trimStartSec + 0.2}
                max={selectedClip.durationSec}
                value={selectedClip.trimEndSec}
                onChange={(e) =>
                  setClips((prev) =>
                    prev.map((c) =>
                      c.id === selectedClip.id
                        ? {
                            ...c,
                            trimEndSec: Math.max(
                              c.trimStartSec + 0.2,
                              Math.min(c.durationSec, Number(e.target.value) || c.durationSec)
                            ),
                          }
                        : c
                    )
                  )
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-mono text-zinc-950 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Clip Track
              </label>
              <select
                value={selectedClip.trackId}
                onChange={(e) =>
                  setClips((prev) =>
                    prev.map((c) =>
                      c.id === selectedClip.id ? { ...c, trackId: e.target.value } : c
                    )
                  )
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white"
              >
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </section>
        )}

        {mixedBase64 && (
          <section className="p-4 rounded-xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-zinc-900 dark:text-white">
                Mixed Master Preview
              </div>
              <button
                type="button"
                onClick={() => setMixedBase64(null)}
                aria-label="Delete mixed master preview"
                title="Delete output"
                className="h-7 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
            <audio
              controls
              src={`data:${mixedMimeType};base64,${mixedBase64}`}
              className="w-full h-10"
            />
          </section>
        )}
      </div>
    </div>
  );
}
