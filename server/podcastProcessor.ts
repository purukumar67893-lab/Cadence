import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { probeDurationSeconds, sanitizeBase64Audio } from "./audioProcessor.ts";

const execFileAsync = promisify(execFile);

const AUDIO_ROOT = path.resolve(process.cwd(), ".data", "studio-audio");
const TMP_DIR = path.resolve(AUDIO_ROOT, "tmp");

const EQ_BAND_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type PodcastExportFormat = "mp3" | "wav" | "wav24" | "flac" | "aac" | "m4a" | "ogg";
export type PodcastBitrate = 64 | 96 | 128 | 192 | 256 | 320;
export type PodcastSampleRate = 44100 | 48000 | 96000;
export type PodcastChannels = "mono" | "stereo";

export interface PodcastEnhancementInput {
  pitchShift?: number;
  gainDb?: number;
  bass?: number;
  treble?: number;
  vocalClarity?: number;
  noiseReduction?: number;
  backgroundNoiseRemoval?: boolean;
  echoRemoval?: boolean;
  reverb?: number;
  echo?: number;
  compression?: number;
  vocalPresence?: number;
  brightness?: number;
  warmth?: number;
  deEsser?: number;
  volume?: number;
  speed?: number;
  highPassHz?: number;
  lowPassHz?: number;
  stereoEnhancement?: number;
  noiseGate?: boolean;
  limiter?: boolean;
  autoNormalize?: boolean;
  autoVolumeBalance?: boolean;
  breathReduction?: boolean;
  deClick?: boolean;
  eqBands?: number[];
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeExt(mimeType?: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("webm")) return ".webm";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg") || m.includes("vorbis")) return ".ogg";
  if (m.includes("aac")) return ".aac";
  if (m.includes("m4b")) return ".m4b";
  if (m.includes("m4a") || m.includes("x-m4a") || m.includes("mp4")) return ".m4a";
  if (m.includes("flac")) return ".flac";
  return ".wav";
}

function writeTmp(buffer: Buffer, ext: string): string {
  ensureDir(TMP_DIR);
  const allowed = new Set([".wav", ".mp3", ".webm", ".ogg", ".opus", ".aac", ".m4a", ".m4b", ".flac"]);
  const finalExt = allowed.has(ext) ? ext : ".wav";
  const filePath = path.resolve(TMP_DIR, `${crypto.randomUUID()}${finalExt}`);
  if (!filePath.startsWith(TMP_DIR + path.sep)) {
    throw new Error("Invalid temporary audio path.");
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function cleanup(files: string[]) {
  for (const f of files) {
    try {
      if (f && f.startsWith(TMP_DIR + path.sep) && fs.existsSync(f)) {
        fs.unlinkSync(f);
      }
    } catch {
      // Ignore cleanup failures
    }
  }
}

function buildAtempoChain(ratio: number): string[] {
  const out: string[] = [];
  let rem = ratio;
  while (rem < 0.5) {
    out.push("atempo=0.5");
    rem /= 0.5;
  }
  while (rem > 2.0) {
    out.push("atempo=2.0");
    rem /= 2.0;
  }
  if (Math.abs(rem - 1.0) > 0.005) {
    out.push(`atempo=${rem.toFixed(4)}`);
  }
  return out;
}

function normalizeBitrate(raw: unknown): PodcastBitrate {
  const n = Number(raw);
  if (n === 64 || n === 96 || n === 128 || n === 192 || n === 256 || n === 320) return n;
  return 192;
}

function normalizeFormat(raw: unknown): PodcastExportFormat {
  const s = String(raw || "wav").toLowerCase().trim();
  if (
    s === "mp3" ||
    s === "wav" ||
    s === "wav24" ||
    s === "flac" ||
    s === "aac" ||
    s === "m4a" ||
    s === "ogg"
  ) {
    return s;
  }
  return "wav";
}

function normalizeSampleRate(raw: unknown): PodcastSampleRate {
  const n = Number(raw);
  if (n === 44100 || n === 48000 || n === 96000) return n;
  return 48000;
}

function normalizeChannels(raw: unknown): PodcastChannels {
  return String(raw || "").toLowerCase() === "mono" ? "mono" : "stereo";
}

function buildOutputCodecArgs(
  format: PodcastExportFormat,
  bitrate: PodcastBitrate,
  requestedSampleRate: PodcastSampleRate,
  channels: PodcastChannels
): {
  args: string[];
  ext: string;
  mimeType: string;
  effectiveSampleRate: PodcastSampleRate;
  effectiveBitrate: number | null;
  effectiveChannels: number;
  note?: string;
} {
  const ac = channels === "mono" ? 1 : 2;
  const acArgs = ["-ac", String(ac)];

  if (format === "mp3") {
    const effectiveSr: PodcastSampleRate = requestedSampleRate === 96000 ? 48000 : requestedSampleRate;
    return {
      args: ["-c:a", "libmp3lame", "-b:a", `${bitrate}k`, "-ar", String(effectiveSr), ...acArgs],
      ext: ".mp3",
      mimeType: "audio/mpeg",
      effectiveSampleRate: effectiveSr,
      effectiveBitrate: bitrate,
      effectiveChannels: ac,
      note:
        requestedSampleRate === 96000
          ? "MP3 standard supports up to 48 kHz; encoded at 48 kHz."
          : undefined,
    };
  }

  if (format === "aac" || format === "m4a") {
    // Use M4A/MP4 container with faststart for native playback across Android, iPhone, Windows & macOS
    // Cap mono AAC at 256k gracefully if needed while still honoring stereo up to 320k
    const effectiveBr: PodcastBitrate =
      ac === 1 && bitrate === 320 ? 256 : bitrate;
    return {
      args: [
        "-c:a",
        "aac",
        "-b:a",
        `${effectiveBr}k`,
        "-ar",
        String(requestedSampleRate),
        ...acArgs,
        "-movflags",
        "+faststart",
      ],
      ext: ".m4a",
      mimeType: "audio/mp4",
      effectiveSampleRate: requestedSampleRate,
      effectiveBitrate: effectiveBr,
      effectiveChannels: ac,
      note:
        ac === 1 && bitrate === 320
          ? "Mono AAC uses up to 256 kbps for optimal quality."
          : undefined,
    };
  }

  if (format === "ogg") {
    // libvorbis supports 44.1 / 48 kHz cleanly across 64..320 kbps stereo, and up to 240 kbps mono
    const effectiveSr: PodcastSampleRate = requestedSampleRate === 96000 ? 48000 : requestedSampleRate;
    const cappedMono = ac === 1 && bitrate > 240;
    const effectiveBr = cappedMono ? 240 : bitrate;
    const notes: string[] = [];
    if (requestedSampleRate === 96000) {
      notes.push("OGG Vorbis encoded at 48 kHz for maximum compatibility.");
    }
    if (cappedMono) {
      notes.push("Mono OGG Vorbis supports up to 240 kbps; encoded at 240 kbps.");
    }
    return {
      args: ["-c:a", "libvorbis", "-b:a", `${effectiveBr}k`, "-ar", String(effectiveSr), ...acArgs],
      ext: ".ogg",
      mimeType: "audio/ogg",
      effectiveSampleRate: effectiveSr,
      effectiveBitrate: effectiveBr,
      effectiveChannels: ac,
      note: notes.length > 0 ? notes.join(" ") : undefined,
    };
  }

  if (format === "flac") {
    return {
      args: ["-c:a", "flac", "-compression_level", "5", "-ar", String(requestedSampleRate), ...acArgs],
      ext: ".flac",
      mimeType: "audio/flac",
      effectiveSampleRate: requestedSampleRate,
      effectiveBitrate: null,
      effectiveChannels: ac,
    };
  }

  if (format === "wav24") {
    return {
      args: ["-c:a", "pcm_s24le", "-ar", String(requestedSampleRate), ...acArgs],
      ext: ".wav",
      mimeType: "audio/wav",
      effectiveSampleRate: requestedSampleRate,
      effectiveBitrate: null,
      effectiveChannels: ac,
    };
  }

  return {
    args: ["-c:a", "pcm_s16le", "-ar", String(requestedSampleRate), ...acArgs],
    ext: ".wav",
    mimeType: "audio/wav",
    effectiveSampleRate: requestedSampleRate,
    effectiveBitrate: null,
    effectiveChannels: ac,
  };
}

export function buildPodcastFilterGraph(raw: PodcastEnhancementInput): {
  filterGraph: string;
  appliedStages: string[];
} {
  const pitchShift = clamp(raw.pitchShift, -12, 12, 0);
  const gainDb = clamp(raw.gainDb, -12, 12, 0);
  const bass = clamp(raw.bass, -12, 12, 0);
  const treble = clamp(raw.treble, -12, 12, 0);
  const vocalClarity = clamp(raw.vocalClarity, 0, 100, 0);
  const noiseReduction = clamp(raw.noiseReduction, 0, 100, 0);
  const backgroundNoiseRemoval = Boolean(raw.backgroundNoiseRemoval);
  const echoRemoval = Boolean(raw.echoRemoval);
  const reverb = clamp(raw.reverb, 0, 100, 0);
  const echo = clamp(raw.echo, 0, 100, 0);
  const compression = clamp(raw.compression, 0, 100, 0);
  const vocalPresence = clamp(raw.vocalPresence, 0, 100, 0);
  const brightness = clamp(raw.brightness, 0, 100, 0);
  const warmth = clamp(raw.warmth, 0, 100, 0);
  const deEsser = clamp(raw.deEsser, 0, 100, 0);
  const volume = clamp(raw.volume, 0, 200, 100);
  const speed = clamp(raw.speed, 0.5, 2.0, 1.0);
  const highPassHz = clamp(raw.highPassHz, 20, 600, 20);
  const lowPassHz = clamp(raw.lowPassHz, 2000, 20000, 20000);
  const stereoEnhancement = clamp(raw.stereoEnhancement, 0, 100, 0);
  const noiseGate = Boolean(raw.noiseGate);
  const limiter = raw.limiter !== false;
  const autoNormalize = Boolean(raw.autoNormalize);
  const autoVolumeBalance = Boolean(raw.autoVolumeBalance);
  const breathReduction = Boolean(raw.breathReduction);
  const deClick = Boolean(raw.deClick);
  const eqBands = Array.isArray(raw.eqBands)
    ? EQ_BAND_FREQS.map((_, i) => clamp(raw.eqBands?.[i], -12, 12, 0))
    : EQ_BAND_FREQS.map(() => 0);

  const filters: string[] = ["aresample=48000"];
  const stages: string[] = [];

  // 0. Input stage audio gain (-12 dB .. +12 dB)
  if (Math.abs(gainDb) >= 0.2) {
    filters.push(`volume=${gainDb.toFixed(1)}dB`);
    stages.push(`Audio Gain ${gainDb > 0 ? `+${gainDb.toFixed(1)}` : gainDb.toFixed(1)} dB`);
  }

  // 1. De-click / impulsive mouth noise cleanup (gentle threshold avoids metallic ringing)
  if (deClick) {
    filters.push("adeclick=w=55:o=75:t=2.8");
    stages.push("De-Click Cleanup");
  }

  // 2. High-pass & Low-pass filters
  if (highPassHz > 25) {
    filters.push(`highpass=f=${Math.round(highPassHz)}:p=2`);
    stages.push(`High-Pass ${Math.round(highPassHz)} Hz`);
  }
  if (lowPassHz < 19500) {
    filters.push(`lowpass=f=${Math.round(lowPassHz)}:p=2`);
    stages.push(`Low-Pass ${Math.round(lowPassHz)} Hz`);
  }

  // 3. Natural spectral noise reduction (avoids underwater/robotic warble)
  const effectiveNr = backgroundNoiseRemoval ? Math.max(noiseReduction, 42) : noiseReduction;
  if (effectiveNr > 4) {
    const nf = Math.round(-46 + (effectiveNr / 100) * 16);
    const nr = Math.round(5 + (effectiveNr / 100) * 9);
    filters.push(`afftdn=nr=${nr}:nf=${nf}:tn=1:om=o`);
    // Only add light non-local-means smoothing when the user pushes noise reduction strongly
    if (effectiveNr >= 72) {
      const s = (0.00025 + ((effectiveNr - 72) / 28) * 0.0005).toFixed(5);
      filters.push(`anlmdn=s=${s}:p=0.002:r=0.006:m=15`);
    }
    stages.push(
      backgroundNoiseRemoval
        ? `Background Noise Removal (${Math.round(effectiveNr)}%)`
        : `Noise Reduction (${Math.round(effectiveNr)}%)`
    );
  }

  // 4. Echo Removal / Room Dereverb (gentle boxy cut + soft tail suppression)
  if (echoRemoval) {
    filters.push(
      "equalizer=f=260:t=q:w=1.6:g=-2.0",
      "agate=threshold=0.014:ratio=2.0:range=0.28:attack=10:release=140:makeup=1"
    );
    stages.push("Echo & Room Removal");
  }

  // 5. Soft downward expander for Noise Gate & Breath Reduction (preserves natural word tails)
  if (noiseGate || breathReduction) {
    const threshold = breathReduction ? 0.013 : 0.009;
    const ratio = breathReduction ? 2.1 : 1.7;
    const range = breathReduction ? 0.28 : 0.38;
    filters.push(
      `agate=threshold=${threshold}:ratio=${ratio}:range=${range}:attack=15:release=220:makeup=1`
    );
    stages.push(breathReduction ? "Noise Gate & Breath Reduction" : "Noise Gate");
  }

  // 6. Pitch shift (rubberband preserves formants/natural vocal identity cleanly) + Speed
  const needsPitch = Math.abs(pitchShift) >= 0.1;
  const needsSpeed = Math.abs(speed - 1.0) >= 0.01;
  if (needsPitch) {
    const pitchRatio = Math.pow(2, pitchShift / 12);
    const tempoRatio = needsSpeed ? speed : 1.0;
    filters.push(
      `rubberband=tempo=${tempoRatio.toFixed(4)}:pitch=${pitchRatio.toFixed(4)}:formant=preserved:transients=crisp`
    );
    stages.push(`Pitch ${pitchShift > 0 ? `+${pitchShift}` : pitchShift} st`);
    if (needsSpeed) stages.push(`Speed ${speed.toFixed(2)}x`);
  } else if (needsSpeed) {
    filters.push(...buildAtempoChain(speed));
    stages.push(`Speed ${speed.toFixed(2)}x`);
  }

  // 7. Balanced tonal sculpting (matches live Web Audio DSP without harsh mid/high stacking)
  const isTelephone = highPassHz >= 300 && lowPassHz <= 4000;
  const shelfScale = isTelephone ? 1.0 : 0.72;
  if (Math.abs(bass) >= 0.25) {
    filters.push(`bass=g=${(bass * shelfScale).toFixed(1)}:f=115:w=0.65`);
  }
  if (Math.abs(treble) >= 0.25) {
    filters.push(`treble=g=${(treble * shelfScale).toFixed(1)}:f=7000:w=0.65`);
  }
  if (warmth > 5) {
    const g = ((warmth / 100) * 2.4).toFixed(1);
    filters.push(`equalizer=f=190:t=q:w=0.9:g=${g}`);
    stages.push("Vocal Warmth");
  }
  if (vocalClarity > 5) {
    const mudCut = (-(vocalClarity / 100) * 2.2).toFixed(1);
    const clarityBoost = ((vocalClarity / 100) * 2.0).toFixed(1);
    filters.push(
      `equalizer=f=310:t=q:w=1.25:g=${mudCut}`,
      `equalizer=f=2600:t=q:w=1.0:g=${clarityBoost}`
    );
    stages.push("Vocal Clarity");
  }
  if (vocalPresence > 5) {
    const g = ((vocalPresence / 100) * (isTelephone ? 3.5 : 2.4)).toFixed(1);
    filters.push(`equalizer=f=3800:t=q:w=0.95:g=${g}`);
    stages.push("Speech Presence");
  }
  if (brightness > 5) {
    const g = ((brightness / 100) * 2.4).toFixed(1);
    filters.push(`equalizer=f=10500:t=q:w=0.8:g=${g}`);
    stages.push("Vocal Air & Brightness");
  }

  // 8. 10-Band Graphic Equalizer
  const eqScale = isTelephone ? 1.0 : 0.85;
  let eqActive = false;
  for (let i = 0; i < EQ_BAND_FREQS.length; i++) {
    const gain = eqBands[i] * eqScale;
    if (Math.abs(gain) >= 0.2) {
      filters.push(`equalizer=f=${EQ_BAND_FREQS[i]}:t=q:w=1.3:g=${gain.toFixed(1)}`);
      eqActive = true;
    }
  }
  if (eqActive) stages.push("10-Band EQ");

  // 9. Smooth De-Esser (tames harsh sibilance while preserving natural air)
  if (deEsser > 4) {
    const intensity = (0.08 + (deEsser / 100) * 0.34).toFixed(2);
    filters.push(`deesser=i=${intensity}:m=0.45:f=0.5:s=o`);
    stages.push("De-Esser");
  }

  // 10. Gentle Musical Vocal Compressor
  if (compression > 4) {
    const threshold = (0.28 - (compression / 100) * 0.16).toFixed(3);
    const ratio = (1.4 + (compression / 100) * 2.2).toFixed(2);
    const makeup = (1.0 + (compression / 100) * 0.55).toFixed(2);
    filters.push(
      `acompressor=threshold=${threshold}:ratio=${ratio}:attack=14:release=180:knee=6:makeup=${makeup}`
    );
    stages.push("Dynamics Compressor");
  }

  // 11. Automatic Volume Balancing (skip stacking heavy dynaudnorm when loudnorm already runs smoothly)
  if (autoVolumeBalance && !autoNormalize) {
    filters.push("dynaudnorm=f=220:g=13:p=0.90:m=4.0:r=0.55");
    stages.push("Auto Volume Balancing");
  } else if (autoVolumeBalance && autoNormalize) {
    filters.push("dynaudnorm=f=250:g=15:p=0.92:m=3.0:r=0.65");
    stages.push("Auto Volume Balancing");
  }

  // 12. Transparent Loudness Normalization (EBU R128 broadcast leveling with natural dynamic range)
  if (autoNormalize) {
    filters.push("loudnorm=I=-16:TP=-1.5:LRA=11");
    stages.push("Loudness Normalization (-16 LUFS)");
  }

  // 13. Subtle Studio Reverb & Echo (avoid comb-filtering slapback on natural dry speech presets)
  if (reverb > 8 && !echoRemoval) {
    const wet = (0.04 + (reverb / 100) * 0.18).toFixed(2);
    const wet2 = (0.02 + (reverb / 100) * 0.11).toFixed(2);
    filters.push(`aecho=0.9:0.88:34|68:${wet}|${wet2}`);
    stages.push("Studio Reverb");
  }
  if (echo > 5 && !echoRemoval) {
    const wet = (0.08 + (echo / 100) * 0.3).toFixed(2);
    filters.push(`aecho=0.86:0.78:210:${wet}`);
    stages.push("Echo Delay");
  }

  // 14. Subtle Stereo Enhancement (prevents hollow phase smearing on mono voice)
  if (stereoEnhancement > 8) {
    const width = (1.0 + (stereoEnhancement / 100) * 0.45).toFixed(2);
    filters.push("aformat=channel_layouts=stereo", `extrastereo=m=${width}:c=0`, "volume=1.0");
    stages.push("Stereo Widener");
  }

  // 15. Output Volume (0%..200%)
  if (Math.abs(volume - 100) >= 1) {
    const gainLin = (volume / 100).toFixed(3);
    filters.push(`volume=${gainLin}`);
  }

  // 16. Lookahead True-Peak Limiter (clean distortion-free protection)
  if (limiter) {
    filters.push("alimiter=limit=0.94:attack=5:release=60:level=disabled");
    stages.push("True-Peak Limiter");
  }

  return {
    filterGraph: filters.join(","),
    appliedStages: stages,
  };
}

export async function enhancePodcastAudio(params: {
  audioBase64: string;
  mimeType?: string;
  settings: PodcastEnhancementInput;
  outputFormat?: PodcastExportFormat;
  bitrate?: PodcastBitrate;
  sampleRate?: PodcastSampleRate;
  channels?: PodcastChannels;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  ext: string;
  durationSeconds: number;
  appliedStages: string[];
  effectiveSampleRate: PodcastSampleRate;
  effectiveBitrate: number | null;
  effectiveChannels: number;
  note?: string;
}> {
  const inputBuffer = sanitizeBase64Audio(params.audioBase64);
  const format = normalizeFormat(params.outputFormat || "wav");
  const bitrate = normalizeBitrate(params.bitrate);
  const sampleRate = normalizeSampleRate(params.sampleRate);
  const defaultCh: PodcastChannels =
    params.channels || ((params.settings?.stereoEnhancement || 0) > 4 ? "stereo" : "mono");
  const codec = buildOutputCodecArgs(format, bitrate, sampleRate, defaultCh);
  const { filterGraph, appliedStages } = buildPodcastFilterGraph(params.settings || {});

  const inFile = writeTmp(inputBuffer, safeExt(params.mimeType));
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${codec.ext}`);
  if (!outFile.startsWith(TMP_DIR + path.sep)) {
    cleanup([inFile]);
    throw new Error("Invalid output audio path.");
  }

  try {
    const args = ["-y", "-i", inFile, "-af", filterGraph, ...codec.args, outFile];

    try {
      await execFileAsync("ffmpeg", args, {
        timeout: 180000,
        maxBuffer: 32 * 1024 * 1024,
      });
    } catch (primaryErr) {
      const safeGraph = filterGraph
        .replace(/anlmdn=[^,]+,?/g, "")
        .replace(/rubberband=[^,]+/g, () => {
          const p = clamp(params.settings?.pitchShift, -12, 12, 0);
          const s = clamp(params.settings?.speed, 0.5, 2.0, 1.0);
          const parts: string[] = [];
          if (Math.abs(p) >= 0.1) {
            const r = Math.pow(2, p / 12);
            parts.push(
              `asetrate=${Math.round(48000 * r)}`,
              "aresample=48000",
              ...buildAtempoChain(1 / r)
            );
          }
          if (Math.abs(s - 1.0) >= 0.01) parts.push(...buildAtempoChain(s));
          return parts.join(",") || "anull";
        })
        .replace(/,,+/g, ",")
        .replace(/^,|,$/g, "");
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", inFile, "-af", safeGraph, ...codec.args, outFile],
        { timeout: 180000, maxBuffer: 32 * 1024 * 1024 }
      ).catch(() => {
        throw primaryErr;
      });
    }

    const buffer = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer,
      mimeType: codec.mimeType,
      ext: codec.ext,
      durationSeconds,
      appliedStages,
      effectiveSampleRate: codec.effectiveSampleRate,
      effectiveBitrate: codec.effectiveBitrate,
      effectiveChannels: codec.effectiveChannels,
      note: codec.note,
    };
  } finally {
    cleanup([inFile, outFile]);
  }
}

export async function exportPodcastAudio(params: {
  audioBase64: string;
  mimeType?: string;
  outputFormat: PodcastExportFormat;
  bitrate: PodcastBitrate;
  sampleRate?: PodcastSampleRate;
  channels?: PodcastChannels;
  applyEffects?: boolean;
  settings?: PodcastEnhancementInput;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  ext: string;
  durationSeconds: number;
  effectiveSampleRate: PodcastSampleRate;
  effectiveBitrate: number | null;
  effectiveChannels: number;
  note?: string;
}> {
  if (params.applyEffects && params.settings) {
    const res = await enhancePodcastAudio({
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      settings: params.settings,
      outputFormat: params.outputFormat,
      bitrate: params.bitrate,
      sampleRate: params.sampleRate,
      channels: params.channels,
    });
    return {
      buffer: res.buffer,
      mimeType: res.mimeType,
      ext: res.ext,
      durationSeconds: res.durationSeconds,
      effectiveSampleRate: res.effectiveSampleRate,
      effectiveBitrate: res.effectiveBitrate,
      effectiveChannels: res.effectiveChannels,
      note: res.note,
    };
  }

  const inputBuffer = sanitizeBase64Audio(params.audioBase64);
  const format = normalizeFormat(params.outputFormat);
  const bitrate = normalizeBitrate(params.bitrate);
  const sampleRate = normalizeSampleRate(params.sampleRate);
  const channels = normalizeChannels(params.channels);
  const codec = buildOutputCodecArgs(format, bitrate, sampleRate, channels);

  const inFile = writeTmp(inputBuffer, safeExt(params.mimeType));
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${codec.ext}`);
  if (!outFile.startsWith(TMP_DIR + path.sep)) {
    cleanup([inFile]);
    throw new Error("Invalid output audio path.");
  }

  try {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", inFile, "-af", "alimiter=limit=0.96:attack=4:release=45:level=disabled", ...codec.args, outFile],
      { timeout: 180000, maxBuffer: 32 * 1024 * 1024 }
    );
    const buffer = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer,
      mimeType: codec.mimeType,
      ext: codec.ext,
      durationSeconds,
      effectiveSampleRate: codec.effectiveSampleRate,
      effectiveBitrate: codec.effectiveBitrate,
      effectiveChannels: codec.effectiveChannels,
      note: codec.note,
    };
  } finally {
    cleanup([inFile, outFile]);
  }
}
