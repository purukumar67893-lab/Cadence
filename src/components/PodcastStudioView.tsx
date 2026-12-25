import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  FileAudio,
  Headphones,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_PODCAST_PARAMS,
  EQ_BAND_LABELS,
  PODCAST_PRESETS,
  type PodcastPreset,
} from '../data/podcastPresets';
import { useAudioRecorder } from '../hooks/useAudioRecorder';
import type {
  GeneratedAudioItem,
  PodcastBitrate,
  PodcastEnhancementParams,
  PodcastExportFormat,
} from '../types/studio';
import {
  AUDIO_FILE_ACCEPT,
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
  shareOrDownloadAudio,
  type ComparisonMode,
} from '../utils/realtimeAudioEngine';

interface PodcastStudioViewProps {
  historyItems: GeneratedAudioItem[];
  onSaveToHistory: (item: GeneratedAudioItem) => void;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const BITRATE_OPTIONS: PodcastBitrate[] = [128, 192, 256, 320];
const FORMAT_OPTIONS: Array<{
  id: PodcastExportFormat;
  label: string;
  sub: string;
  lossy: boolean;
}> = [
  { id: 'mp3', label: 'MP3', sub: 'Universal', lossy: true },
  { id: 'wav', label: 'WAV', sub: '16-bit / 48 kHz', lossy: false },
  { id: 'wav24', label: 'WAV HD', sub: '24-bit / 48 kHz', lossy: false },
  { id: 'm4a', label: 'M4A', sub: 'AAC / Apple', lossy: true },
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
  const liveHistoryRef = useRef<number[]>(Array.from({ length: 64 }, () => 0.04));
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isSeekingRef = useRef(false);

  const [sourceName, setSourceName] = useState('');
  const [sourceBase64, setSourceBase64] = useState<string | null>(null);
  const [sourceMimeType, setSourceMimeType] = useState('audio/wav');
  const [sourceDuration, setSourceDuration] = useState(0);
  const [originalPeaks, setOriginalPeaks] = useState<number[]>([]);
  const [masterPeaks, setMasterPeaks] = useState<number[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [activePresetId, setActivePresetId] = useState<string>('podcast-studio');
  const [params, setParams] = useState<PodcastEnhancementParams>(() =>
    cloneParams(PODCAST_PRESETS[0].params)
  );
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('enhanced');
  const [masterVolume, setMasterVolume] = useState<number>(1);
  const [usingWorkletGate, setUsingWorkletGate] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [activeDuration, setActiveDuration] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);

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
  const [exportBitrate, setExportBitrate] = useState<PodcastBitrate>(192);
  const [isExporting, setIsExporting] = useState<'download' | 'share' | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Initialize real-time Web Audio engine once
  useEffect(() => {
    const engine = new RealtimePodcastAudioEngine(PODCAST_PRESETS[0].params, () => {
      setIsPlaying(false);
      setCurrentTime(0);
      setOutputLevel(0);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Poll playhead & meter smoothly during playback
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const eng = engineRef.current;
      if (eng) {
        setCurrentTime(eng.getCurrentTime());
        setActiveDuration(eng.getDuration());
        setOutputLevel(eng.getOutputLevel());
        setUsingWorkletGate(eng.isUsingWorkletGate());
        if (!eng.getIsPlaying()) {
          setIsPlaying(false);
          setOutputLevel(0);
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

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

  const loadSourceAudio = useCallback(
    async (base64: string, mimeType: string, label: string) => {
      setError(null);
      setStatusNotice(null);
      setRenderedMaster(null);
      setMasterPeaks([]);
      try {
        const eng = engineRef.current;
        if (!eng) return;
        const decoded = await eng.decodeAudioFromBase64(base64, mimeType);
        eng.setOriginalBuffer(decoded);
        eng.setMode(comparisonMode);
        eng.updateParams(params);
        setSourceBase64(base64);
        setSourceMimeType(mimeType);
        setSourceName(label);
        setSourceDuration(decoded.duration);
        setActiveDuration(decoded.duration);
        setCurrentTime(0);
        setIsPlaying(false);
        setOriginalPeaks(extractWaveformPeaks(decoded, 140));
        setUsingWorkletGate(eng.isUsingWorkletGate());
        setStatusNotice(`Loaded "${label}" (${formatTimecode(decoded.duration)}). Press Play to audition in real time.`);
      } catch (err) {
        setError(
          err instanceof Error
            ? `Could not decode audio: ${err.message}`
            : 'This audio format could not be decoded in your browser. Try MP3, WAV, or M4A.'
        );
      }
    },
    [comparisonMode, params]
  );

  const handleRecordingComplete = useCallback(
    async (blob: Blob, filename: string) => {
      try {
        const { base64, mimeType } = await readFileAsBase64(blob, filename);
        await loadSourceAudio(base64, mimeType, `Mic Recording (${formatTimecode(seconds)})`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to process recording.');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadSourceAudio]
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

  // Draw live mic waveform during recording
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

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const bars = liveHistoryRef.current;
    const gap = 2;
    const barW = Math.max(2, (rect.width - gap * (bars.length - 1)) / bars.length);
    const midY = rect.height / 2;

    bars.forEach((amp, i) => {
      const h = Math.max(3, amp * (rect.height - 6));
      const x = i * (barW + gap);
      const grad = ctx.createLinearGradient(0, midY - h / 2, 0, midY + h / 2);
      if (isRecPaused) {
        grad.addColorStop(0, '#a1a1aa');
        grad.addColorStop(1, '#52525b');
      } else {
        grad.addColorStop(0, '#f43f5e');
        grad.addColorStop(1, '#8b5cf6');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barW, h, 2);
      ctx.fill();
    });
  }, [isRecording, isRecPaused, micLevel]);

  const activePeaks = useMemo(() => {
    if (
      comparisonMode === 'enhanced' &&
      renderedMaster &&
      !renderedMaster.dirty &&
      masterPeaks.length > 0
    ) {
      return masterPeaks;
    }
    return originalPeaks;
  }, [comparisonMode, renderedMaster, masterPeaks, originalPeaks]);

  // Draw main interactive waveform timeline
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const peaks = activePeaks;
    if (peaks.length === 0) return;

    const progress = activeDuration > 0 ? Math.min(1, currentTime / activeDuration) : 0;
    const barCount = peaks.length;
    const gap = Math.max(1.5, Math.min(3, rect.width / (barCount * 3.5)));
    const barW = Math.max(1.5, (rect.width - gap * (barCount - 1)) / barCount);
    const midY = rect.height / 2;
    const maxBarH = rect.height - 14;

    const isDark = document.documentElement.classList.contains('dark');
    const unplayedColor = isDark ? '#3f3f46' : '#d4d4d8';
    const isEnhancedMode = comparisonMode === 'enhanced';

    peaks.forEach((amp, i) => {
      const ratio = (i + 0.5) / barCount;
      const isPlayed = ratio <= progress;
      const h = Math.max(4, amp * maxBarH);
      const x = i * (barW + gap);

      if (isPlayed) {
        if (isEnhancedMode) {
          const grad = ctx.createLinearGradient(0, midY - h / 2, 0, midY + h / 2);
          grad.addColorStop(0, '#8b5cf6');
          grad.addColorStop(1, '#3b82f6');
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = '#a1a1aa';
        }
      } else {
        ctx.fillStyle = unplayedColor;
      }

      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barW, h, 2);
      ctx.fill();
    });

    // Playhead line
    const px = progress * rect.width;
    ctx.strokeStyle = isEnhancedMode ? '#a78bfa' : '#e4e4e7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 2);
    ctx.lineTo(px, rect.height - 2);
    ctx.stroke();
  }, [activePeaks, currentTime, activeDuration, comparisonMode]);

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
    try {
      const { base64, mimeType } = await readFileAsBase64(file, file.name);
      await loadSourceAudio(base64, mimeType, file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the selected audio file.');
    }
  };

  const handleLoadFromHistory = async (itemId: string) => {
    const item = historyItems.find((h) => h.id === itemId);
    if (!item) return;
    setError(null);
    try {
      if (item.audioBase64) {
        await loadSourceAudio(item.audioBase64, item.mimeType || 'audio/wav', item.title);
        return;
      }
      if (item.hasServerAudio) {
        const fetched = await fetchServerAudioAsBase64(
          `/api/history/${encodeURIComponent(item.id)}/audio`,
          {}
        );
        await loadSourceAudio(fetched.base64, fetched.mimeType, item.title);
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
    setActivePresetId('custom');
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
    setActivePresetId('custom');
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const applyPreset = (preset: PodcastPreset) => {
    const next = cloneParams(preset.params);
    setActivePresetId(preset.id);
    setParams(next);
    engineRef.current?.updateParams(next);
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
    if (sourceBase64) {
      setComparisonMode('enhanced');
      engineRef.current?.setMode('enhanced');
    }
  };

  const handleResetAll = () => {
    const next = cloneParams(DEFAULT_PODCAST_PARAMS);
    setActivePresetId('custom');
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
    setActivePresetId('custom');
    setRenderedMaster((prev) => (prev ? { ...prev, dirty: true } : null));
  };

  const handleSwitchMode = (mode: ComparisonMode) => {
    setComparisonMode(mode);
    engineRef.current?.setMode(mode);
    if (engineRef.current) {
      setActiveDuration(engineRef.current.getDuration());
      setCurrentTime(engineRef.current.getCurrentTime());
    }
  };

  const handleTogglePlay = async () => {
    const eng = engineRef.current;
    if (!eng || !sourceBase64) return;
    if (isPlaying) {
      eng.pause();
      setIsPlaying(false);
      setOutputLevel(0);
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
    setCurrentTime(0);
    setOutputLevel(0);
  };

  const seekFromClientX = (clientX: number) => {
    const canvas = waveformCanvasRef.current;
    const eng = engineRef.current;
    if (!canvas || !eng || activeDuration <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = ratio * activeDuration;
    eng.seek(target);
    setCurrentTime(target);
  };

  const handleEnhanceMaster = async () => {
    if (!sourceBase64 || isEnhancing) return;
    setError(null);
    setStatusNotice(null);
    setIsEnhancing(true);
    try {
      const res = await fetch('/api/podcast/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: sourceBase64,
          mimeType: sourceMimeType,
          settings: params,
          outputFormat: 'wav24',
          bitrate: exportBitrate,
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
        setComparisonMode('enhanced');
        setMasterPeaks(extractWaveformPeaks(masterBuf, 140));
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

  const handleSaveMasterToHistory = () => {
    const activeBase64 =
      renderedMaster && !renderedMaster.dirty ? renderedMaster.base64 : sourceBase64;
    if (!activeBase64) return;
    const presetName =
      PODCAST_PRESETS.find((p) => p.id === activePresetId)?.name || 'Custom Studio Mix';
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
  };

  const handleExport = async (preferShare: boolean) => {
    if (!sourceBase64 || isExporting) return;
    setError(null);
    setIsExporting(preferShare ? 'share' : 'download');
    try {
      const canUseRendered =
        Boolean(renderedMaster) && !renderedMaster!.dirty && comparisonMode === 'enhanced';
      const applyEffects =
        comparisonMode === 'enhanced' && !canUseRendered;

      const payload = {
        audioBase64: canUseRendered ? renderedMaster!.base64 : sourceBase64,
        mimeType: canUseRendered ? renderedMaster!.mimeType : sourceMimeType,
        outputFormat: exportFormat,
        bitrate: exportBitrate,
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
        PODCAST_PRESETS.find((p) => p.id === activePresetId)?.id || 'custom'
      )
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-');
      const modeSlug = comparisonMode === 'original' ? 'original' : presetSlug;
      const ext = data.ext || (exportFormat === 'mp3' ? '.mp3' : exportFormat === 'm4a' ? '.m4a' : '.wav');
      const filename = `cadence-${modeSlug}-${exportFormat === 'wav24' ? '24bit-' : ''}${Date.now()}${ext}`;

      const outcome = await shareOrDownloadAudio({
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/mpeg',
        filename,
        preferShare,
      });

      setStatusNotice(
        outcome === 'shared'
          ? `Ready to share ${filename} (${formatBytes(Number(data.sizeBytes) || 0)}).`
          : `Downloaded ${filename} (${formatBytes(Number(data.sizeBytes) || 0)}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(null);
    }
  };

  const handleClearAudio = () => {
    engineRef.current?.setOriginalBuffer(null);
    setSourceBase64(null);
    setSourceName('');
    setSourceDuration(0);
    setActiveDuration(0);
    setCurrentTime(0);
    setIsPlaying(false);
    setOriginalPeaks([]);
    setMasterPeaks([]);
    setRenderedMaster(null);
    setStatusNotice(null);
    setError(null);
  };

  const selectedFormatMeta = FORMAT_OPTIONS.find((f) => f.id === exportFormat) || FORMAT_OPTIONS[0];
  const estimatedSizeBytes = estimateExportBytes({
    durationSec: activeDuration || sourceDuration,
    format: exportFormat,
    bitrate: exportBitrate,
    stereo: comparisonMode === 'enhanced' && params.stereoEnhancement > 4,
  });

  const activePreset = PODCAST_PRESETS.find((p) => p.id === activePresetId);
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
              Record or upload audio, apply one-click broadcast enhancement inspired by CapCut Podcast Filter, dial in 14 real-time voice parameters & 10-band EQ, compare A/B, and export 24-bit WAV, MP3, or M4A.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {sourceBase64 && (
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
                    <span>{sourceBase64 ? 'Re-Record' : 'Record Voice'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{sourceBase64 ? 'Replace File' : 'Upload Audio'}</span>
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

                  {sourceBase64 && (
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
        {sourceBase64 && (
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

                {/* Real-time output level bar */}
                <div className="hidden sm:flex items-center gap-2 pl-2">
                  <div className="w-24 h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-75"
                      style={{ width: `${Math.round(outputLevel * 100)}%` }}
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

        {/* 3. One-Click AI Voice Enhancement Presets */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                One-Click Enhancement Presets
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {activePreset
                  ? activePreset.description
                  : 'Custom studio settings — adjust any slider below or pick a preset card.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {PODCAST_PRESETS.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                    selected
                      ? 'border-violet-500 bg-gradient-to-br from-violet-600/15 to-blue-600/10 ring-1 ring-violet-500/40'
                      : 'border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/40 hover:border-violet-400/60 dark:hover:border-violet-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-semibold text-zinc-950 dark:text-white truncate">
                      {preset.name}
                    </span>
                    {preset.badge && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-violet-600 text-white shrink-0">
                        {preset.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug line-clamp-1">
                    {preset.tagline}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Primary Real FFmpeg Render CTA */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              type="button"
              onClick={() => void handleEnhanceMaster()}
              disabled={!sourceBase64 || isEnhancing}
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
              disabled={!sourceBase64}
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

        {/* 4. Advanced Voice Editing Controls (All 14 Sliders) */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/60 dark:bg-zinc-900/35 p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-violet-500" />
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
              Advanced Voice Editing Controls
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4">
            <SliderControl
              label="Pitch Shift"
              value={params.pitchShift}
              min={-12}
              max={12}
              step={0.5}
              displayValue={`${params.pitchShift > 0 ? '+' : ''}${params.pitchShift} st`}
              onChange={(v) => updateParam('pitchShift', v)}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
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
              description="EBU R128 -16 LUFS leveling"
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
              max={400}
              step={5}
              displayValue={`${params.highPassHz} Hz`}
              onChange={(v) => updateParam('highPassHz', v)}
            />
            <SliderControl
              label="Low-Pass Filter"
              value={params.lowPassHz}
              min={4000}
              max={20000}
              step={250}
              displayValue={params.lowPassHz >= 1000 ? `${(params.lowPassHz / 1000).toFixed(1)} kHz` : `${params.lowPassHz} Hz`}
              onChange={(v) => updateParam('lowPassHz', v)}
            />
            <SliderControl
              label="Stereo Enhancement"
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

        {/* 6. Export, Download & Share */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-[#0d0d14] p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Export & Download
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {comparisonMode === 'original'
                  ? 'Currently exporting Original Voice (A). Switch to Enhanced (B) above to export processed audio.'
                  : 'Converts and masters through FFmpeg at 48 kHz for podcasts, YouTube, Spotify & mobile sharing.'}
              </p>
            </div>
            {sourceDuration > 0 && (
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                Est. size: {formatBytes(estimatedSizeBytes)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {FORMAT_OPTIONS.map((fmt) => {
              const selected = exportFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setExportFormat(fmt.id)}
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

          {selectedFormatMeta.lossy && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400 mr-1">
                Bitrate Quality:
              </span>
              {BITRATE_OPTIONS.map((br) => (
                <button
                  key={br}
                  type="button"
                  onClick={() => setExportBitrate(br)}
                  className={`h-8 px-3 rounded-lg border text-xs font-mono font-medium transition-colors ${
                    exportBitrate === br
                      ? 'border-violet-500 bg-violet-600 text-white'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {br} kbps
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleExport(false)}
              disabled={!sourceBase64 || isExporting !== null}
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
                    Download {selectedFormatMeta.label}
                    {selectedFormatMeta.lossy ? ` (${exportBitrate}k)` : ''}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleExport(true)}
              disabled={!sourceBase64 || isExporting !== null}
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
