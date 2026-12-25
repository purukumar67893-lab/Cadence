import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DATA_DIR = path.resolve(process.cwd(), ".data");
const AUDIO_STORE_DIR = path.resolve(DATA_DIR, "studio-audio", "files");
const DB_PATH = path.resolve(DATA_DIR, "cadence-studio.db");

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(AUDIO_STORE_DIR)) fs.mkdirSync(AUDIO_STORE_DIR, { recursive: true });
}

ensureDirs();

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS voice_profiles (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    kind TEXT NOT NULL, -- 'clone' | 'design' | 'custom'
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    gemini_voice TEXT NOT NULL,
    category TEXT NOT NULL,
    gender TEXT NOT NULL,
    accent TEXT NOT NULL,
    age_range TEXT NOT NULL,
    tone_summary TEXT NOT NULL,
    default_style TEXT NOT NULL,
    sample_text TEXT NOT NULL,
    language TEXT NOT NULL,
    design_prompt TEXT,
    ref_audio_file TEXT,
    ref_mime_type TEXT,
    consent_accepted_at TEXT,
    analysis_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_voice_profiles_uid ON voice_profiles(uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS generation_history (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    mode TEXT NOT NULL,
    title TEXT NOT NULL,
    text TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    voice_name TEXT NOT NULL,
    secondary_voice_name TEXT,
    model TEXT NOT NULL,
    style TEXT NOT NULL,
    char_count INTEGER NOT NULL,
    duration_seconds REAL NOT NULL,
    audio_file TEXT,
    mime_type TEXT NOT NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    settings_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_gen_history_uid ON generation_history(uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS audio_presets (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    name TEXT NOT NULL,
    effects_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_audio_presets_uid ON audio_presets(uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS podcast_presets (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    params_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_podcast_presets_uid ON podcast_presets(uid, updated_at DESC);

  CREATE TABLE IF NOT EXISTS audiobooks (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    chapters_json TEXT NOT NULL,
    output_format TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_audiobooks_uid ON audiobooks(uid, updated_at DESC);

  CREATE TABLE IF NOT EXISTS stt_transcripts (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    language TEXT NOT NULL,
    transcript_text TEXT NOT NULL,
    segments_json TEXT NOT NULL,
    audio_file TEXT,
    mime_type TEXT,
    duration_seconds REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_stt_uid ON stt_transcripts(uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS user_settings (
    uid TEXT PRIMARY KEY,
    settings_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function safeAudioPath(fileName: string): string {
  const base = path.basename(fileName);
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) {
    throw new Error("Invalid audio filename.");
  }
  const full = path.resolve(AUDIO_STORE_DIR, base);
  if (!full.startsWith(AUDIO_STORE_DIR + path.sep)) {
    throw new Error("Access outside audio store denied.");
  }
  return full;
}

export function saveStoredAudio(buffer: Buffer, ext: string): string {
  ensureDirs();
  const safeExt = [".wav", ".mp3", ".webm", ".ogg", ".m4a", ".m4b", ".flac"].includes(ext)
    ? ext
    : ".wav";
  const filename = `${crypto.randomUUID()}${safeExt}`;
  const full = safeAudioPath(filename);
  fs.writeFileSync(full, buffer);
  return filename;
}

export function readStoredAudioBase64(filename?: string | null): string | undefined {
  if (!filename) return undefined;
  try {
    const full = safeAudioPath(filename);
    if (!fs.existsSync(full)) return undefined;
    return fs.readFileSync(full).toString("base64");
  } catch {
    return undefined;
  }
}

export function readStoredAudioBuffer(filename?: string | null): Buffer | null {
  if (!filename) return null;
  try {
    const full = safeAudioPath(filename);
    if (!fs.existsSync(full)) return null;
    return fs.readFileSync(full);
  } catch {
    return null;
  }
}

export function deleteStoredAudio(filename?: string | null) {
  if (!filename) return;
  try {
    const full = safeAudioPath(filename);
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  } catch {
    // Ignore delete failures
  }
}

// --- Voice Profiles ---
export interface VoiceProfileRow {
  id: string;
  uid: string;
  kind: "clone" | "design" | "custom";
  name: string;
  description: string;
  geminiVoice: string;
  category: string;
  gender: "Female" | "Male" | "Neutral";
  accent: string;
  ageRange: string;
  toneSummary: string;
  defaultStyle: string;
  sampleText: string;
  language: string;
  designPrompt?: string;
  hasReferenceAudio: boolean;
  refMimeType?: string;
  consentAcceptedAt?: string;
  analysis?: Record<string, unknown>;
  createdAt: string;
}

function mapVoiceRow(row: Record<string, unknown>): VoiceProfileRow {
  let analysis: Record<string, unknown> | undefined;
  if (typeof row.analysis_json === "string" && row.analysis_json) {
    try {
      analysis = JSON.parse(row.analysis_json) as Record<string, unknown>;
    } catch {
      analysis = undefined;
    }
  }
  return {
    id: String(row.id),
    uid: String(row.uid),
    kind: (row.kind === "clone" || row.kind === "design" ? row.kind : "custom"),
    name: String(row.name),
    description: String(row.description),
    geminiVoice: String(row.gemini_voice),
    category: String(row.category),
    gender:
      row.gender === "Female" || row.gender === "Male" ? row.gender : "Neutral",
    accent: String(row.accent),
    ageRange: String(row.age_range),
    toneSummary: String(row.tone_summary),
    defaultStyle: String(row.default_style),
    sampleText: String(row.sample_text),
    language: String(row.language),
    designPrompt: row.design_prompt ? String(row.design_prompt) : undefined,
    hasReferenceAudio: Boolean(row.ref_audio_file),
    refMimeType: row.ref_mime_type ? String(row.ref_mime_type) : undefined,
    consentAcceptedAt: row.consent_accepted_at
      ? String(row.consent_accepted_at)
      : undefined,
    analysis,
    createdAt: String(row.created_at),
  };
}

export function listVoiceProfiles(uid: string): VoiceProfileRow[] {
  const stmt = db.prepare(
    "SELECT * FROM voice_profiles WHERE uid = ? ORDER BY created_at DESC LIMIT 200"
  );
  const rows = stmt.all(uid) as Array<Record<string, unknown>>;
  return rows.map(mapVoiceRow);
}

export function createVoiceProfileRecord(params: {
  id?: string;
  uid: string;
  kind: "clone" | "design" | "custom";
  name: string;
  description: string;
  geminiVoice: string;
  category: string;
  gender: "Female" | "Male" | "Neutral";
  accent: string;
  ageRange: string;
  toneSummary: string;
  defaultStyle: string;
  sampleText: string;
  language: string;
  designPrompt?: string;
  refAudioFile?: string;
  refMimeType?: string;
  consentAcceptedAt?: string;
  analysis?: Record<string, unknown>;
}): VoiceProfileRow {
  const id = params.id || `vp-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO voice_profiles (
      id, uid, kind, name, description, gemini_voice, category, gender,
      accent, age_range, tone_summary, default_style, sample_text, language,
      design_prompt, ref_audio_file, ref_mime_type, consent_accepted_at,
      analysis_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    id,
    params.uid,
    params.kind,
    params.name,
    params.description,
    params.geminiVoice,
    params.category,
    params.gender,
    params.accent,
    params.ageRange,
    params.toneSummary,
    params.defaultStyle,
    params.sampleText,
    params.language,
    params.designPrompt || null,
    params.refAudioFile || null,
    params.refMimeType || null,
    params.consentAcceptedAt || null,
    params.analysis ? JSON.stringify(params.analysis) : null,
    now
  );
  return {
    id,
    uid: params.uid,
    kind: params.kind,
    name: params.name,
    description: params.description,
    geminiVoice: params.geminiVoice,
    category: params.category,
    gender: params.gender,
    accent: params.accent,
    ageRange: params.ageRange,
    toneSummary: params.toneSummary,
    defaultStyle: params.defaultStyle,
    sampleText: params.sampleText,
    language: params.language,
    designPrompt: params.designPrompt,
    hasReferenceAudio: Boolean(params.refAudioFile),
    refMimeType: params.refMimeType,
    consentAcceptedAt: params.consentAcceptedAt,
    analysis: params.analysis,
    createdAt: now,
  };
}

export function deleteVoiceProfileRecord(uid: string, id: string): boolean {
  const getStmt = db.prepare(
    "SELECT ref_audio_file FROM voice_profiles WHERE id = ? AND uid = ?"
  );
  const existing = getStmt.get(id, uid) as { ref_audio_file?: string } | undefined;
  if (!existing) return false;
  if (existing.ref_audio_file) {
    deleteStoredAudio(existing.ref_audio_file);
  }
  const delStmt = db.prepare("DELETE FROM voice_profiles WHERE id = ? AND uid = ?");
  delStmt.run(id, uid);
  return true;
}

export function getVoiceProfileRefAudio(
  uid: string,
  id: string
): { buffer: Buffer; mimeType: string } | null {
  const stmt = db.prepare(
    "SELECT ref_audio_file, ref_mime_type FROM voice_profiles WHERE id = ? AND uid = ?"
  );
  const row = stmt.get(id, uid) as
    | { ref_audio_file?: string; ref_mime_type?: string }
    | undefined;
  if (!row?.ref_audio_file) return null;
  const buffer = readStoredAudioBuffer(row.ref_audio_file);
  if (!buffer) return null;
  return { buffer, mimeType: row.ref_mime_type || "audio/wav" };
}

export function purgeUserVoiceData(uid: string): number {
  const rows = db
    .prepare("SELECT id, ref_audio_file FROM voice_profiles WHERE uid = ? AND kind = 'clone'")
    .all(uid) as Array<{ id: string; ref_audio_file?: string }>;
  for (const r of rows) {
    if (r.ref_audio_file) deleteStoredAudio(r.ref_audio_file);
  }
  db.prepare("DELETE FROM voice_profiles WHERE uid = ? AND kind = 'clone'").run(uid);
  return rows.length;
}

// --- Generation History ---
export interface HistoryRow {
  id: string;
  mode: "single" | "dialogue" | "agent" | "effects" | "audiobook" | "story";
  title: string;
  text: string;
  voiceId: string;
  voiceName: string;
  secondaryVoiceName?: string;
  model: string;
  style: string;
  characterCount: number;
  durationSeconds: number;
  mimeType: string;
  hasAudio: boolean;
  isFavorite: boolean;
  createdAt: string;
  settings?: Record<string, unknown>;
}

function mapHistoryRow(row: Record<string, unknown>): HistoryRow {
  let settings: Record<string, unknown> | undefined;
  if (typeof row.settings_json === "string" && row.settings_json) {
    try {
      settings = JSON.parse(row.settings_json) as Record<string, unknown>;
    } catch {
      settings = undefined;
    }
  }
  const modeVal = String(row.mode);
  const mode: HistoryRow["mode"] =
    modeVal === "dialogue" ||
    modeVal === "agent" ||
    modeVal === "effects" ||
    modeVal === "audiobook" ||
    modeVal === "story"
      ? modeVal
      : "single";
  return {
    id: String(row.id),
    mode,
    title: String(row.title),
    text: String(row.text),
    voiceId: String(row.voice_id),
    voiceName: String(row.voice_name),
    secondaryVoiceName: row.secondary_voice_name
      ? String(row.secondary_voice_name)
      : undefined,
    model: String(row.model),
    style: String(row.style),
    characterCount: Number(row.char_count) || 0,
    durationSeconds: Number(row.duration_seconds) || 0,
    mimeType: String(row.mime_type || "audio/wav"),
    hasAudio: Boolean(row.audio_file),
    isFavorite: Number(row.is_favorite) === 1,
    createdAt: String(row.created_at),
    settings,
  };
}

export function listHistory(uid: string): HistoryRow[] {
  const rows = db
    .prepare("SELECT * FROM generation_history WHERE uid = ? ORDER BY created_at DESC LIMIT 120")
    .all(uid) as Array<Record<string, unknown>>;
  return rows.map(mapHistoryRow);
}

export function saveHistoryRecord(params: {
  id?: string;
  uid: string;
  mode: HistoryRow["mode"];
  title: string;
  text: string;
  voiceId: string;
  voiceName: string;
  secondaryVoiceName?: string;
  model: string;
  style: string;
  characterCount: number;
  durationSeconds: number;
  audioBuffer?: Buffer;
  mimeType: string;
  settings?: Record<string, unknown>;
}): HistoryRow {
  const id = params.id || `gen-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const ext = params.mimeType.includes("mpeg") ? ".mp3" : ".wav";
  const audioFile = params.audioBuffer ? saveStoredAudio(params.audioBuffer, ext) : null;

  db.prepare(`
    INSERT INTO generation_history (
      id, uid, mode, title, text, voice_id, voice_name, secondary_voice_name,
      model, style, char_count, duration_seconds, audio_file, mime_type,
      is_favorite, settings_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    params.uid,
    params.mode,
    params.title.slice(0, 140),
    params.text.slice(0, 10000),
    params.voiceId,
    params.voiceName.slice(0, 80),
    params.secondaryVoiceName ? params.secondaryVoiceName.slice(0, 80) : null,
    params.model,
    params.style.slice(0, 600),
    params.characterCount,
    params.durationSeconds,
    audioFile,
    params.mimeType,
    params.settings ? JSON.stringify(params.settings) : null,
    now
  );

  // Trim oldest non-favorite records past 120 to bound disk usage
  const overflow = db
    .prepare(
      `SELECT id, audio_file FROM generation_history
       WHERE uid = ? AND is_favorite = 0
       ORDER BY created_at DESC LIMIT -1 OFFSET 100`
    )
    .all(params.uid) as Array<{ id: string; audio_file?: string }>;
  for (const row of overflow) {
    if (row.audio_file) deleteStoredAudio(row.audio_file);
    db.prepare("DELETE FROM generation_history WHERE id = ? AND uid = ?").run(row.id, params.uid);
  }

  return {
    id,
    mode: params.mode,
    title: params.title.slice(0, 140),
    text: params.text.slice(0, 10000),
    voiceId: params.voiceId,
    voiceName: params.voiceName.slice(0, 80),
    secondaryVoiceName: params.secondaryVoiceName,
    model: params.model,
    style: params.style.slice(0, 600),
    characterCount: params.characterCount,
    durationSeconds: params.durationSeconds,
    mimeType: params.mimeType,
    hasAudio: Boolean(audioFile),
    isFavorite: false,
    createdAt: now,
    settings: params.settings,
  };
}

export function getHistoryAudio(
  uid: string,
  id: string
): { buffer: Buffer; mimeType: string; voiceName: string } | null {
  const row = db
    .prepare(
      "SELECT audio_file, mime_type, voice_name FROM generation_history WHERE id = ? AND uid = ?"
    )
    .get(id, uid) as
    | { audio_file?: string; mime_type?: string; voice_name?: string }
    | undefined;
  if (!row?.audio_file) return null;
  const buffer = readStoredAudioBuffer(row.audio_file);
  if (!buffer) return null;
  return {
    buffer,
    mimeType: row.mime_type || "audio/wav",
    voiceName: row.voice_name || "voice",
  };
}

export function toggleHistoryFavorite(
  uid: string,
  id: string,
  isFavorite: boolean
): boolean {
  const result = db
    .prepare("UPDATE generation_history SET is_favorite = ? WHERE id = ? AND uid = ?")
    .run(isFavorite ? 1 : 0, id, uid);
  return Number(result.changes) > 0;
}

export function deleteHistoryRecord(uid: string, id: string): boolean {
  const existing = db
    .prepare("SELECT audio_file FROM generation_history WHERE id = ? AND uid = ?")
    .get(id, uid) as { audio_file?: string } | undefined;
  if (!existing) return false;
  if (existing.audio_file) deleteStoredAudio(existing.audio_file);
  db.prepare("DELETE FROM generation_history WHERE id = ? AND uid = ?").run(id, uid);
  return true;
}

// --- Audio Effects Presets ---
export interface PresetRow {
  id: string;
  name: string;
  effects: Record<string, number>;
  createdAt: string;
}

export function listAudioPresets(uid: string): PresetRow[] {
  const rows = db
    .prepare("SELECT * FROM audio_presets WHERE uid = ? ORDER BY created_at DESC LIMIT 60")
    .all(uid) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    effects: JSON.parse(String(r.effects_json)) as Record<string, number>,
    createdAt: String(r.created_at),
  }));
}

export function saveAudioPreset(
  uid: string,
  name: string,
  effects: Record<string, number>
): PresetRow {
  const id = `fx-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO audio_presets (id, uid, name, effects_json, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, uid, name.slice(0, 64), JSON.stringify(effects), now);
  return { id, name: name.slice(0, 64), effects, createdAt: now };
}

export function deleteAudioPreset(uid: string, id: string): boolean {
  const res = db
    .prepare("DELETE FROM audio_presets WHERE id = ? AND uid = ?")
    .run(id, uid);
  return Number(res.changes) > 0;
}

// --- Podcast Studio Custom Voice Presets ---
export interface PodcastPresetRow {
  id: string;
  name: string;
  description: string;
  params: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export function listPodcastPresets(uid: string): PodcastPresetRow[] {
  const rows = db
    .prepare(
      "SELECT * FROM podcast_presets WHERE uid = ? ORDER BY updated_at DESC LIMIT 100"
    )
    .all(uid) as Array<Record<string, unknown>>;
  return rows.map((r) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(String(r.params_json || "{}")) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    return {
      id: String(r.id),
      name: String(r.name),
      description: String(r.description || ""),
      params: parsed,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });
}

export function createPodcastPreset(
  uid: string,
  name: string,
  description: string,
  params: Record<string, unknown>
): PodcastPresetRow {
  const id = `podp-${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const safeName = name.trim().slice(0, 64);
  const safeDesc = description.trim().slice(0, 200);
  db.prepare(
    "INSERT INTO podcast_presets (id, uid, name, description, params_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(id, uid, safeName, safeDesc, JSON.stringify(params), now, now);
  return {
    id,
    name: safeName,
    description: safeDesc,
    params,
    createdAt: now,
    updatedAt: now,
  };
}

export function updatePodcastPreset(
  uid: string,
  id: string,
  updates: { name?: string; description?: string; params?: Record<string, unknown> }
): PodcastPresetRow | null {
  const existing = db
    .prepare("SELECT * FROM podcast_presets WHERE id = ? AND uid = ?")
    .get(id, uid) as Record<string, unknown> | undefined;
  if (!existing) return null;

  const nextName =
    typeof updates.name === "string" && updates.name.trim()
      ? updates.name.trim().slice(0, 64)
      : String(existing.name);
  const nextDesc =
    typeof updates.description === "string"
      ? updates.description.trim().slice(0, 200)
      : String(existing.description || "");
  let existingParams: Record<string, unknown> = {};
  try {
    existingParams = JSON.parse(String(existing.params_json || "{}")) as Record<string, unknown>;
  } catch {
    existingParams = {};
  }
  const nextParams =
    updates.params && typeof updates.params === "object"
      ? updates.params
      : existingParams;
  const now = new Date().toISOString();

  db.prepare(
    "UPDATE podcast_presets SET name = ?, description = ?, params_json = ?, updated_at = ? WHERE id = ? AND uid = ?"
  ).run(nextName, nextDesc, JSON.stringify(nextParams), now, id, uid);

  return {
    id,
    name: nextName,
    description: nextDesc,
    params: nextParams,
    createdAt: String(existing.created_at),
    updatedAt: now,
  };
}

export function deletePodcastPreset(uid: string, id: string): boolean {
  const res = db
    .prepare("DELETE FROM podcast_presets WHERE id = ? AND uid = ?")
    .run(id, uid);
  return Number(res.changes) > 0;
}

// --- STT Transcripts ---
export interface TranscriptRow {
  id: string;
  title: string;
  language: string;
  transcriptText: string;
  segments: Array<{ startSec: number; endSec: number; text: string }>;
  durationSeconds: number;
  hasAudio: boolean;
  mimeType?: string;
  createdAt: string;
}

export function listTranscripts(uid: string): TranscriptRow[] {
  const rows = db
    .prepare("SELECT * FROM stt_transcripts WHERE uid = ? ORDER BY created_at DESC LIMIT 50")
    .all(uid) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    language: String(r.language),
    transcriptText: String(r.transcript_text),
    segments: JSON.parse(String(r.segments_json || "[]")),
    durationSeconds: Number(r.duration_seconds) || 0,
    hasAudio: Boolean(r.audio_file),
    mimeType: r.mime_type ? String(r.mime_type) : undefined,
    createdAt: String(r.created_at),
  }));
}

export function saveTranscriptRecord(params: {
  uid: string;
  title: string;
  language: string;
  transcriptText: string;
  segments: Array<{ startSec: number; endSec: number; text: string }>;
  audioBuffer?: Buffer;
  mimeType?: string;
  durationSeconds: number;
}): TranscriptRow {
  const id = `stt-${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const ext = params.mimeType?.includes("webm")
    ? ".webm"
    : params.mimeType?.includes("mpeg")
      ? ".mp3"
      : params.mimeType?.includes("mp4")
        ? ".m4a"
        : params.mimeType?.includes("ogg")
          ? ".ogg"
          : ".wav";
  const audioFile = params.audioBuffer ? saveStoredAudio(params.audioBuffer, ext) : null;

  db.prepare(`
    INSERT INTO stt_transcripts (
      id, uid, title, language, transcript_text, segments_json,
      audio_file, mime_type, duration_seconds, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.uid,
    params.title.slice(0, 100),
    params.language.slice(0, 40),
    params.transcriptText,
    JSON.stringify(params.segments),
    audioFile,
    params.mimeType || "audio/wav",
    params.durationSeconds,
    now
  );

  return {
    id,
    title: params.title.slice(0, 100),
    language: params.language.slice(0, 40),
    transcriptText: params.transcriptText,
    segments: params.segments,
    durationSeconds: params.durationSeconds,
    hasAudio: Boolean(audioFile),
    mimeType: params.mimeType || "audio/wav",
    createdAt: now,
  };
}

export function getTranscriptAudio(
  uid: string,
  id: string
): { buffer: Buffer; mimeType: string } | null {
  const row = db
    .prepare("SELECT audio_file, mime_type FROM stt_transcripts WHERE id = ? AND uid = ?")
    .get(id, uid) as { audio_file?: string; mime_type?: string } | undefined;
  if (!row?.audio_file) return null;
  const buffer = readStoredAudioBuffer(row.audio_file);
  if (!buffer) return null;
  return { buffer, mimeType: row.mime_type || "audio/wav" };
}

export function deleteTranscriptRecord(uid: string, id: string): boolean {
  const row = db
    .prepare("SELECT audio_file FROM stt_transcripts WHERE id = ? AND uid = ?")
    .get(id, uid) as { audio_file?: string } | undefined;
  if (!row) return false;
  if (row.audio_file) deleteStoredAudio(row.audio_file);
  db.prepare("DELETE FROM stt_transcripts WHERE id = ? AND uid = ?").run(id, uid);
  return true;
}

// --- Audiobooks ---
export interface SavedAudiobookRow {
  id: string;
  title: string;
  author: string;
  chapters: Array<{
    id: string;
    title: string;
    text: string;
    voiceId: string;
    emotion: string;
    durationSeconds?: number;
  }>;
  outputFormat: "mp3" | "m4b";
  updatedAt: string;
  createdAt: string;
}

export function listAudiobooks(uid: string): SavedAudiobookRow[] {
  const rows = db
    .prepare("SELECT * FROM audiobooks WHERE uid = ? ORDER BY updated_at DESC LIMIT 30")
    .all(uid) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    author: String(r.author),
    chapters: JSON.parse(String(r.chapters_json || "[]")),
    outputFormat: r.output_format === "m4b" ? "m4b" : "mp3",
    updatedAt: String(r.updated_at),
    createdAt: String(r.created_at),
  }));
}

export function saveAudiobookProject(params: {
  id?: string;
  uid: string;
  title: string;
  author: string;
  chapters: SavedAudiobookRow["chapters"];
  outputFormat: "mp3" | "m4b";
}): SavedAudiobookRow {
  const now = new Date().toISOString();
  const id = params.id || `book-${crypto.randomUUID().slice(0, 10)}`;
  const existing = db
    .prepare("SELECT created_at FROM audiobooks WHERE id = ? AND uid = ?")
    .get(id, params.uid) as { created_at?: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE audiobooks SET title = ?, author = ?, chapters_json = ?, output_format = ?, updated_at = ?
      WHERE id = ? AND uid = ?
    `).run(
      params.title.slice(0, 120),
      params.author.slice(0, 80),
      JSON.stringify(params.chapters),
      params.outputFormat,
      now,
      id,
      params.uid
    );
    return {
      id,
      title: params.title.slice(0, 120),
      author: params.author.slice(0, 80),
      chapters: params.chapters,
      outputFormat: params.outputFormat,
      updatedAt: now,
      createdAt: existing.created_at || now,
    };
  }

  db.prepare(`
    INSERT INTO audiobooks (id, uid, title, author, chapters_json, output_format, updated_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.uid,
    params.title.slice(0, 120),
    params.author.slice(0, 80),
    JSON.stringify(params.chapters),
    params.outputFormat,
    now,
    now
  );

  return {
    id,
    title: params.title.slice(0, 120),
    author: params.author.slice(0, 80),
    chapters: params.chapters,
    outputFormat: params.outputFormat,
    updatedAt: now,
    createdAt: now,
  };
}

export function deleteAudiobookProject(uid: string, id: string): boolean {
  const res = db.prepare("DELETE FROM audiobooks WHERE id = ? AND uid = ?").run(id, uid);
  return Number(res.changes) > 0;
}

// --- User Studio Settings ---
export interface StoredStudioSettings {
  defaultLanguage: string;
  defaultExportFormat: "wav" | "mp3" | "m4b";
  defaultTheme: "dark" | "light";
  defaultVoiceId: string;
  audioQuality: "standard" | "high" | "master";
  showAiDisclosure: boolean;
}

export const DEFAULT_STUDIO_SETTINGS: StoredStudioSettings = {
  defaultLanguage: "Auto-detect",
  defaultExportFormat: "mp3",
  defaultTheme: "dark",
  defaultVoiceId: "roger",
  audioQuality: "high",
  showAiDisclosure: true,
};

export function getUserSettings(uid: string): StoredStudioSettings {
  const row = db
    .prepare("SELECT settings_json FROM user_settings WHERE uid = ?")
    .get(uid) as { settings_json?: string } | undefined;
  if (!row?.settings_json) return { ...DEFAULT_STUDIO_SETTINGS };
  try {
    const parsed = JSON.parse(row.settings_json) as Partial<StoredStudioSettings>;
    return { ...DEFAULT_STUDIO_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_STUDIO_SETTINGS };
  }
}

export function updateUserSettings(
  uid: string,
  partial: Partial<StoredStudioSettings>
): StoredStudioSettings {
  const current = getUserSettings(uid);
  const next: StoredStudioSettings = {
    defaultLanguage:
      typeof partial.defaultLanguage === "string"
        ? partial.defaultLanguage.slice(0, 50)
        : current.defaultLanguage,
    defaultExportFormat:
      partial.defaultExportFormat === "wav" ||
      partial.defaultExportFormat === "mp3" ||
      partial.defaultExportFormat === "m4b"
        ? partial.defaultExportFormat
        : current.defaultExportFormat,
    defaultTheme:
      partial.defaultTheme === "light" || partial.defaultTheme === "dark"
        ? partial.defaultTheme
        : current.defaultTheme,
    defaultVoiceId:
      typeof partial.defaultVoiceId === "string"
        ? partial.defaultVoiceId.slice(0, 64)
        : current.defaultVoiceId,
    audioQuality:
      partial.audioQuality === "standard" ||
      partial.audioQuality === "high" ||
      partial.audioQuality === "master"
        ? partial.audioQuality
        : current.audioQuality,
    showAiDisclosure:
      typeof partial.showAiDisclosure === "boolean"
        ? partial.showAiDisclosure
        : current.showAiDisclosure,
  };
  db.prepare(`
    INSERT INTO user_settings (uid, settings_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at
  `).run(uid, JSON.stringify(next), new Date().toISOString());
  return next;
}
