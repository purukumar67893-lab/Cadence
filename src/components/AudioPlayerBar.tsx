import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GeneratedAudioItem } from '../types/studio';
import { downloadConvertedAudio } from '../utils/audio';

interface AudioPlayerBarProps {
  track: GeneratedAudioItem | null;
  autoPlaySignal?: number;
  onDelete?: (track: GeneratedAudioItem) => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onRegenerate?: (track: GeneratedAudioItem) => void;
}

function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function extractWaveformBars(base64Audio?: string, barCount = 64): number[] {
  if (!base64Audio) {
    return Array.from({ length: barCount }, (_, i) =>
      0.22 + 0.55 * Math.abs(Math.sin(i * 0.42)) * Math.cos(i * 0.13)
    );
  }
  try {
    const raw = atob(base64Audio);
    const headerOffset = Math.min(44, raw.length);
    const pcmLen = raw.length - headerOffset;
    if (pcmLen < 4) {
      return Array.from({ length: barCount }, () => 0.3);
    }
    const sampleCount = Math.floor(pcmLen / 2);
    const step = Math.max(1, Math.floor(sampleCount / barCount));
    const bars: number[] = [];

    for (let i = 0; i < barCount; i++) {
      const startSample = i * step;
      let peak = 0;
      const windowSize = Math.min(step, 180);
      for (let j = 0; j < windowSize; j++) {
        const byteIdx = headerOffset + (startSample + j) * 2;
        if (byteIdx + 1 >= raw.length) break;
        const lo = raw.charCodeAt(byteIdx);
        const hi = raw.charCodeAt(byteIdx + 1);
        let val = (hi << 8) | lo;
        if (val >= 0x8000) val -= 0x10000;
        const abs = Math.abs(val) / 32768;
        if (abs > peak) peak = abs;
      }
      bars.push(Math.max(0.1, Math.min(1, peak * 1.15)));
    }
    return bars;
  } catch {
    return Array.from({ length: barCount }, () => 0.35);
  }
}

export function AudioPlayerBar({
  track,
  autoPlaySignal,
  onDelete,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  onRegenerate,
}: AudioPlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState<number>(1);
  const [isExportingMp3, setIsExportingMp3] = useState(false);

  const audioUrl = useMemo(() => {
    if (!track?.audioBase64) return null;
    return `data:${track.mimeType || 'audio/wav'};base64,${track.audioBase64}`;
  }, [track]);

  const waveformBars = useMemo(
    () => extractWaveformBars(track?.audioBase64, 64),
    [track?.audioBase64]
  );

  useEffect(() => {
    setCurrentTime(0);
    setDuration(track?.durationSeconds || 0);
    setIsPlaying(false);
  }, [track]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    el.playbackRate = playbackRate;
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, volume));
  }, [playbackRate, muted, volume, audioUrl]);

  useEffect(() => {
    if (!autoPlaySignal || !audioUrl || !audioRef.current) return;
    const el = audioRef.current;
    el.currentTime = 0;
    el.play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  }, [autoPlaySignal, audioUrl]);

  if (!track || !audioUrl) {
    return null;
  }

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  const handleSeekBar = (index: number) => {
    const el = audioRef.current;
    const total = duration || track.durationSeconds || 0;
    if (!el || total <= 0) return;
    const targetTime = ((index + 0.5) / waveformBars.length) * total;
    el.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const cycleRate = () => {
    const rates = [0.75, 1, 1.25, 1.5];
    const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length;
    setPlaybackRate(rates[nextIdx]);
  };

  const handleDownloadWav = () => {
    const link = document.createElement('a');
    link.href = audioUrl;
    const slug = track.voiceName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `cadence-${slug}-${track.id.slice(0, 6)}.wav`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadMp3 = async () => {
    if (!track.audioBase64 || isExportingMp3) return;
    setIsExportingMp3(true);
    try {
      await downloadConvertedAudio({
        audioBase64: track.audioBase64,
        mimeType: track.mimeType || 'audio/wav',
        outputFormat: 'mp3',
        filenameBase: `cadence-${track.voiceName}-${track.id.slice(0, 6)}`,
      });
    } catch {
      // Fallback to WAV direct download only if FFmpeg unavailable
      handleDownloadWav();
    } finally {
      setIsExportingMp3(false);
    }
  };

  const totalDur = duration > 0 ? duration : track.durationSeconds;
  const progressRatio = totalDur > 0 ? Math.min(1, currentTime / totalDur) : 0;

  return (
    <div className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/95 dark:bg-zinc-900/95 backdrop-blur-sm px-4 sm:px-6 py-3 shrink-0">
      <audio
        ref={audioRef}
        src={audioUrl}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onEnded={() => setIsPlaying(false)}
      />

      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
        {/* Prev / Play / Next + Voice meta */}
        <div className="flex items-center gap-2 min-w-0 sm:w-64 shrink-0">
          {onPrev && (
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              aria-label="Previous generation"
              title="Previous"
              className="w-7 h-7 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 disabled:opacity-30 transition-colors"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="w-9 h-9 rounded-full bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center justify-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          {onNext && (
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              aria-label="Next generation"
              title="Next"
              className="w-7 h-7 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 disabled:opacity-30 transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="min-w-0 ml-1">
            <div className="text-sm font-medium text-zinc-950 dark:text-zinc-50 truncate">
              {track.title}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {track.voiceName}
              {track.secondaryVoiceName ? ` & ${track.secondaryVoiceName}` : ''}
              <span aria-hidden="true"> · </span>
              <span>
                {track.mode === 'sfx'
                  ? 'Sound FX'
                  : track.mode === 'podcast'
                    ? 'Podcast'
                    : track.mode === 'changer'
                      ? 'Voice Change'
                      : track.mode === 'dubbing'
                        ? 'Dubbing'
                        : track.model === 'gemini-3.8-flash-tts'
                          ? 'Expressive'
                          : 'Flash Lite'}
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Waveform */}
        <div className="flex-1 flex items-center gap-3 min-w-0">
          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0 w-10 text-right">
            {formatTimecode(currentTime)}
          </span>

          <div
            className="flex-1 h-9 flex items-center gap-[2px] cursor-pointer"
            role="slider"
            aria-label="Audio playback progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(totalDur)}
            aria-valuenow={Math.round(currentTime)}
          >
            {waveformBars.map((amp, idx) => {
              const barProgress = (idx + 0.5) / waveformBars.length;
              const isPlayed = barProgress <= progressRatio;
              const heightPct = Math.max(16, Math.round(amp * 100));
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSeekBar(idx)}
                  aria-label={`Seek to ${Math.round(barProgress * 100)}%`}
                  className="flex-1 h-full flex items-center justify-center group focus-visible:outline-none"
                >
                  <span
                    className={`w-full rounded-full transition-colors duration-100 ${
                      isPlayed
                        ? 'bg-gradient-to-t from-violet-600 to-blue-500'
                        : 'bg-zinc-300 dark:bg-zinc-700 group-hover:bg-zinc-400 dark:group-hover:bg-zinc-500'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </button>
              );
            })}
          </div>

          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0 w-10">
            {formatTimecode(totalDur)}
          </span>
        </div>

        {/* Transport utilities */}
        <div className="flex items-center justify-end gap-1.5 shrink-0 flex-wrap sm:flex-nowrap">
          <button
            type="button"
            onClick={cycleRate}
            aria-label={`Playback speed ${playbackRate}x`}
            className="h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-mono tabular-nums text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
          >
            {playbackRate}x
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="h-8 w-8 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors flex items-center justify-center shrink-0"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                setVolume(nextVol);
                if (nextVol > 0 && muted) setMuted(false);
              }}
              className="hidden md:block w-16 h-1 accent-violet-600 cursor-pointer"
            />
          </div>

          {onRegenerate && (
            <button
              type="button"
              onClick={() => onRegenerate(track)}
              aria-label="Regenerate audio"
              title="Open in studio to regenerate"
              className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Regenerate</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadWav}
            className="h-8 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>WAV</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMp3}
            disabled={isExportingMp3}
            className="h-8 px-3 rounded-md bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white transition-colors flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isExportingMp3 ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>MP3</span>
          </button>

          {onDelete && (
            <button
              type="button"
              onClick={() => {
                const el = audioRef.current;
                if (el) {
                  el.pause();
                  el.currentTime = 0;
                }
                setIsPlaying(false);
                onDelete(track);
              }}
              aria-label="Delete output audio"
              title="Delete output"
              className="h-8 px-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
