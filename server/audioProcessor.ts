import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const AUDIO_ROOT = path.resolve(process.cwd(), ".data", "studio-audio");
const TMP_DIR = path.resolve(AUDIO_ROOT, "tmp");

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

ensureDir(TMP_DIR);

export interface EffectsParams {
  reverb: number; // 0..100
  echo: number; // 0..100
  echoDelayMs: number; // 60..800
  chorus: number; // 0..100
  flanger: number; // 0..100
  pitchShift: number; // -12..12 semitones
  compressor: number; // 0..100
  gainDb: number; // -18..18 dB
  highPassHz: number; // 20..2000 Hz (20 = bypass)
  lowPassHz: number; // 1000..20000 Hz (20000 = bypass)
}

export interface MixClipInput {
  id: string;
  audioBase64: string;
  mimeType?: string;
  startSec: number; // offset on timeline
  trimStartSec: number; // trim from start of source clip
  trimEndSec?: number; // trim end inside source clip (optional)
  gainDb: number; // -24..12
  muted?: boolean;
}

export interface AudiobookChapterInput {
  title: string;
  audioBase64: string;
  mimeType?: string;
}

export interface FfmpegInfo {
  available: boolean;
  version: string;
  encoders: {
    mp3: boolean;
    aac: boolean;
  };
}

let cachedFfmpegInfo: FfmpegInfo | null = null;

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function safeExtFromMime(mimeType?: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("webm")) return ".webm";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("aac")) return ".aac";
  if (m.includes("m4b")) return ".m4b";
  if (m.includes("m4a") || m.includes("x-m4a")) return ".m4a";
  if (m.includes("mp4")) return ".mp4";
  if (m.includes("flac")) return ".flac";
  if (m.includes("amr")) return ".amr";
  if (m.includes("3gp") || m.includes("3gpp")) return ".3gp";
  return ".wav";
}

function writeTempBuffer(buffer: Buffer, ext: string): string {
  ensureDir(TMP_DIR);
  const safeExt = [
    ".wav",
    ".mp3",
    ".webm",
    ".ogg",
    ".opus",
    ".aac",
    ".m4a",
    ".m4b",
    ".mp4",
    ".flac",
    ".amr",
    ".3gp",
    ".txt",
  ].includes(ext)
    ? ext
    : ".wav";
  const filePath = path.resolve(TMP_DIR, `${crypto.randomUUID()}${safeExt}`);
  if (!filePath.startsWith(TMP_DIR + path.sep)) {
    throw new Error("Invalid temporary audio path.");
  }
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

function cleanupFiles(files: string[]) {
  for (const f of files) {
    try {
      if (f && f.startsWith(TMP_DIR + path.sep) && fs.existsSync(f)) {
        fs.unlinkSync(f);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function sanitizeBase64Audio(input: string): Buffer {
  const stripped = input.includes(",") ? input.split(",").pop() || "" : input;
  const cleaned = stripped.replace(/\s+/g, "");
  if (!cleaned) {
    throw new Error("Audio payload is empty.");
  }
  const buf = Buffer.from(cleaned, "base64");
  if (buf.length < 32) {
    throw new Error("Audio payload is too short or corrupted.");
  }
  if (buf.length > 22 * 1024 * 1024) {
    throw new Error("Audio file exceeds the 22 MB processing limit.");
  }
  return buf;
}

export async function detectFfmpeg(): Promise<FfmpegInfo> {
  if (cachedFfmpegInfo) return cachedFfmpegInfo;
  try {
    const { stdout } = await execFileAsync("ffmpeg", ["-version"], {
      timeout: 5000,
    });
    const firstLine = (stdout || "").split("\n")[0] || "ffmpeg";
    const versionMatch = firstLine.match(/ffmpeg version\s+([^\s]+)/i);
    let mp3 = false;
    let aac = false;
    try {
      const enc = await execFileAsync("ffmpeg", ["-encoders"], {
        timeout: 5000,
      });
      mp3 = /libmp3lame/i.test(enc.stdout);
      aac = /\saac\s/i.test(enc.stdout);
    } catch {
      mp3 = true;
      aac = true;
    }
    cachedFfmpegInfo = {
      available: true,
      version: versionMatch ? versionMatch[1] : firstLine.trim(),
      encoders: { mp3, aac },
    };
  } catch {
    cachedFfmpegInfo = {
      available: false,
      version: "not installed",
      encoders: { mp3: false, aac: false },
    };
  }
  return cachedFfmpegInfo;
}

export async function probeDurationSeconds(filePath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 10000 }
    );
    const val = parseFloat((stdout || "").trim());
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
  } catch {
    return 0;
  }
}

export async function getBufferDurationSeconds(
  buffer: Buffer,
  mimeType?: string
): Promise<number> {
  const inFile = writeTempBuffer(buffer, safeExtFromMime(mimeType));
  try {
    return await probeDurationSeconds(inFile);
  } finally {
    cleanupFiles([inFile]);
  }
}

function buildAtempoChain(ratio: number): string[] {
  const filters: string[] = [];
  let remaining = ratio;
  while (remaining < 0.5) {
    filters.push("atempo=0.5");
    remaining /= 0.5;
  }
  while (remaining > 2.0) {
    filters.push("atempo=2.0");
    remaining /= 2.0;
  }
  if (Math.abs(remaining - 1.0) > 0.005) {
    filters.push(`atempo=${remaining.toFixed(4)}`);
  }
  return filters;
}

export function buildEffectsFilterGraph(raw: Partial<EffectsParams>): string {
  const p: EffectsParams = {
    reverb: clamp(raw.reverb, 0, 100, 0),
    echo: clamp(raw.echo, 0, 100, 0),
    echoDelayMs: clamp(raw.echoDelayMs, 60, 800, 240),
    chorus: clamp(raw.chorus, 0, 100, 0),
    flanger: clamp(raw.flanger, 0, 100, 0),
    pitchShift: clamp(raw.pitchShift, -12, 12, 0),
    compressor: clamp(raw.compressor, 0, 100, 0),
    gainDb: clamp(raw.gainDb, -18, 18, 0),
    highPassHz: clamp(raw.highPassHz, 20, 2000, 20),
    lowPassHz: clamp(raw.lowPassHz, 1000, 20000, 20000),
  };

  const filters: string[] = ["aresample=24000"];

  if (p.highPassHz > 25) {
    filters.push(`highpass=f=${Math.round(p.highPassHz)}`);
  }
  if (p.lowPassHz < 19500) {
    filters.push(`lowpass=f=${Math.round(p.lowPassHz)}`);
  }

  if (Math.abs(p.pitchShift) >= 0.25) {
    const ratio = Math.pow(2, p.pitchShift / 12);
    const rate = Math.round(24000 * ratio);
    filters.push(`asetrate=${rate}`, "aresample=24000", ...buildAtempoChain(1 / ratio));
  }

  if (p.chorus > 0) {
    const depth = (0.5 + (p.chorus / 100) * 1.8).toFixed(2);
    const outGain = (0.7 + (p.chorus / 100) * 0.25).toFixed(2);
    const decay = (0.2 + (p.chorus / 100) * 0.3).toFixed(2);
    filters.push(`chorus=0.55:${outGain}:50|60:${decay}|${decay}:0.25|0.35:${depth}|${depth}`);
  }

  if (p.flanger > 0) {
    const delay = (1 + (p.flanger / 100) * 8).toFixed(1);
    const depth = (1 + (p.flanger / 100) * 6).toFixed(1);
    const speed = (0.2 + (p.flanger / 100) * 1.8).toFixed(2);
    filters.push(`flanger=delay=${delay}:depth=${depth}:regen=20:width=75:speed=${speed}`);
  }

  if (p.reverb > 0) {
    const wet1 = (0.12 + (p.reverb / 100) * 0.48).toFixed(2);
    const wet2 = (0.08 + (p.reverb / 100) * 0.32).toFixed(2);
    const wet3 = (0.05 + (p.reverb / 100) * 0.2).toFixed(2);
    filters.push(`aecho=0.8:0.86:45|95|160:${wet1}|${wet2}|${wet3}`);
  }

  if (p.echo > 0) {
    const delay = Math.round(p.echoDelayMs);
    const decay = (0.15 + (p.echo / 100) * 0.55).toFixed(2);
    filters.push(`aecho=0.82:0.88:${delay}:${decay}`);
  }

  if (p.compressor > 0) {
    const ratio = (1.5 + (p.compressor / 100) * 6.5).toFixed(2);
    const threshold = (0.45 - (p.compressor / 100) * 0.3).toFixed(3);
    filters.push(
      `acompressor=threshold=${threshold}:ratio=${ratio}:attack=20:release=220:makeup=1.4`
    );
  }

  if (Math.abs(p.gainDb) >= 0.2) {
    filters.push(`volume=${p.gainDb.toFixed(1)}dB`);
  }

  // Always apply soft limiter to prevent clipping after additive effects
  filters.push("alimiter=limit=0.95:attack=5:release=50");

  return filters.join(",");
}

export async function convertAudioFormat(params: {
  inputBuffer: Buffer;
  inputMimeType?: string;
  outputFormat: "wav" | "mp3" | "m4a";
}): Promise<{ buffer: Buffer; mimeType: string; ext: string; durationSeconds: number }> {
  const inFile = writeTempBuffer(params.inputBuffer, safeExtFromMime(params.inputMimeType));
  const outExt =
    params.outputFormat === "mp3"
      ? ".mp3"
      : params.outputFormat === "m4a"
        ? ".m4a"
        : ".wav";
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${outExt}`);
  try {
    const args: string[] = ["-y", "-i", inFile, "-vn", "-ac", "1"];
    if (params.outputFormat === "mp3") {
      args.push("-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k");
    } else if (params.outputFormat === "m4a") {
      args.push("-ar", "44100", "-c:a", "aac", "-b:a", "128k");
    } else {
      args.push("-ar", "24000", "-c:a", "pcm_s16le");
    }
    args.push(outFile);
    await execFileAsync("ffmpeg", args, { timeout: 60000 });
    const outBuf = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    const mimeType =
      params.outputFormat === "mp3"
        ? "audio/mpeg"
        : params.outputFormat === "m4a"
          ? "audio/mp4"
          : "audio/wav";
    return { buffer: outBuf, mimeType, ext: params.outputFormat, durationSeconds };
  } finally {
    cleanupFiles([inFile, outFile]);
  }
}

export async function applyAudioEffects(params: {
  inputBuffer: Buffer;
  inputMimeType?: string;
  effects: Partial<EffectsParams>;
  outputFormat?: "wav" | "mp3";
}): Promise<{ buffer: Buffer; mimeType: string; durationSeconds: number; filterChain: string }> {
  const format = params.outputFormat === "mp3" ? "mp3" : "wav";
  const inFile = writeTempBuffer(params.inputBuffer, safeExtFromMime(params.inputMimeType));
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}.${format}`);
  const filterChain = buildEffectsFilterGraph(params.effects);

  try {
    const args: string[] = ["-y", "-i", inFile, "-vn", "-af", filterChain, "-ac", "1"];
    if (format === "mp3") {
      args.push("-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k");
    } else {
      args.push("-ar", "24000", "-c:a", "pcm_s16le");
    }
    args.push(outFile);
    await execFileAsync("ffmpeg", args, { timeout: 60000 });
    const outBuf = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer: outBuf,
      mimeType: format === "mp3" ? "audio/mpeg" : "audio/wav",
      durationSeconds,
      filterChain,
    };
  } finally {
    cleanupFiles([inFile, outFile]);
  }
}

export async function mixMultitrackAudio(params: {
  clips: MixClipInput[];
  outputFormat?: "wav" | "mp3";
}): Promise<{ buffer: Buffer; mimeType: string; durationSeconds: number }> {
  const activeClips = params.clips.filter((c) => !c.muted && c.audioBase64);
  if (activeClips.length === 0) {
    throw new Error("Add at least one unmuted audio clip to mix.");
  }
  if (activeClips.length > 24) {
    throw new Error("Maximum 24 clips can be mixed at once.");
  }

  const format = params.outputFormat === "mp3" ? "mp3" : "wav";
  const tempFiles: string[] = [];
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}.${format}`);
  tempFiles.push(outFile);

  try {
    const inputArgs: string[] = [];
    const filterParts: string[] = [];
    const mixLabels: string[] = [];

    for (let i = 0; i < activeClips.length; i++) {
      const clip = activeClips[i];
      const buf = sanitizeBase64Audio(clip.audioBase64);
      const inFile = writeTempBuffer(buf, safeExtFromMime(clip.mimeType));
      tempFiles.push(inFile);
      inputArgs.push("-i", inFile);

      const trimStart = clamp(clip.trimStartSec, 0, 3600, 0);
      const hasTrimEnd =
        typeof clip.trimEndSec === "number" &&
        Number.isFinite(clip.trimEndSec) &&
        clip.trimEndSec > trimStart + 0.05;
      const startMs = Math.round(clamp(clip.startSec, 0, 3600, 0) * 1000);
      const gainDb = clamp(clip.gainDb, -24, 12, 0);

      const stages: string[] = [];
      if (hasTrimEnd) {
        const trimEnd = clamp(clip.trimEndSec, trimStart + 0.05, 3600, trimStart + 1);
        stages.push(`atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)}`);
      } else if (trimStart > 0.01) {
        stages.push(`atrim=start=${trimStart.toFixed(3)}`);
      }
      stages.push("asetpts=PTS-STARTPTS", "aresample=24000", "aformat=sample_fmts=fltp:channel_layouts=mono");
      if (Math.abs(gainDb) >= 0.1) {
        stages.push(`volume=${gainDb.toFixed(1)}dB`);
      }
      if (startMs > 0) {
        stages.push(`adelay=${startMs}|${startMs}`);
      }
      const label = `c${i}`;
      filterParts.push(`[${i}:a]${stages.join(",")}[${label}]`);
      mixLabels.push(`[${label}]`);
    }

    if (mixLabels.length === 1) {
      filterParts.push(`${mixLabels[0]}alimiter=limit=0.95[out]`);
    } else {
      filterParts.push(
        `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[out]`
      );
    }

    const args: string[] = [
      "-y",
      ...inputArgs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      "[out]",
      "-ac",
      "1",
    ];
    if (format === "mp3") {
      args.push("-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k");
    } else {
      args.push("-ar", "24000", "-c:a", "pcm_s16le");
    }
    args.push(outFile);

    await execFileAsync("ffmpeg", args, { timeout: 120000 });
    const outBuf = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer: outBuf,
      mimeType: format === "mp3" ? "audio/mpeg" : "audio/wav",
      durationSeconds,
    };
  } finally {
    cleanupFiles(tempFiles);
  }
}

function escapeFfmetadata(value: string): string {
  return value.replace(/[=;#\\\n\r]/g, (ch) => {
    if (ch === "\n" || ch === "\r") return " ";
    return `\\${ch}`;
  });
}

export async function buildAudiobookExport(params: {
  title: string;
  author?: string;
  chapters: AudiobookChapterInput[];
  outputFormat: "mp3" | "m4b";
}): Promise<{ buffer: Buffer; mimeType: string; ext: string; durationSeconds: number }> {
  if (!params.chapters.length) {
    throw new Error("At least one generated chapter is required to export an audiobook.");
  }

  const tempFiles: string[] = [];
  const normFiles: string[] = [];
  const outExt = params.outputFormat === "m4b" ? ".m4b" : ".mp3";
  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}${outExt}`);
  tempFiles.push(outFile);

  try {
    const chapterMetaLines: string[] = [
      ";FFMETADATA1",
      `title=${escapeFfmetadata(params.title || "Cadence Audiobook")}`,
      `artist=${escapeFfmetadata(params.author || "Cadence AI Voice Studio")}`,
    ];
    let cursorMs = 0;

    for (let i = 0; i < params.chapters.length; i++) {
      const ch = params.chapters[i];
      const buf = sanitizeBase64Audio(ch.audioBase64);
      const rawIn = writeTempBuffer(buf, safeExtFromMime(ch.mimeType));
      const normWav = path.resolve(TMP_DIR, `${crypto.randomUUID()}.wav`);
      tempFiles.push(rawIn, normWav);

      // Normalize every chapter to uniform 24kHz mono PCM so concat is glitch-free
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", rawIn, "-vn", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", normWav],
        { timeout: 60000 }
      );
      const durSec = await probeDurationSeconds(normWav);
      const durMs = Math.max(100, Math.round(durSec * 1000));
      chapterMetaLines.push(
        "[CHAPTER]",
        "TIMEBASE=1/1000",
        `START=${cursorMs}`,
        `END=${cursorMs + durMs}`,
        `title=${escapeFfmetadata(ch.title || `Chapter ${i + 1}`)}`
      );
      cursorMs += durMs;
      normFiles.push(normWav);
    }

    const concatListFile = writeTempBuffer(
      Buffer.from(normFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"), "utf8"),
      ".txt"
    );
    const metaFile = writeTempBuffer(Buffer.from(chapterMetaLines.join("\n"), "utf8"), ".txt");
    tempFiles.push(concatListFile, metaFile);

    const args: string[] = [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListFile,
      "-i",
      metaFile,
      "-map_metadata",
      "1",
      "-map",
      "0:a",
      "-ac",
      "1",
    ];

    if (params.outputFormat === "m4b") {
      args.push("-ar", "44100", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-f", "ipod");
    } else {
      args.push("-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k");
    }
    args.push(outFile);

    await execFileAsync("ffmpeg", args, { timeout: 180000 });
    const outBuf = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer: outBuf,
      mimeType: params.outputFormat === "m4b" ? "audio/mp4" : "audio/mpeg",
      ext: params.outputFormat,
      durationSeconds,
    };
  } finally {
    cleanupFiles(tempFiles);
  }
}

export interface SoundEffectParams {
  prompt: string;
  category?: string;
  durationSec?: number;
  intensity?: number; // 0..100
  reverb?: number; // 0..100
  outputFormat?: "wav" | "mp3";
}

function classifySfxPreset(prompt: string, category?: string): string {
  const text = `${category || ""} ${prompt}`.toLowerCase();
  if (/rain|storm|drizzle|monsoon/.test(text)) return "rain";
  if (/thunder|lightning|rumble/.test(text)) return "thunder";
  if (/ocean|wave|sea|beach|surf/.test(text)) return "ocean";
  if (/wind|breeze|howl|blizzard/.test(text)) return "wind";
  if (/fire|campfire|crackl|flame/.test(text)) return "fire";
  if (/footstep|walk|step|march/.test(text)) return "footsteps";
  if (/drop|bass|impact|boom|explosion|slam|hit|punch/.test(text)) return "impact";
  if (/whoosh|swoosh|sweep|transition|riser|swish/.test(text)) return "whoosh";
  if (/laser|sci-?fi|zap|beam|plasma|ray/.test(text)) return "laser";
  if (/chime|bell|notif|ping|ding|alert|success|ui|magic|sparkle/.test(text)) return "chime";
  if (/click|pop|button|tap|type|keyboard/.test(text)) return "click";
  if (/heart|pulse|beat/.test(text)) return "heartbeat";
  if (/alarm|siren|horn|beep/.test(text)) return "alarm";
  if (/applause|crowd|cheer|stadium/.test(text)) return "applause";
  return "ambient";
}

export async function synthesizeSoundEffect(
  params: SoundEffectParams
): Promise<{
  buffer: Buffer;
  mimeType: string;
  durationSeconds: number;
  preset: string;
}> {
  const dur = clamp(params.durationSec, 1, 15, 4);
  const intensity = clamp(params.intensity, 10, 100, 75) / 100;
  const reverb = clamp(params.reverb, 0, 100, 35) / 100;
  const format = params.outputFormat === "mp3" ? "mp3" : "wav";
  const preset = classifySfxPreset(params.prompt, params.category);

  const outFile = path.resolve(TMP_DIR, `${crypto.randomUUID()}.${format}`);
  const fadeOutStart = Math.max(0.1, dur - Math.min(0.6, dur * 0.25)).toFixed(2);
  const vol = (0.35 + intensity * 0.55).toFixed(2);
  const wet1 = (0.1 + reverb * 0.45).toFixed(2);
  const wet2 = (0.06 + reverb * 0.28).toFixed(2);
  const reverbTail = reverb > 0.08 ? `,aecho=0.8:0.86:55|130:${wet1}|${wet2}` : "";

  let sourceExpr = "";
  let filterExpr = "";

  switch (preset) {
    case "rain":
      sourceExpr = `anoisesrc=d=${dur}:c=pink:r=24000:a=0.55`;
      filterExpr = `bandpass=f=2400:width_type=h:w=3600,tremolo=f=3.2:d=0.22,highpass=f=260,afade=t=in:st=0:d=0.35,afade=t=out:st=${fadeOutStart}:d=0.5${reverbTail},volume=${vol}`;
      break;
    case "thunder":
      sourceExpr = `anoisesrc=d=${dur}:c=brown:r=24000:a=0.95`;
      filterExpr = `lowpass=f=260,tremolo=f=1.3:d=0.6,acompressor=threshold=0.25:ratio=4,afade=t=in:st=0:d=0.06,afade=t=out:st=${Math.max(0.15, dur * 0.35).toFixed(2)}:d=${Math.max(0.4, dur * 0.65).toFixed(2)}${reverbTail},volume=${vol}`;
      break;
    case "ocean":
      sourceExpr = `anoisesrc=d=${dur}:c=brown:r=24000:a=0.8`;
      filterExpr = `lowpass=f=900,tremolo=f=0.28:d=0.72,afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutStart}:d=0.6${reverbTail},volume=${vol}`;
      break;
    case "wind":
      sourceExpr = `anoisesrc=d=${dur}:c=pink:r=24000:a=0.65`;
      filterExpr = `bandpass=f=520:width_type=h:w=580,flanger=delay=4:depth=6:regen=30:width=80:speed=0.35,tremolo=f=0.55:d=0.45,afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.5${reverbTail},volume=${vol}`;
      break;
    case "fire":
      sourceExpr = `anoisesrc=d=${dur}:c=brown:r=24000:a=0.6`;
      filterExpr = `bandpass=f=1100:width_type=h:w=1800,tremolo=f=11:d=0.68,afade=t=in:st=0:d=0.25,afade=t=out:st=${fadeOutStart}:d=0.4${reverbTail},volume=${vol}`;
      break;
    case "footsteps":
      sourceExpr = `anoisesrc=d=${dur}:c=brown:r=24000:a=0.85`;
      filterExpr = `bandpass=f=320:width_type=h:w=420,aeval='val(0)*max(0,sin(2*PI*1.9*t))*pow(max(0,sin(2*PI*1.9*t)),4)',afade=t=out:st=${fadeOutStart}:d=0.25${reverbTail},volume=${(Number(vol) * 1.4).toFixed(2)}`;
      break;
    case "impact":
      sourceExpr = `aevalsrc='(sin(2*PI*(110*exp(-3.2*t)+34)*t)*0.85+(random(0)*2-1)*exp(-9*t)*0.45)*exp(-${(1.8 / Math.max(0.6, dur / 2)).toFixed(2)}*t)':s=24000:d=${dur}`;
      filterExpr = `lowpass=f=1800,acompressor=threshold=0.3:ratio=4,afade=t=out:st=${fadeOutStart}:d=0.35${reverbTail},volume=${vol}`;
      break;
    case "whoosh":
      sourceExpr = `anoisesrc=d=${dur}:c=pink:r=24000:a=0.85`;
      filterExpr = `bandpass=f=1100:width_type=h:w=1400,flanger=delay=2:depth=8:regen=25:width=90:speed=${(1 / Math.max(0.8, dur * 0.6)).toFixed(2)},afade=t=in:st=0:d=${(dur * 0.45).toFixed(2)},afade=t=out:st=${(dur * 0.45).toFixed(2)}:d=${(dur * 0.55).toFixed(2)}${reverbTail},volume=${vol}`;
      break;
    case "laser":
      sourceExpr = `aevalsrc='sin(2*PI*(1800*exp(-5*t)+180)*t)*exp(-2.2*t)':s=24000:d=${dur}`;
      filterExpr = `chorus=0.6:0.8:35:0.3:0.3:1.2,afade=t=out:st=${fadeOutStart}:d=0.2${reverbTail},volume=${vol}`;
      break;
    case "chime":
      sourceExpr = `aevalsrc='(sin(2*PI*587.33*t)*0.45+sin(2*PI*880*t)*0.3+sin(2*PI*1174.66*t)*0.22+sin(2*PI*1760*t)*0.12)*exp(-1.6*t)':s=24000:d=${dur}`;
      filterExpr = `afade=t=in:st=0:d=0.015,afade=t=out:st=${fadeOutStart}:d=0.3${reverbTail},volume=${vol}`;
      break;
    case "click":
      sourceExpr = `aevalsrc='(sin(2*PI*920*t)*0.7+sin(2*PI*1840*t)*0.3)*exp(-28*t)':s=24000:d=${dur}`;
      filterExpr = `highpass=f=180,afade=t=out:st=${fadeOutStart}:d=0.1,volume=${vol}`;
      break;
    case "heartbeat":
      sourceExpr = `aevalsrc='sin(2*PI*56*t)*(exp(-18*mod(t,0.95))+0.65*exp(-18*max(0,mod(t,0.95)-0.22))*(mod(t,0.95)>=0.22))':s=24000:d=${dur}`;
      filterExpr = `lowpass=f=180,afade=t=out:st=${fadeOutStart}:d=0.25,volume=${(Number(vol) * 1.15).toFixed(2)}`;
      break;
    case "alarm":
      sourceExpr = `aevalsrc='sin(2*PI*(620+280*sin(2*PI*2.4*t))*t)*0.55':s=24000:d=${dur}`;
      filterExpr = `afade=t=in:st=0:d=0.05,afade=t=out:st=${fadeOutStart}:d=0.25${reverbTail},volume=${vol}`;
      break;
    case "applause":
      sourceExpr = `anoisesrc=d=${dur}:c=white:r=24000:a=0.6`;
      filterExpr = `bandpass=f=1450:width_type=h:w=1800,tremolo=f=14:d=0.58,afade=t=in:st=0:d=0.3,afade=t=out:st=${fadeOutStart}:d=0.55${reverbTail},volume=${vol}`;
      break;
    default:
      sourceExpr = `aevalsrc='(sin(2*PI*196*t)*0.35+sin(2*PI*293.66*t)*0.25+sin(2*PI*392*t)*0.18+sin(2*PI*246.94*t)*0.12)*(0.7+0.3*sin(2*PI*0.35*t))':s=24000:d=${dur}`;
      filterExpr = `lowpass=f=2200,chorus=0.6:0.8:50|60:0.35|0.3:0.25|0.35:1.6|1.8,afade=t=in:st=0:d=0.45,afade=t=out:st=${fadeOutStart}:d=0.65${reverbTail},volume=${vol}`;
      break;
  }

  filterExpr += ",alimiter=limit=0.95:attack=5:release=50";

  try {
    const args: string[] = [
      "-y",
      "-f",
      "lavfi",
      "-i",
      sourceExpr,
      "-af",
      filterExpr,
      "-ac",
      "1",
    ];
    if (format === "mp3") {
      args.push("-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k");
    } else {
      args.push("-ar", "24000", "-c:a", "pcm_s16le");
    }
    args.push(outFile);
    await execFileAsync("ffmpeg", args, { timeout: 30000 });
    const buffer = fs.readFileSync(outFile);
    const durationSeconds = await probeDurationSeconds(outFile);
    return {
      buffer,
      mimeType: format === "mp3" ? "audio/mpeg" : "audio/wav",
      durationSeconds: durationSeconds || dur,
      preset,
    };
  } finally {
    cleanupFiles([outFile]);
  }
}
