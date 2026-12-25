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

export type PodcastExportFormat = "mp3" | "wav" | "wav24" | "m4a";
export type PodcastBitrate = 128 | 192 | 256 | 320;

export interface PodcastEnhancementInput {
  pitchShift?: number;
  bass?: number;
  treble?: number;
  vocalClarity?: number;
  noiseReduction?: number;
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
  if (m.includes("ogg")) return ".ogg";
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
  if (n === 128 || n === 192 || n === 256 || n === 320) return n;
  return 192;
}

function normalizeFormat(raw: unknown): PodcastExportFormat {
  const s = String(raw || "wav").toLowerCase().trim();
  if (s === "mp3" || s === "wav" || s === "wav24" || s === "m4a") return s;
  return "wav";
}

function buildOutputCodecArgs(
  format: PodcastExportFormat,
  bitrate: PodcastBitrate
): { args: string[]; ext: string; mimeType: string } {
  if (format === "mp3") {
    return {
      args: ["-c:a", "libmp3lame", "-b:a", `${bitrate}k`, "-ar", "48000"],
      ext: ".mp3",
      mimeType: "audio/mpeg",
    };
  }
  if (format === "m4a") {
    return {
      args: [
        "-c:a",
        "aac",
        "-b:a",
        `${bitrate}k`,
        "-ar",
        "48000",
        "-movflags",
        "+faststart",
      ],
      ext: ".m4a",
      mimeType: "audio/mp4",
    };
  }
  if (format === "wav24") {
    return {
      args: ["-c:a", "pcm_s24le", "-ar", "48000"],
      ext: ".wav",
      mimeType: "audio/wav",
    };
  }
  return {
    args: ["-c:a", "pcm_s16le", "-ar", "48000"],
    ext: ".wav",
    mimeType: "audio/wav",
  };
}

export function buildPodcastFilterGraph(raw: PodcastEnhancementInput): {
  filterGraph: string;
  appliedStages: string[];
} {
  const pitchShift = clamp(raw.pitchShift, -12, 12, 0);
  const bass = clamp(raw.bass, -12, 12, 0);
  const treble = clamp(raw.treble, -12, 12, 0);
  const vocalClarity = clamp(raw.vocalClarity, 0, 100, 0);
  const noiseReduction = clamp(raw.noiseReduction, 0, 100, 0);
  const reverb = clamp(raw.reverb, 0, 100, 0);
  const echo = clamp(raw.echo, 0, 100, 0);
  const compression = clamp(raw.compression, 0, 100, 0);
  const vocalPresence = clamp(raw.vocalPresence, 0, 100, 0);
  const brightness = clamp(raw.brightness, 0, 100, 0);
  const warmth = clamp(raw.warmth, 0, 100, 0);
  const deEsser = clamp(raw.deEsser, 0, 100, 0);
  const volume = clamp(raw.volume, 0, 200, 100);
  const speed = clamp(raw.speed, 0.5, 2.0, 1.0);
  const highPassHz = clamp(raw.highPassHz, 20, 400, 20);
  const lowPassHz = clamp(raw.lowPassHz, 4000, 20000, 20000);
  const stereoEnhancement = clamp(raw.stereoEnhancement, 0, 100, 0);
  const noiseGate = Boolean(raw.noiseGate);
  const limiter = raw.limiter !== false;
  const autoNormalize = Boolean(raw.autoNormalize);
  const breathReduction = Boolean(raw.breathReduction);
  const deClick = Boolean(raw.deClick);
  const eqBands = Array.isArray(raw.eqBands)
    ? EQ_BAND_FREQS.map((_, i) => clamp(raw.eqBands?.[i], -12, 12, 0))
    : EQ_BAND_FREQS.map(() => 0);

  const filters: string[] = ["aresample=48000"];
  const stages: string[] = [];

  // 1. De-click / impulsive mouth noise cleanup
  if (deClick) {
    filters.push("adeclick=w=55:o=75:t=2");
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

  // 3. Spectral + Non-Local Means AI-style noise & ambience removal
  if (noiseReduction > 3) {
    const nf = Math.round(-48 + (noiseReduction / 100) * 24); // -48 dB (gentle) to -24 dB (strong)
    const nr = Math.round(6 + (noiseReduction / 100) * 22); // 6..28 dB reduction
    filters.push(`afftdn=nr=${nr}:nf=${nf}:tn=1:om=o`);
    if (noiseReduction >= 55) {
      const s = (0.0005 + ((noiseReduction - 55) / 45) * 0.0022).toFixed(4);
      filters.push(`anlmdn=s=${s}:p=0.002:r=0.006:m=15`);
    }
    stages.push(`Noise Reduction (${Math.round(noiseReduction)}%)`);
  }

  // 4. Noise gate & Breath noise reduction
  if (noiseGate || breathReduction) {
    const threshold = breathReduction ? 0.018 : 0.011;
    const ratio = breathReduction ? 3.2 : 2.2;
    const range = breathReduction ? 0.08 : 0.16;
    filters.push(
      `agate=threshold=${threshold}:ratio=${ratio}:range=${range}:attack=12:release=140:makeup=1`
    );
    stages.push(breathReduction ? "Noise Gate & Breath Reduction" : "Noise Gate");
  }

  // 5. Pitch shift (rubberband preserves formants/natural vocal identity cleanly) + Speed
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

  // 6. Tonal sculpting: Bass, Treble, Warmth, Vocal Clarity, Presence, Brightness
  if (Math.abs(bass) >= 0.25) {
    filters.push(`bass=g=${bass.toFixed(1)}:f=110:w=0.65`);
  }
  if (Math.abs(treble) >= 0.25) {
    filters.push(`treble=g=${treble.toFixed(1)}:f=6500:w=0.65`);
  }
  if (warmth > 5) {
    const g = ((warmth / 100) * 3.8).toFixed(1);
    filters.push(`equalizer=f=185:t=q:w=1.1:g=${g}`);
    stages.push("Vocal Warmth");
  }
  if (vocalClarity > 5) {
    // Carve boxy mud around 320 Hz and gently open 2.8 kHz intelligibility
    const mudCut = (-(vocalClarity / 100) * 3.2).toFixed(1);
    const clarityBoost = ((vocalClarity / 100) * 2.8).toFixed(1);
    filters.push(
      `equalizer=f=320:t=q:w=1.4:g=${mudCut}`,
      `equalizer=f=2800:t=q:w=1.2:g=${clarityBoost}`
    );
    stages.push("Vocal Clarity");
  }
  if (vocalPresence > 5) {
    const g = ((vocalPresence / 100) * 4.2).toFixed(1);
    filters.push(`equalizer=f=3800:t=q:w=1.1:g=${g}`);
    stages.push("Speech Presence");
  }
  if (brightness > 5) {
    const g = ((brightness / 100) * 4.5).toFixed(1);
    filters.push(`equalizer=f=10500:t=q:w=0.85:g=${g}`);
    stages.push("Vocal Air & Brightness");
  }

  // 7. 10-Band Graphic Equalizer
  let eqActive = false;
  for (let i = 0; i < EQ_BAND_FREQS.length; i++) {
    const gain = eqBands[i];
    if (Math.abs(gain) >= 0.2) {
      filters.push(`equalizer=f=${EQ_BAND_FREQS[i]}:t=q:w=1.4:g=${gain.toFixed(1)}`);
      eqActive = true;
    }
  }
  if (eqActive) stages.push("10-Band EQ");

  // 8. De-Esser (tame harsh sibilance around 5.5–8 kHz)
  if (deEsser > 4) {
    const intensity = (0.1 + (deEsser / 100) * 0.72).toFixed(2);
    filters.push(`deesser=i=${intensity}:m=0.5:f=0.5:s=o`);
    stages.push("De-Esser");
  }

  // 9. Broadcast Dynamics Compressor
  if (compression > 4) {
    const threshold = (0.28 - (compression / 100) * 0.21).toFixed(3); // 0.28..0.07
    const ratio = (1.6 + (compression / 100) * 4.4).toFixed(2); // 1.6..6.0
    const makeup = (1.0 + (compression / 100) * 1.4).toFixed(2);
    filters.push(
      `acompressor=threshold=${threshold}:ratio=${ratio}:attack=8:release=110:knee=4:makeup=${makeup}`
    );
    stages.push("Dynamics Compressor");
  }

  // 10. Auto Volume Normalization (EBU R128 broadcast loudness leveling)
  if (autoNormalize) {
    filters.push("loudnorm=I=-16:TP=-1.5:LRA=9");
    stages.push("Auto Loudness (-16 LUFS)");
  }

  // 11. Subtle Studio Reverb & Echo
  if (reverb > 3) {
    const wet = (0.06 + (reverb / 100) * 0.28).toFixed(2);
    const wet2 = (0.04 + (reverb / 100) * 0.18).toFixed(2);
    filters.push(`aecho=0.88:0.86:36|74:${wet}|${wet2}`);
    stages.push("Studio Reverb");
  }
  if (echo > 3) {
    const wet = (0.1 + (echo / 100) * 0.42).toFixed(2);
    filters.push(`aecho=0.85:0.78:210:${wet}`);
    stages.push("Echo Delay");
  }

  // 12. Stereo Enhancement (upmix mono cleanly to dual-channel when requested)
  if (stereoEnhancement > 4) {
    const mlev = 1.0;
    const width = (1.0 + (stereoEnhancement / 100) * 1.35).toFixed(2);
    filters.push("aformat=channel_layouts=stereo", `extrastereo=m=${width}:c=0`, `volume=${mlev}`);
    stages.push("Stereo Widener");
  }

  // 13. Output Volume (0%..200%)
  if (Math.abs(volume - 100) >= 1) {
    const gainLin = (volume / 100).toFixed(3);
    filters.push(`volume=${gainLin}`);
  }

  // 14. Lookahead True-Peak Limiter (prevents clipping/distortion)
  if (limiter) {
    filters.push("alimiter=limit=0.94:attack=4:release=45:level=disabled");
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
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  ext: string;
  durationSeconds: number;
  appliedStages: string[];
}> {
  const inputBuffer = sanitizeBase64Audio(params.audioBase64);
  const format = normalizeFormat(params.outputFormat || "wav");
  const bitrate = normalizeBitrate(params.bitrate);
  const codec = buildOutputCodecArgs(format, bitrate);
  const { filterGraph, appliedStages } = buildPodcastFilterGraph(params.settings || {});

  const inFile = writeTmp(inputBuffer, safeExt(params.mimeType));
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${codec.ext}`);
  if (!outFile.startsWith(TMP_DIR + path.sep)) {
    cleanup([inFile]);
    throw new Error("Invalid output audio path.");
  }

  try {
    const channels = (params.settings?.stereoEnhancement || 0) > 4 ? "2" : "1";
    const args = [
      "-y",
      "-i",
      inFile,
      "-af",
      filterGraph,
      "-ac",
      channels,
      ...codec.args,
      outFile,
    ];

    try {
      await execFileAsync("ffmpeg", args, {
        timeout: 90000,
        maxBuffer: 12 * 1024 * 1024,
      });
    } catch (primaryErr) {
      // If rubberband/anlmdn fails on an unusual codec, retry with clean fallback chain
      const safeGraph = filterGraph
        .replace(/anlmdn=[^,]+,?/g, "")
        .replace(/rubberband=[^,]+/g, () => {
          const p = clamp(params.settings?.pitchShift, -12, 12, 0);
          const s = clamp(params.settings?.speed, 0.5, 2.0, 1.0);
          const parts: string[] = [];
          if (Math.abs(p) >= 0.1) {
            const r = Math.pow(2, p / 12);
            parts.push(`asetrate=${Math.round(48000 * r)}`, "aresample=48000", ...buildAtempoChain(1 / r));
          }
          if (Math.abs(s - 1.0) >= 0.01) parts.push(...buildAtempoChain(s));
          return parts.join(",") || "anull";
        })
        .replace(/,,+/g, ",")
        .replace(/^,|,$/g, "");
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", inFile, "-af", safeGraph, "-ac", channels, ...codec.args, outFile],
        { timeout: 90000, maxBuffer: 12 * 1024 * 1024 }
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
  applyEffects?: boolean;
  settings?: PodcastEnhancementInput;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  ext: string;
  durationSeconds: number;
}> {
  if (params.applyEffects && params.settings) {
    const res = await enhancePodcastAudio({
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      settings: params.settings,
      outputFormat: params.outputFormat,
      bitrate: params.bitrate,
    });
    return {
      buffer: res.buffer,
      mimeType: res.mimeType,
      ext: res.ext,
      durationSeconds: res.durationSeconds,
    };
  }

  const inputBuffer = sanitizeBase64Audio(params.audioBase64);
  const format = normalizeFormat(params.outputFormat);
  const bitrate = normalizeBitrate(params.bitrate);
  const codec = buildOutputCodecArgs(format, bitrate);

  const inFile = writeTmp(inputBuffer, safeExt(params.mimeType));
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${codec.ext}`);
  if (!outFile.startsWith(TMP_DIR + path.sep)) {
    cleanup([inFile]);
    throw new Error("Invalid output audio path.");
  }

  try {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", inFile, ...codec.args, outFile],
      { timeout: 60000, maxBuffer: 12 * 1024 * 1024 }
    );
    const buffer = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer,
      mimeType: codec.mimeType,
      ext: codec.ext,
      durationSeconds,
    };
  } finally {
    cleanup([inFile, outFile]);
  }
}
