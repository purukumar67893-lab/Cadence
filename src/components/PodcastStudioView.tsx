import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileAudio,
  Film,
  Gem,
  Headphones,
  Loader2,
  Mic,
  Music,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Save,
  Share2,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  DEFAULT_PODCAST_PARAMS,
  EQ_BAND_LABELS,
  PODCAST_PRESETS,
  normalizePodcastParams,
  type PodcastPreset,
  type PodcastPresetIconKey,
} from '../data/podcastPresets';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import type {
  CustomPodcastPresetRecord,
  GeneratedAudioItem,
  PodcastBitrate,
  PodcastChannels,
  PodcastEnhancementParams,
  PodcastExportFormat,
  PodcastSampleRate,
} from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
  base64ToBlob,
  fetchServerAudioAsBase64,
  formatTimecode,
  isSupportedAudioFile,
  readFileAsBase64,
} from '../utils/audio';
import {
  RealtimePodcastAudioEngine,
  estimateExportBytes,
  extractWaveformPeaks,
  formatBytes,
  isLowEndDevice,
  shareOrDownloadAudio,
  type ComparisonMode,
} from '../utils/realtimeAudioEngine';
import { StudioKnob } from './StudioKnob';

const CUSTOM_PRESETS_STORAGE_KEY = 'cadence_podcast_custom_presets_v1';

function renderPresetIcon(icon: PodcastPresetIconKey) {
  switch (icon) {
    case 'mic':
      return <Mic className="w-4 h-4" />;
    case 'headphones':
      return <Headphones className="w-4 h-4" />;
    case 'sparkles':
      return <Sparkles className="w-4 h-4" />;
    case 'radio':
      return <Radio className="w-4 h-4" />;
    case 'book':
      return <BookOpen className="w-4 h-4" />;
    case 'gem':
      return <Gem className="w-4 h-4" />;
    case 'audio-lines':
      return <AudioLines className="w-4 h-4" />;
    case 'music':
      return <Music className="w-4 h-4" />;
    case 'user':
      return <User className="w-4 h-4" />;
    case 'volume':
      return <Volume2 className="w-4 h-4" />;
    case 'film':
      return <Film className="w-4 h-4" />;
    case 'phone':
      return <Phone className="w-4 h-4" />;
    case 'video':
      return <Video className="w-4 h-4" />;
    default:
      return <Sliders className="w-4 h-4" />;
  }
}

function loadLocalCustomPresets(): CustomPodcastPresetRecord[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<CustomPodcastPresetRecord>>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map((p) => ({
        id: String(p.id),
        name: String(p.name),
        description: String(p.description || ''),
        params: normalizePodcastParams(p.params),
        createdAt: String(p.createdAt || new Date().toISOString()),
        updatedAt: String(p.updatedAt || p.createdAt || new Date().toISOString()),
      }));
  } catch {
    return [];
  }
}

function saveLocalCustomPresets(list: CustomPodcastPresetRecord[]) {
  try {
    localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota issues
  }
}

interface PodcastStudioViewProps {
  historyItems: GeneratedAudioItem[];
  onSaveToHistory: (item: GeneratedAudioItem) => void;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const BITRATE_OPTIONS: Array<{ value: PodcastBitrate; label: string }> = [
  { value: 64, label: 'Low Quality' },
  { value: 96, label: 'Standard' },
  { value: 128, label: 'Good Quality' },
  { value: 192, label: 'High Quality' },
  { value: 256, label: 'Very High' },
  { value: 320, label: 'Max Quality' },
];
const SAMPLE_RATE_OPTIONS: Array<{ value: PodcastSampleRate; label: string; sub: string }> = [
  { value: 44100, label: '44.1 kHz', sub: 'CD / Streaming' },
  { value: 48000, label: '48 kHz', sub: 'Podcast / Video' },
  { value: 96000, label: '96 kHz', sub: 'Hi-Res Studio' },
];
const CHANNEL_OPTIONS: Array<{ value: PodcastChannels; label: string; sub: string }> = [
  { value: 'mono', label: 'Mono', sub: 'Voice / Smaller file' },
  { value: 'stereo', label: 'Stereo', sub: 'Wide / Full mix' },
];
const FORMAT_OPTIONS: Array<{
  id: PodcastExportFormat;
  label: string;
  sub: string;
  lossy: boolean;
}> = [
  { id: 'mp3', label: 'MP3', sub: 'Up to 320 kbps', lossy: true },
  { id: 'wav', label: 'WAV', sub: '16-bit Uncompressed', lossy: false },
  { id: 'wav24', label: 'WAV HD', sub: '24-bit Uncompressed', lossy: false },
  { id: 'flac', label: 'FLAC', sub: 'Lossless', lossy: false },
  { id: 'aac', label: 'AAC', sub: 'M4A · Universal', lossy: true },
  { id: 'ogg', label: 'OGG', sub: 'Vorbis', lossy: true },
];

const ENHANCE_STAGE_HINTS = [
  'Analyzing audio spectrum & noise floor...',
  'Running spectral noise & ambience removal...',
  'Applying vocal clarity, presence & 10-band EQ...',
  'De-essing, compressing & normalizing loudness...',
  'Encoding 48 kHz studio master...',
];

function cloneParams(p: PodcastEnhancementParams): PodcastEnhancementParams {
  return {
    ...p,
    eqBands: [...p.eqBands],
  };
}

function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  displayValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  displayValue?: string;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate">{label}</span>
        <span className="font-mono tabular-nums text-violet-600 dark:text-violet-400 shrink-0">
          {displayValue ?? `${value}${unit}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 accent-violet-600 bg-zinc-200 dark:bg-zinc-800 rounded-lg cursor-pointer"
      />
    </div>
  );
}

function EffectToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`p-3 rounded-xl border text-left transition-all flex items-start justify-between gap-3 ${
        checked
          ? 'border-violet-500/70 bg-violet-500/10 dark:bg-violet-500/10'
          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-zinc-300 dark:hover:border-zinc-700'
      }`}
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{label}</div>
        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
          {description}
        </div>
      </div>
      <span
        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
          checked
            ? 'bg-violet-600 text-white'
            : 'border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800'
        }`}
      >
        {checked && <Check className="w-3 h-3" />}
      </span>
    </button>
  );
}

export function PodcastStudioView({
  historyItems,
  onSaveToHistory,
}: PodcastStudioViewProps) {
  const engineRef = useRef<RealtimePodcastAudioEngine | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveMicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputMeterRef = useRef<HTMLDivElement | null>(null);
  const liveHistoryRef = useRef<number[]>(Array.from({ length: 64 }, () => 0.04));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isSeekingRef = useRef(false);
  const sourceBlobRef = useRef<Blob | null>(null);
  const sourceBase64Ref = useRef<string | null>(null);
  const sourceStampRef = useRef<string>('none');
  const lastDisplayedSecRef = useRef<number>(-1);
  const activePeaksRef = useRef<number[]>([]);
  const activeDurationRef = useRef<number>(0);
  const comparisonModeRef = useRef<ComparisonMode>('enhanced');
  const enhancedPeaksTimerRef = useRef<number | null>(null);
  const enhancedPeaksReqIdRef = useRef<number>(0);
  const recordedSecondsRef = useRef<number>(0);
  const cachedGradRef = useRef<{ height: number; grad: CanvasGradient } | null>(null);

  const [sourceName, setSourceName] = useState('');
  const [hasSource, setHasSource] = useState(false);
  const [sourceMimeType, setSourceMimeType] = useState('audio/wav');
  const [sourceDuration, setSourceDuration] = useState(0);
  const [originalPeaks, setOriginalPeaks] = useState<number[]>([]);
  const [enhancedPeaks, setEnhancedPeaks] = useState<number[]>([]);
  const [masterPeaks, setMasterPeaks] = useState<number[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [activePresetId, setActivePresetId] = useState<string>('podcast-studio');
  const [params, setParams] = useState<PodcastEnhancementParams>(() =>
    cloneParams(PODCAST_PRESETS[0].params)
  );
  const [customPresets, setCustomPresets] = useState<CustomPodcastPresetRecord[]>(() =>
    loadLocalCustomPresets()
  );
  const [presetTab, setPresetTab] = useState<'all' | 'core' | 'studio' | 'custom'>('all');
  const [previewingPresetId, setPreviewingPresetId] = useState<string | null>(null);
  const [isDirtyFromPreset, setIsDirtyFromPreset] = useState(false);

  // Create / rename / delete UI states for custom presets
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDesc, setNewPresetDesc] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [editingPresetDesc, setEditingPresetDesc] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSavingPreset, setIsSavingPreset] = useState(false);

  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('enhanced');
  const [masterVolume, setMasterVolume] = useState<number>(1);
  const [usingWorkletGate, setUsingWorkletGate] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [activeDuration, setActiveDuration] = useState(0);

  const [renderedMaster, setRenderedMaster] = useState<{
    base64: string;
    mimeType: string;
    ext: string;
    durationSeconds: number;
    appliedStages: string[];
    sizeBytes: number;
    dirty: boolean;
  } | null>(null);

  const [isEnhancing, setIsEnhancing] = useState(false);
  const [enhanceElapsed, setEnhanceElapsed] = useState(0);
  const [enhanceStageIdx, setEnhanceStageIdx] = useState(0);

  const [exportFormat, setExportFormat] = useState<PodcastExportFormat>('mp3');
  const [exportBitrate, setExportBitrate] = useState<PodcastBitrate>(320);
  const [exportSampleRate, setExportSampleRate] = useState<PodcastSampleRate>(48000);
  const [exportChannels, setExportChannels] = useState<PodcastChannels>('stereo');
  const [isExporting, setIsExporting] = useState<'preview' | 'download' | 'share' | null>(null);
  const [exportElapsed, setExportElapsed] = useState(0);
  const [exportPreview, setExportPreview] = useState<{
    url: string;
    base64: string;
    mimeType: string;
    filename: string;
    sizeBytes: number;
    durationSeconds: number;
    effectiveSampleRate: number;
    effectiveBitrate: number | null;
    effectiveChannels: number;
    note?: string;
    cacheKey: string;
  } | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Sync custom presets from permanent SQLite backend on mount
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/podcast/presets');
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data.presets)) return;
        const serverRows: CustomPodcastPresetRecord[] = data.presets.map(
          (row: Record<string, unknown>) => ({
            id: String(row.id),
            name: String(row.name || 'Custom Preset'),
            description: String(row.description || ''),
            params: normalizePodcastParams(row.params as Partial<PodcastEnhancementParams>),
            createdAt: String(row.createdAt || new Date().toISOString()),
            updatedAt: String(row.updatedAt || row.createdAt || new Date().toISOString()),
          })
        );
        setCustomPresets((local) => {
          const seen = new Set<string>();
          const merged: CustomPodcastPresetRecord[] = [];
          for (const p of [...serverRows, ...local]) {
            if (seen.has(p.id)) continue;
            seen.add(p.id);
            merged.push(p);
          }
          merged.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          saveLocalCustomPresets(merged);
          return merged;
        });
      } catch {
        // Local storage copy stays available
      }
    })();
  }, []);

  // Initialize real-time Web Audio engine once
  useEffect(() => {
    const engine = new RealtimePodcastAudioEngine(PODCAST_PRESETS[0].params, () => {
      setIsPlaying(false);
      setPreviewingPresetId(null);
      setCurrentTime(0);
      lastDisplayedSecRef.current = 0;
      if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
    });
    engineRef.current = engine;
    return () => {
      if (enhancedPeaksTimerRef.current !== null) {
        window.clearTimeout(enhancedPeaksTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Fast direct canvas drawer (zero React state churn during 60fps playback)
  const drawWaveformFrame = useCallback((progressRatio: number) => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      cachedGradRef.current = null;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const peaks = activePeaksRef.current;
    if (peaks.length === 0) return;

    const progress = Math.max(0, Math.min(1, progressRatio));
    const barCount = peaks.length;
    const gap = Math.max(1.5, Math.min(3, rect.width / (barCount * 3.5)));
    const barW = Math.max(1.5, (rect.width - gap * (barCount - 1)) / barCount);
    const midY = rect.height / 2;
    const maxBarH = rect.height - 14;

    const isDark = document.documentElement.classList.contains('dark');
    const unplayedColor = isDark ? '#3f3f46' : '#d4d4d8';
    const isEnhancedMode = comparisonModeRef.current === 'enhanced';

    if (isEnhancedMode) {
      if (!cachedGradRef.current || cachedGradRef.current.height !== rect.height) {
        const g = ctx.createLinearGradient(0, 6, 0, rect.height - 6);
        g.addColorStop(0, '#8b5cf6');
        g.addColorStop(1, '#3b82f6');
        cachedGradRef.current = { height: rect.height, grad: g };
      }
    }

    for (let i = 0; i < barCount; i++) {
      const ratio = (i + 0.5) / barCount;
      const isPlayed = ratio <= progress;
      const h = Math.max(4, peaks[i] * maxBarH);
      const x = i * (barW + gap);

      ctx.fillStyle = isPlayed
        ? isEnhancedMode && cachedGradRef.current
          ? cachedGradRef.current.grad
          : '#a1a1aa'
        : unplayedColor;

      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barW, h, 2);
      ctx.fill();
    }

    const px = progress * rect.width;
    ctx.strokeStyle = isEnhancedMode ? '#a78bfa' : '#e4e4e7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 2);
    ctx.lineTo(px, rect.height - 2);
    ctx.stroke();
  }, []);

  // Poll playhead & meter directly via RAF without triggering 60fps React re-renders
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const eng = engineRef.current;
      if (!eng) return;
      if (!eng.getIsPlaying()) {
        setIsPlaying(false);
        if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
        return;
      }
      const nowTime = eng.getCurrentTime();
      const dur = eng.getDuration() || activeDurationRef.current;
      drawWaveformFrame(dur > 0 ? nowTime / dur : 0);

      if (outputMeterRef.current) {
        outputMeterRef.current.style.width = `${Math.round(eng.getOutputLevel() * 100)}%`;
      }

      // Only trigger React state update when the displayed integer second changes
      const wholeSec = Math.floor(nowTime);
      if (wholeSec !== lastDisplayedSecRef.current) {
        lastDisplayedSecRef.current = wholeSec;
        setCurrentTime(nowTime);
        if (dur > 0 && Math.abs(dur - activeDurationRef.current) > 0.05) {
          activeDurationRef.current = dur;
          setActiveDuration(dur);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, drawWaveformFrame]);

  // Track processing timer & real stage label
  useEffect(() => {
    if (!isEnhancing) {
      setEnhanceElapsed(0);
      setEnhanceStageIdx(0);
      return;
    }
    const timer = window.setInterval(() => {
      setEnhanceElapsed((s) => s + 1);
      setEnhanceStageIdx((idx) => Math.min(ENHANCE_STAGE_HINTS.length - 1, idx + 1));
    }, 1400);
    return () => window.clearInterval(timer);
  }, [isEnhancing]);

  // Track export encoding elapsed seconds
  useEffect(() => {
    if (!isExporting) {
      setExportElapsed(0);
      return;
    }
    const timer = window.setInterval(() => {
      setExportElapsed((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isExporting]);

  // Clean up object URL when export preview changes or unmounts
  useEffect(() => {
    const url = exportPreview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [exportPreview?.url]);

  const scheduleEnhancedWaveform = useCallback(() => {
    if (enhancedPeaksTimerRef.current !== null) {
      window.clearTimeout(enhancedPeaksTimerRef.current);
    }
    const barCount = isLowEndDevice() ? 96 : 140;
    const reqId = ++enhancedPeaksReqIdRef.current;
    enhancedPeaksTimerRef.current = window.setTimeout(() => {
      const eng = engineRef.current;
      if (!eng) return;
      void eng.computeEnhancedPeaks(barCount).then((peaks) => {
        if (enhancedPeaksReqIdRef.current === reqId && peaks.length > 0) {
          setEnhancedPeaks(peaks);
        }
      });
    }, 120);
  }, []);

  // Ensure base64 is generated lazily ONLY when FFmpeg render/export/history actually needs it
  const ensureSourceBase64 = useCallback(async (): Promise<string> => {
    if (sourceBase64Ref.current) return sourceBase64Ref.current;
    const blob = sourceBlobRef.current;
    if (!blob) throw new Error('No audio loaded.');
    const { base64 } = await readFileAsBase64(blob, sourceName || 'audio.wav');
    sourceBase64Ref.current = base64;
    return base64;
  }, [sourceName]);

  const loadSourceBlob = useCallback(
    async (blob: Blob, mimeType: string, label: string, cachedBase64?: string) => {
      setError(null);
      setStatusNotice(null);
      setRenderedMaster(null);
      setMasterPeaks([]);
      setExportPreview(null);
      try {
        const eng = engineRef.current;
        if (!eng) return;
        const decoded = await eng.decodeAudioFromBlob(blob);
        eng.setOriginalBuffer(decoded);
        eng.setMode(comparisonModeRef.current);
        eng.updateParams(params);

        sourceBlobRef.current = blob;
        sourceBase64Ref.current = cachedBase64 || null;
        sourceStampRef.current = `${label}:${blob.size}:${decoded.duration.toFixed(2)}`;
        lastDisplayedSecRef.current = 0;
        activeDurationRef.current = decoded.duration;

        setHasSource(true);
        setSourceMimeType(mimeType);
        setSourceName(label);
        setSourceDuration(decoded.duration);
        setActiveDuration(decoded.duration);
        setCurrentTime(0);
        setIsPlaying(false);

        const barCount = isLowEndDevice() ? 96 : 140;
        setOriginalPeaks(extractWaveformPeaks(decoded, barCount));
        setEnhancedPeaks([]);
        setUsingWorkletGate(eng.isUsingWorkletGate());
        scheduleEnhancedWaveform();

        setStatusNotice(
          `Loaded "${label}" (${formatTimecode(decoded.duration)}). Press Play for instant real-time comparison.`
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? `Could not decode audio: ${err.message}`
            : 'This audio format could not be decoded in your browser. Try MP3, WAV, or M4A.'
        );
      }
    },
    [params, scheduleEnhancedWaveform]
  );

  const handleRecordingComplete = useCallback(
    async (blob: Blob, filename: string) => {
      try {
        const recSecs = recordedSecondsRef.current;
        const inferredMime = blob.type || (filename.endsWith('.wav') ? 'audio/wav' : filename.endsWith('.m4a') ? 'audio/mp4' : filename.endsWith('.ogg') ? 'audio/ogg' : 'audio/webm');
        await loadSourceBlob(blob, inferredMime, `Mic Recording (${formatTimecode(recSecs)})`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to process recording.');
      }
    },
    [loadSourceBlob]
  );

  const {
    isRecording,
    isPaused: isRecPaused,
    seconds,
    level: micLevel,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    discardRecording,
  } = useAudioRecorder({
    onRecordingComplete: handleRecordingComplete,
    onError: (msg) => setError(msg),
  });

  useEffect(() => {
    recordedSecondsRef.current = seconds;
  }, [seconds]);

  // Draw live mic waveform during recording (throttled ~20 Hz by recorder hook)
  useEffect(() => {
    if (!isRecording) {
      liveHistoryRef.current = Array.from({ length: 64 }, () => 0.04);
      return;
    }
    if (!isRecPaused) {
      liveHistoryRef.current.push(Math.max(0.05, Math.min(1, micLevel)));
      if (liveHistoryRef.current.length > 64) {
        liveHistoryRef.current.shift();
      }
    }
    const canvas = liveMicCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const bars = liveHistoryRef.current;
    const gap = 2;
    const barW = Math.max(2, (rect.width - gap * (bars.length - 1)) / bars.length);
    const midY = rect.height / 2;

    if (isRecPaused) {
      ctx.fillStyle = '#71717a';
    } else {
      const grad = ctx.createLinearGradient(0, 4, 0, rect.height - 4);
      grad.addColorStop(0, '#f43f5e');
      grad.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = grad;
    }

    for (let i = 0; i < bars.length; i++) {
      const h = Math.max(3, bars[i] * (rect.height - 6));
      const x = i * (barW + gap);
      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barW, h, 2);
      ctx.fill();
    }
  }, [isRecording, isRecPaused, micLevel]);

  const activePeaks = useMemo(() => {
    if (comparisonMode === 'enhanced') {
      if (renderedMaster && !renderedMaster.dirty && masterPeaks.length > 0) {
        return masterPeaks;
      }
      if (enhancedPeaks.length > 0) {
        return enhancedPeaks;
      }
    }
    return originalPeaks;
  }, [comparisonMode, renderedMaster, masterPeaks, enhancedPeaks, originalPeaks]);

  useEffect(() => {
    activePeaksRef.current = activePeaks;
    activeDurationRef.current = activeDuration;
    comparisonModeRef.current = comparisonMode;
    drawWaveformFrame(activeDuration > 0 ? currentTime / activeDuration : 0);
  }, [activePeaks, activeDuration, comparisonMode, currentTime, drawWaveformFrame]);

  // Recompute real enhanced peaks whenever DSP parameters change
  useEffect(() => {
    if (!hasSource) return;
    scheduleEnhancedWaveform();
  }, [params, hasSource, scheduleEnhancedWaveform]);

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    if (!isSupportedAudioFile(file)) {
      setError('Unsupported format. Please upload MP3, WAV, M4A, AAC, OGG, FLAC, or WebM audio.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Audio file is larger than 20 MB. Please upload a shorter clip or compressed MP3/M4A.');
      return;
    }
    // Decode straight from File without slow base64 conversion!
    const mime = file.type || (file.name.toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : file.name.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : file.name.toLowerCase().endsWith('.ogg') ? 'audio/ogg' : file.name.toLowerCase().endsWith('.flac') ? 'audio/flac' : 'audio/wav');
    await loadSourceBlob(file, mime, file.name);
  };

  const handleLoadFromHistory = async (itemId: string) => {
    const item = historyItems.find((h) => h.id === itemId);
    if (!item) return;
    setError(null);
    try {
      if (item.audioBase64) {
        const mime = item.mimeType || 'audio/wav';
        const blob = base64ToBlob(item.audioBase64, mime);
        await loadSourceBlob(blob, mime, item.title, item.audioBase64);
        return;
      }
      if (item.hasServerAudio) {
        const fetched = await fetchServerAudioAsBase64(
          `/api/history/${encodeURIComponent(item.id)}/audio`,
          {}
        );
        const blob = base64ToBlob(fetched.base64, fetched.mimeType);
        await loadSourceBlob(blob, fetched.mimeType, item.title, fetched.base64);
      }
    } catch {
      setError('Could not load audio from history.');
    }
  };

  const updateParam = <K extends keyof PodcastEnhancementParams>(
    key: K,
    value: PodcastEnhancementParams[K]
  ) => {
    setParams((prev) => {
      const next = { ...prev, [key]: value };
      engineRef.current?.updateParams(next);
      return next;
    });
    setIsDirtyFromPreset(true);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const updateEqBand = (index: number, db: number) => {
    setParams((prev) => {
      const nextBands = [...prev.eqBands];
      nextBands[index] = db;
      const next = { ...prev, eqBands: nextBands };
      engineRef.current?.updateParams(next);
      return next;
    });
    setIsDirtyFromPreset(true);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const customPresetCards = useMemo<PodcastPreset[]>(
    () =>
      customPresets.map((c) => ({
        id: c.id,
        name: c.name,
        tagline: c.description || 'Custom saved preset',
        description: c.description || 'Your permanently saved custom voice settings.',
        icon: 'sliders',
        accent: 'from-violet-500/25 to-emerald-500/15 text-emerald-400',
        badge: 'Custom',
        category: 'custom',
        params: c.params,
      })),
    [customPresets]
  );

  const allPresetCards = useMemo<PodcastPreset[]>(
    () => [...PODCAST_PRESETS, ...customPresetCards],
    [customPresetCards]
  );

  const visiblePresetCards = useMemo<PodcastPreset[]>(() => {
    if (presetTab === 'core') return PODCAST_PRESETS.filter((p) => p.category === 'core');
    if (presetTab === 'studio') return PODCAST_PRESETS.filter((p) => p.category === 'studio');
    if (presetTab === 'custom') return customPresetCards;
    return allPresetCards;
  }, [presetTab, customPresetCards, allPresetCards]);

  const applyPreset = (preset: PodcastPreset) => {
    const next = cloneParams(normalizePodcastParams(preset.params));
    setActivePresetId(preset.id);
    setIsDirtyFromPreset(false);
    setParams(next);
    engineRef.current?.updateParams(next);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
    if (hasSource) {
      setComparisonMode('enhanced');
      engineRef.current?.setMode('enhanced');
    }
  };

  const handlePreviewPreset = async (preset: PodcastPreset) => {
    const eng = engineRef.current;
    if (!eng) return;

    if (previewingPresetId === preset.id && isPlaying) {
      eng.stop();
      setIsPlaying(false);
      setPreviewingPresetId(null);
      setCurrentTime(0);
      lastDisplayedSecRef.current = 0;
      if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
      return;
    }

    const next = cloneParams(normalizePodcastParams(preset.params));
    setActivePresetId(preset.id);
    setIsDirtyFromPreset(false);
    setParams(next);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
    setComparisonMode('enhanced');
    setPreviewingPresetId(preset.id);

    if (hasSource) {
      eng.setMode('enhanced');
      eng.updateParams(next);
      await eng.play(0);
      setIsPlaying(true);
      setActiveDuration(eng.getDuration());
      setUsingWorkletGate(eng.isUsingWorkletGate());
    } else {
      await eng.previewWithTestTone(next);
      setIsPlaying(true);
      setStatusNotice(
        `Previewing "${preset.name}" with a studio vocal test sample. Record or upload your voice anytime to preview your own recording.`
      );
    }
  };

  const persistCustomPresetList = (next: CustomPodcastPresetRecord[]) => {
    setCustomPresets(next);
    saveLocalCustomPresets(next);
  };

  const handleCreateCustomPreset = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanName = newPresetName.trim();
    if (!cleanName) {
      setError('Enter a name for your custom preset.');
      return;
    }
    setError(null);
    setIsSavingPreset(true);
    const cleanDesc = newPresetDesc.trim();
    const snapshot = cloneParams(normalizePodcastParams(params));
    const now = new Date().toISOString();

    let savedRecord: CustomPodcastPresetRecord = {
      id: `podp-local-${Date.now()}`,
      name: cleanName,
      description: cleanDesc,
      params: snapshot,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const res = await fetch('/api/podcast/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          description: cleanDesc,
          params: snapshot,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.preset?.id) {
          savedRecord = {
            id: String(data.preset.id),
            name: String(data.preset.name || cleanName),
            description: String(data.preset.description || cleanDesc),
            params: normalizePodcastParams(data.preset.params || snapshot),
            createdAt: String(data.preset.createdAt || now),
            updatedAt: String(data.preset.updatedAt || now),
          };
        }
      }
    } catch {
      // Fallback kept in localStorage
    } finally {
      setIsSavingPreset(false);
    }

    const next = [savedRecord, ...customPresets.filter((p) => p.id !== savedRecord.id)];
    persistCustomPresetList(next);
    setActivePresetId(savedRecord.id);
    setIsDirtyFromPreset(false);
    setNewPresetName('');
    setNewPresetDesc('');
    setShowCreateForm(false);
    setStatusNotice(`Saved custom preset "${savedRecord.name}" permanently.`);
  };

  const handleDuplicatePreset = async (preset: PodcastPreset) => {
    setError(null);
    const dupName = `${preset.name} Copy`.slice(0, 64);
    const dupDesc = preset.description;
    const snapshot = cloneParams(normalizePodcastParams(preset.params));
    const now = new Date().toISOString();

    let savedRecord: CustomPodcastPresetRecord = {
      id: `podp-local-${Date.now()}`,
      name: dupName,
      description: dupDesc,
      params: snapshot,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const res = await fetch('/api/podcast/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: dupName, description: dupDesc, params: snapshot }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.preset?.id) {
          savedRecord = {
            id: String(data.preset.id),
            name: String(data.preset.name || dupName),
            description: String(data.preset.description || dupDesc),
            params: normalizePodcastParams(data.preset.params || snapshot),
            createdAt: String(data.preset.createdAt || now),
            updatedAt: String(data.preset.updatedAt || now),
          };
        }
      }
    } catch {
      // Saved locally
    }

    persistCustomPresetList([savedRecord, ...customPresets]);
    setActivePresetId(savedRecord.id);
    setIsDirtyFromPreset(false);
    setPresetTab((t) => (t === 'core' || t === 'studio' ? 'all' : t));
    setStatusNotice(`Duplicated "${preset.name}" into custom preset "${dupName}".`);
  };

  const handleStartRename = (preset: PodcastPreset) => {
    setEditingPresetId(preset.id);
    setEditingPresetName(preset.name);
    setEditingPresetDesc(preset.description || '');
    setConfirmDeleteId(null);
  };

  const handleSaveRename = async () => {
    if (!editingPresetId) return;
    const cleanName = editingPresetName.trim();
    if (!cleanName) {
      setError('Preset name cannot be empty.');
      return;
    }
    const cleanDesc = editingPresetDesc.trim();
    const now = new Date().toISOString();

    try {
      await fetch(`/api/podcast/presets/${encodeURIComponent(editingPresetId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, description: cleanDesc }),
      });
    } catch {
      // LocalStorage still updated
    }

    const next = customPresets.map((p) =>
      p.id === editingPresetId
        ? { ...p, name: cleanName, description: cleanDesc, updatedAt: now }
        : p
    );
    persistCustomPresetList(next);
    setEditingPresetId(null);
    setStatusNotice(`Renamed preset to "${cleanName}".`);
  };

  const handleUpdateCustomPresetParams = async (presetId: string) => {
    const target = customPresets.find((p) => p.id === presetId);
    if (!target) return;
    const snapshot = cloneParams(normalizePodcastParams(params));
    const now = new Date().toISOString();

    try {
      await fetch(`/api/podcast/presets/${encodeURIComponent(presetId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ params: snapshot }),
      });
    } catch {
      // LocalStorage still updated
    }

    const next = customPresets.map((p) =>
      p.id === presetId ? { ...p, params: snapshot, updatedAt: now } : p
    );
    persistCustomPresetList(next);
    setIsDirtyFromPreset(false);
    setStatusNotice(`Updated "${target.name}" with your current settings.`);
  };

  const handleDeleteCustomPreset = async (presetId: string) => {
    const target = customPresets.find((p) => p.id === presetId);
    try {
      await fetch(`/api/podcast/presets/${encodeURIComponent(presetId)}`, {
        method: 'DELETE',
      });
    } catch {
      // LocalStorage updated regardless
    }
    const next = customPresets.filter((p) => p.id !== presetId);
    persistCustomPresetList(next);
    setConfirmDeleteId(null);
    if (activePresetId === presetId) {
      applyPreset(PODCAST_PRESETS[0]);
    }
    if (target) setStatusNotice(`Deleted custom preset "${target.name}".`);
  };

  const handleResetActivePreset = () => {
    const builtIn = PODCAST_PRESETS.find((p) => p.id === activePresetId);
    const customMatch = customPresets.find((p) => p.id === activePresetId);
    if (builtIn) {
      const next = cloneParams(builtIn.params);
      setParams(next);
      setIsDirtyFromPreset(false);
      engineRef.current?.updateParams(next);
      setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
      setStatusNotice(`Reset "${builtIn.name}" back to factory defaults.`);
      return;
    }
    if (customMatch) {
      const next = cloneParams(normalizePodcastParams(customMatch.params));
      setParams(next);
      setIsDirtyFromPreset(false);
      engineRef.current?.updateParams(next);
      setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
      setStatusNotice(`Reverted unsaved edits on "${customMatch.name}".`);
      return;
    }
    handleResetAll();
  };

  const handleResetAll = () => {
    const next = cloneParams(DEFAULT_PODCAST_PARAMS);
    setActivePresetId('natural-voice');
    setIsDirtyFromPreset(true);
    setParams(next);
    engineRef.current?.updateParams(next);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const handleResetEq = () => {
    setParams((prev) => {
      const next = { ...prev, eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      engineRef.current?.updateParams(next);
      return next;
    });
    setIsDirtyFromPreset(true);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const handleSwitchMode = (mode: ComparisonMode) => {
    comparisonModeRef.current = mode;
    setComparisonMode(mode);
    engineRef.current?.setMode(mode);
    const eng = engineRef.current;
    if (eng) {
      const dur = eng.getDuration();
      const nowTime = eng.getCurrentTime();
      activeDurationRef.current = dur;
      drawWaveformFrame(dur > 0 ? nowTime / dur : 0);
    }
  };

  const handleTogglePlay = async () => {
    const eng = engineRef.current;
    if (!eng || !hasSource) return;
    if (isPlaying) {
      eng.pause();
      setIsPlaying(false);
      setPreviewingPresetId(null);
      if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
      setCurrentTime(eng.getCurrentTime());
    } else {
      await eng.play();
      setIsPlaying(true);
      setActiveDuration(eng.getDuration());
      setUsingWorkletGate(eng.isUsingWorkletGate());
    }
  };

  const handleStop = () => {
    engineRef.current?.stop();
    setIsPlaying(false);
    setPreviewingPresetId(null);
    lastDisplayedSecRef.current = 0;
    setCurrentTime(0);
    if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
    drawWaveformFrame(0);
  };

  const seekFromClientX = (clientX: number) => {
    const canvas = waveformCanvasRef.current;
    const eng = engineRef.current;
    const dur = activeDurationRef.current;
    if (!canvas || !eng || dur <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = ratio * dur;
    eng.seek(target);
    lastDisplayedSecRef.current = Math.floor(target);
    setCurrentTime(target);
    drawWaveformFrame(ratio);
  };

  const handleEnhanceMaster = async () => {
    if (!hasSource || isEnhancing) return;
    setError(null);
    setStatusNotice(null);
    setIsEnhancing(true);
    try {
      const audioBase64 = await ensureSourceBase64();
      const res = await fetch('/api/podcast/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: sourceMimeType,
          settings: params,
          outputFormat: 'wav24',
          bitrate: exportBitrate,
          sampleRate: exportSampleRate,
          channels: 'stereo',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Enhancement processing failed.');
      }

      const eng = engineRef.current;
      if (eng && data.audioBase64) {
        const masterBuf = await eng.decodeAudioFromBase64(
          data.audioBase64,
          data.mimeType || 'audio/wav'
        );
        eng.setRenderedMasterBuffer(masterBuf);
        eng.setMode('enhanced');
        comparisonModeRef.current = 'enhanced';
        setComparisonMode('enhanced');
        setMasterPeaks(extractWaveformPeaks(masterBuf, isLowEndDevice() ? 96 : 140));
        setActiveDuration(masterBuf.duration);
        setCurrentTime(eng.getCurrentTime());
      }

      setRenderedMaster({
        base64: data.audioBase64,
        mimeType: data.mimeType || 'audio/wav',
        ext: data.ext || '.wav',
        durationSeconds: Number(data.durationSeconds) || sourceDuration,
        appliedStages: Array.isArray(data.appliedStages) ? data.appliedStages : [],
        sizeBytes: Number(data.sizeBytes) || 0,
        dirty: false,
      });
      setStatusNotice(
        'Studio master rendered! Toggle Original (A) and Enhanced (B) to compare instantly.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not render enhanced audio.');
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleSaveMasterToHistory = async () => {
    if (!hasSource) return;
    try {
      const activeBase64 =
        renderedMaster && !renderedMaster.dirty
          ? renderedMaster.base64
          : await ensureSourceBase64();
      const presetName =
        allPresetCards.find((p) => p.id === activePresetId)?.name || 'Custom Studio Mix';
      const item: GeneratedAudioItem = {
        id: `pod-${Date.now()}`,
        mode: 'podcast',
        title: `${sourceName || 'Podcast Recording'} · ${presetName}`,
        text: `Enhanced with ${presetName} (${renderedMaster?.appliedStages.slice(0, 5).join(', ') || 'Studio DSP'})`,
        voiceId: 'podcast-studio',
        voiceName: presetName,
        model: 'ffmpeg-studio-dsp',
        style: presetName,
        characterCount: 0,
        durationSeconds: renderedMaster?.durationSeconds || sourceDuration,
        createdAt: new Date().toISOString(),
        audioBase64: activeBase64,
        mimeType: renderedMaster?.mimeType || sourceMimeType,
      };
      onSaveToHistory(item);
      setSavedNotice('Saved to History & loaded in player!');
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to history.');
    }
  };

  const currentExportCacheKey = useMemo(() => {
    const canUseRendered =
      Boolean(renderedMaster) && !renderedMaster!.dirty && comparisonMode === 'enhanced';
    const masterStamp = canUseRendered ? `m:${renderedMaster!.sizeBytes}` : 'live';
    return [
      sourceStampRef.current,
      masterStamp,
      comparisonMode,
      exportFormat,
      exportBitrate,
      exportSampleRate,
      exportChannels,
      comparisonMode === 'enhanced' && !canUseRendered ? JSON.stringify(params) : 'flat',
    ].join('|');
  }, [
    renderedMaster,
    comparisonMode,
    exportFormat,
    exportBitrate,
    exportSampleRate,
    exportChannels,
    params,
  ]);

  const activeExportPreview =
    exportPreview && exportPreview.cacheKey === currentExportCacheKey ? exportPreview : null;

  const encodeCurrentExport = async () => {
    const canUseRendered =
      Boolean(renderedMaster) && !renderedMaster!.dirty && comparisonMode === 'enhanced';
    const applyEffects = comparisonMode === 'enhanced' && !canUseRendered;
    const base64Input = canUseRendered ? renderedMaster!.base64 : await ensureSourceBase64();

    const payload = {
      audioBase64: base64Input,
      mimeType: canUseRendered ? renderedMaster!.mimeType : sourceMimeType,
      outputFormat: exportFormat,
      bitrate: exportBitrate,
      sampleRate: exportSampleRate,
      channels: exportChannels,
      applyEffects,
      settings: applyEffects ? params : undefined,
    };

    const res = await fetch('/api/podcast/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not export audio.');
    }

    const presetSlug = (
      allPresetCards.find((p) => p.id === activePresetId)?.name || 'custom'
    )
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');
    const modeSlug = comparisonMode === 'original' ? 'original' : presetSlug;
    const extMap: Record<PodcastExportFormat, string> = {
      mp3: '.mp3',
      wav: '.wav',
      wav24: '.wav',
      flac: '.flac',
      aac: '.m4a',
      ogg: '.ogg',
    };
    const ext = String(data.ext || extMap[exportFormat] || '.mp3');
    const qualityTag =
      exportFormat === 'wav24'
        ? '24bit-'
        : selectedFormatMeta.lossy
          ? `${data.effectiveBitrate || exportBitrate}k-`
          : '';
    const filename = `cadence-${modeSlug}-${qualityTag}${Date.now()}${ext}`;
    const mimeType = String(data.mimeType || 'audio/mpeg');
    const blob = base64ToBlob(data.audioBase64, mimeType);
    const url = URL.createObjectURL(blob);

    const preview = {
      url,
      base64: String(data.audioBase64),
      mimeType,
      filename,
      sizeBytes: Number(data.sizeBytes) || blob.size,
      durationSeconds: Number(data.durationSeconds) || activeDuration || sourceDuration,
      effectiveSampleRate: Number(data.effectiveSampleRate) || exportSampleRate,
      effectiveBitrate:
        typeof data.effectiveBitrate === 'number' ? data.effectiveBitrate : null,
      effectiveChannels:
        Number(data.effectiveChannels) || (exportChannels === 'mono' ? 1 : 2),
      note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : undefined,
      cacheKey: currentExportCacheKey,
    };
    setExportPreview(preview);
    return preview;
  };

  const handlePreviewExport = async () => {
    if (!hasSource || isExporting) return;
    setError(null);
    setIsExporting('preview');
    try {
      const encoded = await encodeCurrentExport();
      const chLabel = encoded.effectiveChannels === 1 ? 'Mono' : 'Stereo';
      const srLabel = `${(encoded.effectiveSampleRate / 1000).toFixed(encoded.effectiveSampleRate === 44100 ? 1 : 0)} kHz`;
      const brLabel = encoded.effectiveBitrate ? ` · ${encoded.effectiveBitrate} kbps` : '';
      setStatusNotice(
        `Preview ready: ${encoded.filename} (${formatBytes(encoded.sizeBytes)} · ${srLabel} · ${chLabel}${brLabel}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview encoding failed.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleExport = async (preferShare: boolean) => {
    if (!hasSource || isExporting) return;
    setError(null);
    setIsExporting(preferShare ? 'share' : 'download');
    try {
      const encoded = activeExportPreview || (await encodeCurrentExport());
      const outcome = await shareOrDownloadAudio({
        audioBase64: encoded.base64,
        mimeType: encoded.mimeType,
        filename: encoded.filename,
        preferShare,
      });

      setStatusNotice(
        outcome === 'shared'
          ? `Ready to share ${encoded.filename} (${formatBytes(encoded.sizeBytes)}).`
          : `Downloaded ${encoded.filename} (${formatBytes(encoded.sizeBytes)}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleClearAudio = () => {
    engineRef.current?.setOriginalBuffer(null);
    sourceBlobRef.current = null;
    sourceBase64Ref.current = null;
    sourceStampRef.current = 'none';
    lastDisplayedSecRef.current = 0;
    activeDurationRef.current = 0;
    setHasSource(false);
    setSourceName('');
    setSourceDuration(0);
    setActiveDuration(0);
    setCurrentTime(0);
    setIsPlaying(false);
    setOriginalPeaks([]);
    setEnhancedPeaks([]);
    setMasterPeaks([]);
    setRenderedMaster(null);
    setExportPreview(null);
    setStatusNotice(null);
    setError(null);
    if (outputMeterRef.current) outputMeterRef.current.style.width = '0%';
  };

  const selectedFormatMeta = FORMAT_OPTIONS.find((f) => f.id === exportFormat) || FORMAT_OPTIONS[0];
  const supports96kHz = exportFormat !== 'mp3' && exportFormat !== 'ogg';
  const availableSampleRates = supports96kHz
    ? SAMPLE_RATE_OPTIONS
    : SAMPLE_RATE_OPTIONS.filter((opt) => opt.value !== 96000);
  const availableBitrates = BITRATE_OPTIONS.filter((opt) => {
    if (exportFormat === 'aac' && exportChannels === 'mono') return opt.value <= 256;
    if (exportFormat === 'ogg' && exportChannels === 'mono') return opt.value <= 192;
    return true;
  });

  const handleSelectExportFormat = (nextFormat: PodcastExportFormat) => {
    setExportFormat(nextFormat);
    if ((nextFormat === 'mp3' || nextFormat === 'ogg') && exportSampleRate === 96000) {
      setExportSampleRate(48000);
    }
    if (nextFormat === 'aac' && exportChannels === 'mono' && exportBitrate > 256) {
      setExportBitrate(256);
    } else if (nextFormat === 'ogg' && exportChannels === 'mono' && exportBitrate > 192) {
      setExportBitrate(192);
    }
  };

  const handleSelectExportChannels = (nextChannels: PodcastChannels) => {
    setExportChannels(nextChannels);
    if (nextChannels === 'mono') {
      if (exportFormat === 'aac' && exportBitrate > 256) {
        setExportBitrate(256);
      } else if (exportFormat === 'ogg' && exportBitrate > 192) {
        setExportBitrate(192);
      }
    }
  };

  const estimatedSizeBytes = estimateExportBytes({
    durationSec: activeDuration || sourceDuration,
    format: exportFormat,
    bitrate: exportBitrate,
    sampleRate: exportSampleRate,
    stereo: exportChannels === 'stereo',
  });

  const activePreset = allPresetCards.find((p) => p.id === activePresetId);
  const activeCustomPreset = customPresets.find((p) => p.id === activePresetId);
  const playableHistory = historyItems.filter((h) => h.audioBase64 || h.hasServerAudio);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 pb-12">
        {/* Studio Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800/90">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-violet-600 dark:text-violet-400">
              <Headphones className="w-3.5 h-3.5" />
              <span>Voice Editing & Enhancement Studio</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
              Podcast Studio
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              Record or upload audio, apply one-click broadcast enhancement, dial in real-time voice parameters & 10-band EQ, compare A/B, and export MP3 (64–320 kbps), WAV, 24-bit WAV, FLAC, AAC, or OGG.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {hasSource && (
              <span className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                {comparisonMode === 'original'
                  ? 'Bypass · Original A'
                  : renderedMaster && !renderedMaster.dirty
                    ? 'FFmpeg Studio Master'
                    : usingWorkletGate
                      ? 'Live Web Audio + Worklet Gate'
                      : 'Live Web Audio DSP'}
              </span>
            )}
            <button
              type="button"
              onClick={handleResetAll}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Controls</span>
            </button>
          </div>
        </header>

        {/* Alerts */}
        {error && (
          <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 text-xs text-red-700 dark:text-red-300 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {statusNotice && !error && (
          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* 1. Voice Recording & Upload */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            void handleFileSelected(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
            isDraggingFile
              ? 'border-violet-500 bg-violet-500/10'
              : 'border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-zinc-900/40'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={AUDIO_FILE_ACCEPT}
            onChange={(e) => {
              void handleFileSelected(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <FileAudio className="w-4 h-4 text-violet-500 shrink-0" />
                <h2 className="font-display text-sm font-semibold text-zinc-950 dark:text-white truncate">
                  {sourceName || 'Record or Upload Your Voice'}
                </h2>
                {sourceDuration > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                    {formatTimecode(sourceDuration)}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Supports MP3, WAV, M4A, AAC, OGG, FLAC & WebM up to 20 MB, or drag & drop right here.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isRecording ? (
                <>
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{hasSource ? 'Re-Record' : 'Record Voice'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{hasSource ? 'Replace File' : 'Upload Audio'}</span>
                  </button>

                  {playableHistory.length > 0 && (
                    <select
                      aria-label="Load audio from history"
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleLoadFromHistory(e.target.value);
                          e.target.value = '';
                        }
                      }}
                      className="h-9 max-w-[190px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="" disabled>
                        Load from History...
                      </option>
                      {playableHistory.slice(0, 12).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.voiceName} · {item.title.slice(0, 24)}
                        </option>
                      ))}
                    </select>
                  )}

                  {hasSource && (
                    <button
                      type="button"
                      onClick={handleClearAudio}
                      title="Remove audio"
                      aria-label="Remove loaded audio"
                      className="h-9 w-9 rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-red-500 hover:border-red-300 dark:hover:border-red-900/70 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={isRecPaused ? resumeRecording : pauseRecording}
                    className="h-9 px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-1.5"
                  >
                    {isRecPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="h-9 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop & Use</span>
                  </button>
                  <button
                    type="button"
                    onClick={discardRecording}
                    className="h-9 px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Microphone Monitoring Waveform */}
          {isRecording && (
            <div className="mt-4 pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isRecPaused ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                    }`}
                  />
                  <span>{isRecPaused ? 'Recording paused' : 'Live microphone input'}</span>
                </span>
                <span className="font-mono tabular-nums text-rose-500 font-semibold">
                  {formatTimecode(seconds)}
                </span>
              </div>
              <canvas
                ref={liveMicCanvasRef}
                className="w-full h-14 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
              <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
            </div>
          )}
        </section>

        {/* 2. Waveform Timeline, Transport & Instant A/B Comparison */}
        {hasSource && (
          <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-[#0d0d14] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* A/B Instant Comparison Switch */}
              <div className="inline-flex p-1 rounded-xl bg-zinc-200/80 dark:bg-zinc-900 border border-zinc-300/60 dark:border-zinc-800 self-start">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('original')}
                  className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                    comparisonMode === 'original'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  Original Voice (A)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode('enhanced')}
                  className={`h-8 px-3.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap inline-flex items-center gap-1.5 ${
                    comparisonMode === 'enhanced'
                      ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Enhanced Voice (B)</span>
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                <span>{formatTimecode(currentTime)}</span>
                <span>/</span>
                <span>{formatTimecode(activeDuration)}</span>
                <span className="px-2 py-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-300">
                  {params.speed.toFixed(2)}x
                </span>
              </div>
            </div>

            {/* Interactive Seeking Waveform Canvas */}
            <div className="relative rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-2">
              <canvas
                ref={waveformCanvasRef}
                role="slider"
                aria-label="Audio waveform timeline seek"
                aria-valuemin={0}
                aria-valuemax={Math.round(activeDuration)}
                aria-valuenow={Math.round(currentTime)}
                onPointerDown={(e) => {
                  isSeekingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (isSeekingRef.current) seekFromClientX(e.clientX);
                }}
                onPointerUp={() => {
                  isSeekingRef.current = false;
                }}
                className="w-full h-24 sm:h-28 cursor-pointer touch-none block"
              />
            </div>

            {/* Transport Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTogglePlay()}
                  className="h-10 px-5 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 text-xs font-semibold inline-flex items-center gap-2 transition-opacity"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>Play</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label="Stop playback"
                  className="h-10 w-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>

                {/* Real-time output level bar (updated straight on DOM inside RAF loop) */}
                <div className="hidden sm:flex items-center gap-2 pl-2">
                  <div className="w-24 h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      ref={outputMeterRef}
                      className="h-full w-0 bg-gradient-to-r from-violet-500 to-blue-500 transition-[width] duration-75"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 min-w-[160px]">
                <Volume2 className="w-4 h-4 text-zinc-500 shrink-0" />
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={masterVolume}
                  aria-label="Monitor volume"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setMasterVolume(v);
                    engineRef.current?.setMasterVolume(v);
                  }}
                  className="w-28 h-1.5 accent-violet-600 cursor-pointer"
                />
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-9 text-right">
                  {Math.round(masterVolume * 100)}%
                </span>
              </div>
            </div>
          </section>
        )}

        {/* 3. Professional Voice Presets & Custom Preset System */}
        <section className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                  Professional Voice Presets
                </h2>
                {activePreset && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-700 dark:text-violet-300">
                    Active: {activePreset.name}
                    {isDirtyFromPreset ? ' (edited)' : ''}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {activePreset
                  ? activePreset.description
                  : 'Select a one-click preset or click Preview on any card to hear it live.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {activeCustomPreset && isDirtyFromPreset && (
                <button
                  type="button"
                  onClick={() => void handleUpdateCustomPresetParams(activeCustomPreset.id)}
                  className="h-9 px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Update "{activeCustomPreset.name}"</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleResetActivePreset}
                className="h-9 px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Preset</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm((v) => !v);
                  setEditingPresetId(null);
                }}
                className="h-9 px-3.5 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save Custom Preset</span>
              </button>
            </div>
          </div>

          {/* Save New Custom Preset Form */}
          {showCreateForm && (
            <form
              onSubmit={(e) => void handleCreateCustomPreset(e)}
              className="p-4 rounded-2xl border border-violet-500/40 bg-violet-500/5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              <div className="sm:col-span-4 space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  Preset Name
                </label>
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  maxLength={64}
                  placeholder="e.g. My Morning Podcast"
                  className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>
              <div className="sm:col-span-5 space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  Short Description (optional)
                </label>
                <input
                  type="text"
                  value={newPresetDesc}
                  onChange={(e) => setNewPresetDesc(e.target.value)}
                  maxLength={200}
                  placeholder="Warm lows, crisp voice, noise gate on"
                  className="w-full h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>
              <div className="sm:col-span-3 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSavingPreset}
                  className="flex-1 h-9 px-3 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isSavingPreset ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Save Preset</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  aria-label="Cancel creating preset"
                  className="h-9 w-9 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All Presets (${allPresetCards.length})` },
                { id: 'core', label: 'Core Voice (12)' },
                { id: 'studio', label: 'Studio Extras (3)' },
                { id: 'custom', label: `My Custom (${customPresets.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPresetTab(tab.id)}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                  presetTab === tab.id
                    ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white'
                    : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white border border-zinc-200 dark:border-zinc-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {presetTab === 'custom' && customPresetCards.length === 0 ? (
            <div className="p-6 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 text-center space-y-2">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                No custom presets saved yet. Tune your sliders or duplicate any built-in preset to build your personal voice rack.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="h-8 px-3.5 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create First Preset</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {visiblePresetCards.map((preset) => {
                const selected = activePresetId === preset.id;
                const isCustom = preset.category === 'custom';
                const isPreviewingThis = previewingPresetId === preset.id && isPlaying;
                const isEditingThis = editingPresetId === preset.id;
                const isConfirmDelete = confirmDeleteId === preset.id;

                return (
                  <div
                    key={preset.id}
                    className={`rounded-2xl border p-3.5 transition-all flex flex-col gap-3 ${
                      selected
                        ? 'border-violet-500 bg-gradient-to-br from-violet-600/15 via-violet-500/5 to-blue-600/10 ring-1 ring-violet-500/40 shadow-sm'
                        : 'border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/45 hover:border-violet-400/60 dark:hover:border-violet-500/50'
                    }`}
                  >
                    {isEditingThis ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editingPresetName}
                          onChange={(e) => setEditingPresetName(e.target.value)}
                          maxLength={64}
                          aria-label="Rename preset"
                          className="w-full h-8 px-2.5 rounded-lg border border-violet-500 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editingPresetDesc}
                          onChange={(e) => setEditingPresetDesc(e.target.value)}
                          maxLength={200}
                          placeholder="Optional description"
                          aria-label="Preset description"
                          className="w-full h-8 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px] text-zinc-800 dark:text-zinc-200 focus:outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSaveRename()}
                            className="flex-1 h-7 rounded-lg bg-violet-600 text-white text-[11px] font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPresetId(null)}
                            className="h-7 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] text-zinc-600 dark:text-zinc-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className="text-left flex items-start gap-2.5 group"
                        >
                          <span
                            className={`w-9 h-9 rounded-xl bg-gradient-to-br ${preset.accent} flex items-center justify-center shrink-0 transition-transform group-hover:scale-105`}
                          >
                            {renderPresetIcon(preset.icon)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-xs font-display font-semibold text-zinc-950 dark:text-white truncate">
                                {preset.name}
                              </span>
                              {preset.badge && (
                                <span
                                  className={`text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-md shrink-0 ${
                                    isCustom
                                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-violet-600 text-white'
                                  }`}
                                >
                                  {preset.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug line-clamp-2">
                              {preset.tagline}
                            </p>
                          </div>
                        </button>

                        {/* Preset Card Actions: Preview + Duplicate + Custom CRUD */}
                        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-zinc-200/70 dark:border-zinc-800/80">
                          <button
                            type="button"
                            onClick={() => void handlePreviewPreset(preset)}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                              isPreviewingThis
                                ? 'bg-rose-600 text-white'
                                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 hover:bg-violet-600 hover:text-white'
                            }`}
                          >
                            {isPreviewingThis ? (
                              <>
                                <Square className="w-2.5 h-2.5 fill-current" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-2.5 h-2.5 fill-current" />
                                <span>Preview</span>
                              </>
                            )}
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDuplicatePreset(preset)}
                              title="Duplicate preset"
                              aria-label={`Duplicate ${preset.name}`}
                              className="h-7 w-7 rounded-lg text-zinc-500 hover:text-violet-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {isCustom && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStartRename(preset)}
                                  title="Rename preset"
                                  aria-label={`Rename ${preset.name}`}
                                  className="h-7 w-7 rounded-lg text-zinc-500 hover:text-blue-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {isConfirmDelete ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCustomPreset(preset.id)}
                                    className="h-7 px-2 rounded-lg bg-red-600 text-white text-[10px] font-semibold"
                                  >
                                    Delete?
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(preset.id)}
                                    title="Delete preset"
                                    aria-label={`Delete ${preset.name}`}
                                    className="h-7 w-7 rounded-lg text-zinc-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Primary Real FFmpeg Render CTA */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              type="button"
              onClick={() => void handleEnhanceMaster()}
              disabled={!hasSource || isEnhancing}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white font-display font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
            >
              {isEnhancing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Rendering Studio Master ({enhanceElapsed}s)...</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4" />
                  <span>
                    {renderedMaster && !renderedMaster.dirty
                      ? 'Re-Render Studio Master'
                      : 'Enhance & Render Studio Master'}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSaveMasterToHistory}
              disabled={!hasSource}
              className="h-11 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <BookmarkPlus className="w-4 h-4" />
              <span>Save to History</span>
            </button>

            {savedNotice && (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                {savedNotice}
              </span>
            )}
          </div>

          {isEnhancing && (
            <div className="p-3 rounded-xl border border-violet-500/30 bg-violet-500/5 text-xs text-violet-700 dark:text-violet-300 flex items-center gap-2.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{ENHANCE_STAGE_HINTS[enhanceStageIdx]}</span>
            </div>
          )}

          {renderedMaster && !isEnhancing && (
            <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-zinc-700 dark:text-zinc-200 mr-1">
                {renderedMaster.dirty ? 'Previewing live edits (re-render to update master):' : 'Applied FFmpeg stages:'}
              </span>
              {renderedMaster.appliedStages.map((stage) => (
                <span
                  key={stage}
                  className="px-2 py-0.5 rounded-md bg-violet-500/10 border border-violet-500/20 text-violet-700 dark:text-violet-300"
                >
                  {stage}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* 4. Advanced Voice Editing Controls (Knobs + All 15 Precision Sliders) */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/60 dark:bg-zinc-900/35 p-4 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-violet-500" />
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Advanced Voice Editing Controls
              </h2>
            </div>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Drag knobs up/down or double-click to reset · All controls run live in Web Audio API
            </span>
          </div>

          {/* Quick Studio Rotary Knobs */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/90 bg-white dark:bg-zinc-950/60">
            <StudioKnob
              label="Audio Gain"
              value={params.gainDb}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              displayValue={`${params.gainDb > 0 ? '+' : ''}${params.gainDb} dB`}
              onChange={(v) => updateParam('gainDb', v)}
            />
            <StudioKnob
              label="Bass"
              value={params.bass}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              displayValue={`${params.bass > 0 ? '+' : ''}${params.bass} dB`}
              onChange={(v) => updateParam('bass', v)}
            />
            <StudioKnob
              label="Treble"
              value={params.treble}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              displayValue={`${params.treble > 0 ? '+' : ''}${params.treble} dB`}
              onChange={(v) => updateParam('treble', v)}
            />
            <StudioKnob
              label="Clarity"
              value={params.vocalClarity}
              min={0}
              max={100}
              defaultValue={0}
              displayValue={`${params.vocalClarity}%`}
              onChange={(v) => updateParam('vocalClarity', v)}
            />
            <StudioKnob
              label="Compressor"
              value={params.compression}
              min={0}
              max={100}
              defaultValue={0}
              displayValue={`${params.compression}%`}
              onChange={(v) => updateParam('compression', v)}
            />
            <StudioKnob
              label="Reverb"
              value={params.reverb}
              min={0}
              max={100}
              defaultValue={0}
              displayValue={`${params.reverb}%`}
              onChange={(v) => updateParam('reverb', v)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
            <SliderControl
              label="Pitch Control"
              value={params.pitchShift}
              min={-12}
              max={12}
              step={0.5}
              displayValue={`${params.pitchShift > 0 ? '+' : ''}${params.pitchShift} st`}
              onChange={(v) => updateParam('pitchShift', v)}
            />
            <SliderControl
              label="Audio Gain"
              value={params.gainDb}
              min={-12}
              max={12}
              step={0.5}
              displayValue={`${params.gainDb > 0 ? '+' : ''}${params.gainDb} dB`}
              onChange={(v) => updateParam('gainDb', v)}
            />
            <SliderControl
              label="Bass"
              value={params.bass}
              min={-12}
              max={12}
              step={0.5}
              displayValue={`${params.bass > 0 ? '+' : ''}${params.bass} dB`}
              onChange={(v) => updateParam('bass', v)}
            />
            <SliderControl
              label="Treble"
              value={params.treble}
              min={-12}
              max={12}
              step={0.5}
              displayValue={`${params.treble > 0 ? '+' : ''}${params.treble} dB`}
              onChange={(v) => updateParam('treble', v)}
            />
            <SliderControl
              label="Vocal Clarity"
              value={params.vocalClarity}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('vocalClarity', v)}
            />
            <SliderControl
              label="Noise Reduction"
              value={params.noiseReduction}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('noiseReduction', v)}
            />
            <SliderControl
              label="Vocal Presence"
              value={params.vocalPresence}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('vocalPresence', v)}
            />
            <SliderControl
              label="Brightness"
              value={params.brightness}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('brightness', v)}
            />
            <SliderControl
              label="Warmth"
              value={params.warmth}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('warmth', v)}
            />
            <SliderControl
              label="De-Esser"
              value={params.deEsser}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('deEsser', v)}
            />
            <SliderControl
              label="Compression"
              value={params.compression}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('compression', v)}
            />
            <SliderControl
              label="Reverb"
              value={params.reverb}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('reverb', v)}
            />
            <SliderControl
              label="Echo"
              value={params.echo}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('echo', v)}
            />
            <SliderControl
              label="Volume"
              value={params.volume}
              min={0}
              max={200}
              unit="%"
              onChange={(v) => updateParam('volume', v)}
            />
            <SliderControl
              label="Speed"
              value={params.speed}
              min={0.5}
              max={2}
              step={0.05}
              displayValue={`${params.speed.toFixed(2)}x`}
              onChange={(v) => updateParam('speed', v)}
            />
          </div>
        </section>

        {/* 5. Professional Audio Effects & Customizable 10-Band EQ */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/60 dark:bg-zinc-900/35 p-4 sm:p-6 space-y-6">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Pro Effects Rack & 10-Band Equalizer
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Real-time Web Audio DSP + lossless FFmpeg mastering (spectral denoise, non-local means ambience reduction, formant-preserving pitch, EBU R128 loudness).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <EffectToggle
              label="Background Noise Removal"
              description="Adaptive ambience & constant hum removal"
              checked={params.backgroundNoiseRemoval}
              onChange={(v) => updateParam('backgroundNoiseRemoval', v)}
            />
            <EffectToggle
              label="Echo Removal"
              description="Reduces room reflections & boxy echo"
              checked={params.echoRemoval}
              onChange={(v) => updateParam('echoRemoval', v)}
            />
            <EffectToggle
              label="Auto Volume Balancing"
              description="Dynamic leveling across quiet & loud parts"
              checked={params.autoVolumeBalance}
              onChange={(v) => updateParam('autoVolumeBalance', v)}
            />
            <EffectToggle
              label="Noise Gate"
              description="Silences hiss between sentences"
              checked={params.noiseGate}
              onChange={(v) => updateParam('noiseGate', v)}
            />
            <EffectToggle
              label="Limiter"
              description="True-peak clipping protection"
              checked={params.limiter}
              onChange={(v) => updateParam('limiter', v)}
            />
            <EffectToggle
              label="Auto Normalize"
              description="EBU R128 -16 LUFS loudness target"
              checked={params.autoNormalize}
              onChange={(v) => updateParam('autoNormalize', v)}
            />
            <EffectToggle
              label="Breath Reduction"
              description="Softens loud inhales & gaps"
              checked={params.breathReduction}
              onChange={(v) => updateParam('breathReduction', v)}
            />
            <EffectToggle
              label="De-Click Cleanup"
              description="Removes pops & mouth clicks"
              checked={params.deClick}
              onChange={(v) => updateParam('deClick', v)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
            <SliderControl
              label="High-Pass Filter"
              value={params.highPassHz}
              min={20}
              max={600}
              step={5}
              displayValue={`${params.highPassHz} Hz`}
              onChange={(v) => updateParam('highPassHz', v)}
            />
            <SliderControl
              label="Low-Pass Filter"
              value={params.lowPassHz}
              min={2000}
              max={20000}
              step={200}
              displayValue={params.lowPassHz >= 1000 ? `${(params.lowPassHz / 1000).toFixed(1)} kHz` : `${params.lowPassHz} Hz`}
              onChange={(v) => updateParam('lowPassHz', v)}
            />
            <SliderControl
              label="Stereo Width"
              value={params.stereoEnhancement}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => updateParam('stereoEnhancement', v)}
            />
          </div>

          {/* 10-Band Graphic Equalizer */}
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                10-Band Graphic EQ (-12 to +12 dB)
              </h3>
              <button
                type="button"
                onClick={handleResetEq}
                className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
              >
                Flatten EQ
              </button>
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 sm:gap-3">
              {EQ_BAND_LABELS.map((freqLabel, idx) => {
                const db = params.eqBands[idx] ?? 0;
                return (
                  <div
                    key={freqLabel}
                    className="flex flex-col items-center gap-2 p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/70"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-violet-600 dark:text-violet-400">
                      {db > 0 ? `+${db}` : db}
                    </span>
                    <div className="h-28 flex items-center justify-center">
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={db}
                        aria-label={`EQ band ${freqLabel} Hz`}
                        onChange={(e) => updateEqBand(idx, Number(e.target.value))}
                        className="w-24 -rotate-90 accent-violet-600 cursor-pointer"
                      />
                    </div>
                    <span className="text-[10px] font-mono font-semibold text-zinc-500 dark:text-zinc-400">
                      {freqLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 6. Advanced Export, Preview & Download */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-[#0d0d14] p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Export & Download
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {comparisonMode === 'original'
                  ? 'Exporting Original Voice (A) with clipping protection. Switch to Enhanced (B) above to export processed audio.'
                  : 'True FFmpeg encoding at your exact format, bitrate, sample rate, and channel layout.'}
              </p>
            </div>
            {sourceDuration > 0 && (
              <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-300 shrink-0">
                <span className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                  Est. {formatBytes(estimatedSizeBytes)}
                </span>
                <span className="text-zinc-500 dark:text-zinc-400">
                  {selectedFormatMeta.label} ·{' '}
                  {exportSampleRate === 44100 ? '44.1' : exportSampleRate / 1000} kHz ·{' '}
                  {exportChannels === 'mono' ? 'Mono' : 'Stereo'}
                </span>
              </div>
            )}
          </div>

          {/* Format Selection */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Audio Format
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {FORMAT_OPTIONS.map((fmt) => {
                const selected = exportFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => handleSelectExportFormat(fmt.id)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      selected
                        ? 'border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/30'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs font-display font-bold text-zinc-950 dark:text-white">
                      {fmt.label}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {fmt.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality / Bitrate Selector (64–320 kbps for lossy codecs) */}
          {selectedFormatMeta.lossy && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Audio Quality & Bitrate
                </span>
                <span className="text-[11px] font-mono text-violet-600 dark:text-violet-400">
                  {exportBitrate} kbps ·{' '}
                  {BITRATE_OPTIONS.find((b) => b.value === exportBitrate)?.label}
                </span>
              </div>
              <div
                className={`grid grid-cols-2 sm:grid-cols-3 gap-2 ${
                  availableBitrates.length === 6
                    ? 'lg:grid-cols-6'
                    : availableBitrates.length === 5
                      ? 'lg:grid-cols-5'
                      : 'lg:grid-cols-4'
                }`}
              >
                {availableBitrates.map((opt) => {
                  const active = exportBitrate === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setExportBitrate(opt.value)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'border-violet-500 bg-violet-600 text-white'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="text-xs font-mono font-semibold">{opt.value} kbps</div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          active ? 'text-violet-100' : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {opt.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sample Rate & Channels */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Sample Rate
              </div>
              <div
                className={`grid gap-2 ${
                  availableSampleRates.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {availableSampleRates.map((opt) => {
                  const active = exportSampleRate === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setExportSampleRate(opt.value)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200 ring-1 ring-violet-500/30'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="text-xs font-mono font-semibold">{opt.label}</div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Channels
              </div>
              <div className="grid grid-cols-2 gap-2">
                {CHANNEL_OPTIONS.map((opt) => {
                  const active = exportChannels === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectExportChannels(opt.value)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200 ring-1 ring-violet-500/30'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Encoding Progress Indicator */}
          {isExporting && (
            <div className="p-3.5 rounded-xl border border-violet-500/30 bg-violet-500/5 space-y-2">
              <div className="flex items-center justify-between text-xs text-violet-700 dark:text-violet-300">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    Encoding {selectedFormatMeta.label}
                    {selectedFormatMeta.lossy ? ` @ ${exportBitrate} kbps` : ''} via FFmpeg...
                  </span>
                </span>
                <span className="font-mono tabular-nums">{exportElapsed}s</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-violet-500/20 overflow-hidden">
                <div className="h-full w-2/3 bg-gradient-to-r from-violet-600 to-blue-500 rounded-full animate-pulse" />
              </div>
            </div>
          )}

          {/* Real Encoded Audio Preview Before Download */}
          {activeExportPreview && !isExporting && (
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Encoded Preview Ready</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-300">
                  {formatBytes(activeExportPreview.sizeBytes)} ·{' '}
                  {activeExportPreview.effectiveSampleRate === 44100
                    ? '44.1'
                    : activeExportPreview.effectiveSampleRate / 1000}{' '}
                  kHz · {activeExportPreview.effectiveChannels === 1 ? 'Mono' : 'Stereo'}
                  {activeExportPreview.effectiveBitrate
                    ? ` · ${activeExportPreview.effectiveBitrate} kbps`
                    : ''}
                </span>
              </div>
              <audio
                controls
                preload="metadata"
                src={activeExportPreview.url}
                className="w-full h-10"
              />
              {activeExportPreview.note && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  {activeExportPreview.note}
                </p>
              )}
            </div>
          )}

          {/* Export Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handlePreviewExport()}
              disabled={!hasSource || isExporting !== null}
              className="h-11 px-5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-sm font-medium text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isExporting === 'preview' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing Preview...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>{activeExportPreview ? 'Re-Encode Preview' : 'Preview Before Download'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleExport(false)}
              disabled={!hasSource || isExporting !== null}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-sm font-display font-semibold inline-flex items-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isExporting === 'download' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Encoding {selectedFormatMeta.label}...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    Export & Download {selectedFormatMeta.label}
                    {selectedFormatMeta.lossy ? ` (${exportBitrate}k)` : ''}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleExport(true)}
              disabled={!hasSource || isExporting !== null}
              className="h-11 px-5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-sm font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isExporting === 'share' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing...</span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4" />
                  <span>Share / Save to Device</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
