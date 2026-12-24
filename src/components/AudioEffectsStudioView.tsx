import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Download,
  Loader2,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type {
  AudioPreset,
  EffectsConfig,
  GeneratedAudioItem,
} from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  downloadBase64Direct,
  downloadConvertedAudio,
  fetchServerAudioAsBase64,
  inferAudioMimeType,
  isSupportedAudioFile,
  readFileAsBase64,
} from '../utils/audio';

interface AudioEffectsStudioViewProps {
  historyItems: GeneratedAudioItem[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
  onSaveProcessedToHistory: (item: GeneratedAudioItem) => void;
}

const DEFAULT_FX: EffectsConfig = {
  reverb: 0,
  echo: 0,
  echoDelayMs: 240,
  chorus: 0,
  flanger: 0,
  pitchShift: 0,
  compressor: 0,
  gainDb: 0,
  highPassHz: 20,
  lowPassHz: 20000,
};

const BUILTIN_PRESETS: Array<{ name: string; effects: EffectsConfig }> = [
  {
    name: 'Podcast Broadcast',
    effects: { ...DEFAULT_FX, highPassHz: 90, compressor: 55, gainDb: 2.5 },
  },
  {
    name: 'Warm Hall Reverb',
    effects: { ...DEFAULT_FX, reverb: 55, lowPassHz: 14000, compressor: 25 },
  },
  {
    name: 'Vintage Radio',
    effects: { ...DEFAULT_FX, highPassHz: 350, lowPassHz: 3600, compressor: 65, gainDb: 3 },
  },
  {
    name: 'Deep Trailer',
    effects: { ...DEFAULT_FX, pitchShift: -3, reverb: 30, compressor: 70, gainDb: 2 },
  },
  {
    name: 'Sci-Fi Echo',
    effects: { ...DEFAULT_FX, echo: 50, echoDelayMs: 320, flanger: 35, chorus: 25 },
  },
];

export function AudioEffectsStudioView({
  historyItems,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
  onSaveProcessedToHistory,
}: AudioEffectsStudioViewProps) {
  const [sourceName, setSourceName] = useState('');
  const [sourceBase64, setSourceBase64] = useState<string | null>(null);
  const [sourceMimeType, setSourceMimeType] = useState('audio/wav');

  const [effects, setEffects] = useState<EffectsConfig>({ ...DEFAULT_FX });
  const [presets, setPresets] = useState<AudioPreset[]>([]);
  const [presetName, setPresetName] = useState('');

  const [processedBase64, setProcessedBase64] = useState<string | null>(null);
  const [processedMimeType, setProcessedMimeType] = useState('audio/wav');
  const [processedDuration, setProcessedDuration] = useState<number>(0);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadPresets = async () => {
    if (!isSignedIn) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audio/presets', { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.presets)) setPresets(data.presets);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void loadPresets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  // Auto-seed source from newest playable history item if none loaded yet
  useEffect(() => {
    if (sourceBase64) return;
    const playable = historyItems.find((i) => i.audioBase64);
    if (playable?.audioBase64) {
      setSourceBase64(playable.audioBase64);
      setSourceMimeType(playable.mimeType || 'audio/wav');
      setSourceName(`${playable.voiceName} — ${playable.title}`);
    }
  }, [historyItems, sourceBase64]);

  const handleSelectHistory = async (item: GeneratedAudioItem) => {
    setError(null);
    setProcessedBase64(null);
    if (item.audioBase64) {
      setSourceBase64(item.audioBase64);
      setSourceMimeType(item.mimeType || 'audio/wav');
      setSourceName(`${item.voiceName} — ${item.title}`);
      return;
    }
    if (item.hasServerAudio && isSignedIn) {
      try {
        const headers = await getAuthHeaders();
        const loaded = await fetchServerAudioAsBase64(
          `/api/history/${encodeURIComponent(item.id)}/audio`,
          headers
        );
        setSourceBase64(loaded.base64);
        setSourceMimeType(loaded.mimeType);
        setSourceName(`${item.voiceName} — ${item.title}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load clip.');
      }
    }
  };

  const handleUpload = async (file?: File | null) => {
    if (!file) return;
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported file format. Upload WAV, MP3, M4A, AAC, OGG, FLAC, or WebM audio.');
      return;
    }
    if (file.size === 0) {
      setError('The selected audio file is empty.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Audio file must be smaller than 20 MB.');
      return;
    }
    try {
      const mime = inferAudioMimeType(file, file.name);
      const { base64 } = await readFileAsBase64(file, file.name);
      setSourceBase64(base64);
      setSourceMimeType(mime);
      setSourceName(file.name);
      setProcessedBase64(null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read audio file.');
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    await handleUpload(e.dataTransfer.files?.[0]);
  };

  const handleApplyEffects = async (saveCopy = false) => {
    setError(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!sourceBase64) {
      setError('Upload an audio file or select a generated clip first.');
      return;
    }
    setIsProcessing(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audio/effects', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          audioBase64: sourceBase64,
          mimeType: sourceMimeType,
          effects,
          outputFormat: 'wav',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Effects processing failed.');
      setProcessedBase64(data.audioBase64);
      setProcessedMimeType(data.mimeType || 'audio/wav');
      setProcessedDuration(Number(data.durationSeconds) || 0);

      if (saveCopy && data.audioBase64) {
        onSaveProcessedToHistory({
          id: `fx-${Date.now()}`,
          mode: 'effects',
          title: `FX: ${sourceName || 'Processed Clip'}`,
          text: 'Processed through Cadence Audio Effects Studio.',
          voiceId: 'effects-studio',
          voiceName: 'Effects Master',
          model: 'ffmpeg-dsp',
          style: 'Custom FX Chain',
          characterCount: 0,
          durationSeconds: Number(data.durationSeconds) || 0,
          createdAt: new Date().toISOString(),
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply audio effects.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSavePreset = async () => {
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!presetName.trim()) {
      setError('Enter a name for the preset.');
      return;
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/audio/presets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ name: presetName.trim(), effects }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save preset.');
      if (data.preset) setPresets((prev) => [data.preset as AudioPreset, ...prev]);
      setPresetName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preset.');
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/audio/presets/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      setPresets((prev) => prev.filter((p) => p.id !== id));
    } catch {
      // Ignore
    }
  };

  const handleDownload = async (format: 'wav' | 'mp3') => {
    const activeB64 = processedBase64 || sourceBase64;
    const activeMime = processedBase64 ? processedMimeType : sourceMimeType;
    if (!activeB64) return;
    try {
      if (format === 'wav' && activeMime.includes('wav')) {
        downloadBase64Direct(activeB64, 'audio/wav', 'cadence-effects-master.wav');
      } else {
        await downloadConvertedAudio({
          audioBase64: activeB64,
          mimeType: activeMime,
          outputFormat: format,
          filenameBase: 'cadence-effects-master',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const sliderRow = (
    label: string,
    key: keyof EffectsConfig,
    min: number,
    max: number,
    step: number,
    unit: string
  ) => (
    <div key={key} className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-700 dark:text-zinc-200">{label}</span>
        <span className="font-mono tabular-nums text-violet-600 dark:text-violet-400">
          {effects[key]}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={effects[key]}
        onChange={(e) =>
          setEffects((prev) => ({ ...prev, [key]: Number(e.target.value) }))
        }
        className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
      />
    </div>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <Sliders className="w-6 h-6 text-violet-500" />
              <span>Audio Effects Studio</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Real FFmpeg DSP chain: reverb, echo, chorus, flanger, pitch shift, compressor, gain, high-pass & low-pass filtering.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEffects({ ...DEFAULT_FX })}
            className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Rack</span>
          </button>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Source & Presets */}
          <section className="space-y-4">
            <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-3">
              <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                Source Audio
              </h2>

              <input
                ref={fileInputRef}
                type="file"
                accept={AUDIO_FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  e.target.value = '';
                  void handleUpload(selected);
                }}
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full h-24 rounded-xl border border-dashed flex flex-col items-center justify-center gap-1 text-center px-3 transition-colors ${
                    isDragging
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-zinc-300 dark:border-zinc-700 hover:border-violet-500 bg-white dark:bg-zinc-950'
                  }`}
                >
                  <Upload className="w-4 h-4 text-violet-500" />
                  <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                    Upload WAV / MP3 / M4A / WebM
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    Click or drag & drop · Max 20 MB
                  </span>
                </button>
              </div>

              {historyItems.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Or load from History
                  </label>
                  <select
                    onChange={(e) => {
                      const found = historyItems.find((i) => i.id === e.target.value);
                      if (found) void handleSelectHistory(found);
                    }}
                    defaultValue=""
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                  >
                    <option value="">Choose a generated clip...</option>
                    {historyItems.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.voiceName} · {i.title.slice(0, 34)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {sourceBase64 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-300 truncate font-medium">
                      Dry: {sourceName || 'Loaded Audio'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceBase64(null);
                        setSourceName('');
                        setSourceMimeType('audio/wav');
                        setProcessedBase64(null);
                        setProcessedDuration(0);
                      }}
                      className="text-red-500 hover:underline shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                  <audio
                    controls
                    src={`data:${sourceMimeType};base64,${sourceBase64}`}
                    className="w-full h-9"
                  />
                </div>
              )}
            </div>

            {/* Presets */}
            <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-3">
              <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                Effects Presets
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {BUILTIN_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => setEffects({ ...p.effects })}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:border-violet-500 text-xs text-zinc-800 dark:text-zinc-200 transition-colors"
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Save custom preset..."
                  className="flex-1 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-violet-600 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>

              {presets.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  {presets.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setEffects({ ...DEFAULT_FX, ...p.effects })}
                        className="text-left text-violet-600 dark:text-violet-400 hover:underline truncate"
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(p.id)}
                        className="text-zinc-400 hover:text-red-500 p-1"
                        aria-label={`Delete preset ${p.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* DSP Rack */}
          <section className="lg:col-span-2 p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5">
              {sliderRow('Reverb', 'reverb', 0, 100, 5, '%')}
              {sliderRow('Echo Mix', 'echo', 0, 100, 5, '%')}
              {sliderRow('Echo Delay', 'echoDelayMs', 60, 800, 20, ' ms')}
              {sliderRow('Chorus', 'chorus', 0, 100, 5, '%')}
              {sliderRow('Flanger', 'flanger', 0, 100, 5, '%')}
              {sliderRow('Pitch Shift', 'pitchShift', -12, 12, 1, ' st')}
              {sliderRow('Compressor', 'compressor', 0, 100, 5, '%')}
              {sliderRow('Output Gain', 'gainDb', -18, 18, 0.5, ' dB')}
              {sliderRow('High-Pass Filter', 'highPassHz', 20, 2000, 10, ' Hz')}
              {sliderRow('Low-Pass Filter', 'lowPassHz', 1000, 20000, 250, ' Hz')}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => handleApplyEffects(false)}
                disabled={isProcessing || !sourceBase64}
                className="h-10 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center gap-2"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Rendering Effects...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Apply & Preview</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleApplyEffects(true)}
                disabled={isProcessing || !sourceBase64}
                className="h-10 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-45"
              >
                Render & Save to History
              </button>
            </div>

            {processedBase64 && (
              <div className="p-4 rounded-xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                    Processed Master ({processedDuration.toFixed(1)}s)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownload('wav')}
                      className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>WAV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload('mp3')}
                      className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>MP3</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProcessedBase64(null);
                        setProcessedMimeType('audio/wav');
                        setProcessedDuration(0);
                      }}
                      aria-label="Delete processed audio output"
                      title="Delete output"
                      className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
                <audio
                  controls
                  src={`data:${processedMimeType};base64,${processedBase64}`}
                  className="w-full h-10"
                />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
