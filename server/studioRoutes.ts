import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import express from "express";
import type { Request, Response } from "express";
import {
  applyAudioEffects,
  buildAudiobookExport,
  convertAudioFormat,
  detectFfmpeg,
  getBufferDurationSeconds,
  mixMultitrackAudio,
  sanitizeBase64Audio,
  synthesizeSoundEffect,
  type AudiobookChapterInput,
  type EffectsParams,
  type MixClipInput,
} from "./audioProcessor.ts";
import {
  enhancePodcastAudio,
  exportPodcastAudio,
  type PodcastBitrate,
  type PodcastEnhancementInput,
  type PodcastExportFormat,
} from "./podcastProcessor.ts";
import {
  createPodcastPreset,
  createVoiceProfileRecord,
  deleteAudioPreset,
  deleteAudiobookProject,
  deleteHistoryRecord,
  deletePodcastPreset,
  deleteTranscriptRecord,
  deleteVoiceProfileRecord,
  getHistoryAudio,
  getTranscriptAudio,
  getUserSettings,
  getVoiceProfileRefAudio,
  listAudioPresets,
  listAudiobooks,
  listHistory,
  listPodcastPresets,
  listTranscripts,
  listVoiceProfiles,
  purgeUserVoiceData,
  saveAudioPreset,
  saveAudiobookProject,
  saveHistoryRecord,
  saveStoredAudio,
  saveTranscriptRecord,
  toggleHistoryFavorite,
  updatePodcastPreset,
  updateUserSettings,
} from "./studioDb.ts";

export interface VerifiedCaller {
  uid: string;
  email: string;
  displayName: string;
}

export interface StudioRoutesDeps {
  requireVerifiedCaller: (req: Request, res: Response) => Promise<VerifiedCaller | null>;
  synthesizeSingleSpeech: (params: {
    text: string;
    model: "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts";
    geminiVoice: "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";
    style: string;
  }) => Promise<{ audioBase64: string; model: "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts" }>;
  registerCustomVoiceInMemory: (entry: {
    id: string;
    name: string;
    geminiVoice: "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";
    defaultStyle: string;
    accent: string;
    category: string;
  }) => void;
  removeCustomVoiceInMemory: (id: string) => void;
  formatApiError: (err: unknown) => { status: number; message: string };
}

const VALID_GEMINI_VOICES = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"] as const;
type GeminiVoiceName = (typeof VALID_GEMINI_VOICES)[number];

let _audioAi: GoogleGenAI | null = null;
function getAudioAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in Settings > Secrets.");
  }
  if (!_audioAi) {
    _audioAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });
  }
  return _audioAi;
}

let _textAi: GoogleGenAI | null = null;
function getTextAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in Settings > Secrets.");
  }
  if (!_textAi) {
    _textAi = new GoogleGenAI({ apiKey });
  }
  return _textAi;
}

function normalizeGeminiVoice(raw?: string): GeminiVoiceName {
  if (!raw) return "Kore";
  const match = VALID_GEMINI_VOICES.find(
    (v) => v.toLowerCase() === raw.trim().toLowerCase()
  );
  return match || "Kore";
}

function extractInteractionText(interaction: unknown): string {
  const obj = interaction as {
    output_text?: string;
    text?: string;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
    outputs?: Array<{ type?: string; text?: string }>;
  };

  if (typeof obj?.output_text === "string" && obj.output_text.trim()) {
    return obj.output_text.trim();
  }

  if (Array.isArray(obj?.steps)) {
    const stepTexts: string[] = [];
    for (const step of obj.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
            stepTexts.push(block.text);
          }
        }
      }
    }
    if (stepTexts.length > 0) return stepTexts.join("\n").trim();
  }

  if (Array.isArray(obj?.outputs)) {
    const texts = obj.outputs
      .filter((o) => o && typeof o.text === "string" && o.text.trim())
      .map((o) => o.text as string);
    if (texts.length > 0) return texts.join("\n").trim();
  }

  if (typeof obj?.text === "string" && obj.text.trim()) {
    return obj.text.trim();
  }

  return "";
}

function extractJsonObject<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function safeDownloadSlug(name: string, fallback: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || fallback;
}

function normalizeMimeAudio(mime?: string): string {
  const m = (mime || "audio/wav").toLowerCase().split(";")[0].trim();
  const aliasMap: Record<string, string> = {
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/vnd.wave": "audio/wav",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/x-mp4": "audio/mp4",
    "video/mp4": "audio/mp4",
    "audio/mp3": "audio/mpeg",
    "audio/x-mp3": "audio/mpeg",
    "audio/x-mpeg": "audio/mpeg",
    "audio/x-aac": "audio/aac",
    "video/webm": "audio/webm",
    "audio/x-flac": "audio/flac",
    "audio/x-ogg": "audio/ogg",
    "application/ogg": "audio/ogg",
  };
  const normalized = aliasMap[m] || m;
  const allowed = [
    "audio/wav",
    "audio/mpeg",
    "audio/webm",
    "audio/ogg",
    "audio/opus",
    "audio/mp4",
    "audio/aac",
    "audio/flac",
    "audio/amr",
    "audio/3gpp",
  ];
  return allowed.includes(normalized) ? normalized : "audio/wav";
}

function extFromAudioMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes("mpeg") || m.includes("mp3")) return ".mp3";
  if (m.includes("webm")) return ".webm";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("aac")) return ".aac";
  if (m.includes("mp4") || m.includes("m4a")) return ".m4a";
  if (m.includes("flac")) return ".flac";
  if (m.includes("amr")) return ".amr";
  if (m.includes("3gp")) return ".3gp";
  return ".wav";
}

function paramStr(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] || "" : val || "";
}

export function createStudioRouter(deps: StudioRoutesDeps) {
  const router = express.Router();
  const largeJson = express.json({ limit: "50mb" });

  // ── Engine Status (100% honest probe) ──
  router.get("/engines/status", async (_req: Request, res: Response) => {
    const ffmpeg = await detectFfmpeg();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    res.json({
      geminiConfigured,
      ffmpeg,
      engines: [
        {
          id: "gemini-3.8-flash-tts",
          name: "Cadence Expressive TTS (Gemini 3.8 Flash TTS)",
          role: "Text-to-Speech, Dialogue & Voice Design",
          kind: "cloud",
          installed: geminiConfigured,
          status: geminiConfigured ? "active" : "missing_key",
          detail: geminiConfigured
            ? "Active cloud speech synthesis with multilingual & expressive control."
            : "Configure GEMINI_API_KEY in Settings > Secrets.",
        },
        {
          id: "gemini-3.8-flash-lite-tts",
          name: "Cadence Fast TTS (Gemini 3.8 Flash Lite TTS)",
          role: "Low-latency Text-to-Speech",
          kind: "cloud",
          installed: geminiConfigured,
          status: geminiConfigured ? "active" : "missing_key",
          detail: geminiConfigured
            ? "Active low-latency speech synthesis."
            : "Configure GEMINI_API_KEY in Settings > Secrets.",
        },
        {
          id: "gemini-3.5-transcribe",
          name: "Cadence Speech-to-Text (Gemini 3.5 Transcribe)",
          role: "Multilingual Transcription & Audio Analysis",
          kind: "cloud",
          installed: geminiConfigured,
          status: geminiConfigured ? "active" : "missing_key",
          detail: geminiConfigured
            ? "Active transcription engine supporting Hindi, English, Japanese, Arabic & more."
            : "Configure GEMINI_API_KEY in Settings > Secrets.",
        },
        {
          id: "ffmpeg",
          name: `FFmpeg Audio Engine (${ffmpeg.version})`,
          role: "MP3/M4B Export, DSP Effects & Multitrack Mixing",
          kind: "local",
          installed: ffmpeg.available,
          status: ffmpeg.available ? "active" : "unavailable",
          detail: ffmpeg.available
            ? `Installed locally. MP3 encoder: ${ffmpeg.encoders.mp3 ? "ready" : "missing"}, AAC/M4B encoder: ${ffmpeg.encoders.aac ? "ready" : "missing"}.`
            : "FFmpeg binary was not detected on this server.",
        },
        {
          id: "qwen3-tts",
          name: "Qwen3-TTS / CustomVoice / VoiceDesign",
          role: "Optional Local Open-Weight Cloning",
          kind: "local_optional",
          installed: false,
          status: "not_installed",
          detail: "Python GPU weights are not installed in this container runtime. Cloud Gemini voice profiling & style-matched synthesis is used instead.",
        },
        {
          id: "chatterbox",
          name: "Chatterbox TTS",
          role: "Optional Local Cloning Engine",
          kind: "local_optional",
          installed: false,
          status: "not_installed",
          detail: "Local Python package & checkpoints are not installed in this runtime.",
        },
        {
          id: "kokoro",
          name: "Kokoro TTS",
          role: "Optional Local Lightweight TTS",
          kind: "local_optional",
          installed: false,
          status: "not_installed",
          detail: "Local Kokoro weights are not installed in this runtime.",
        },
        {
          id: "luxtts",
          name: "LuxTTS",
          role: "Optional Local TTS Engine",
          kind: "local_optional",
          installed: false,
          status: "not_installed",
          detail: "Local LuxTTS runtime is not installed in this container.",
        },
        {
          id: "whisper-local",
          name: "Whisper / Parakeet (Local STT)",
          role: "Optional Local Transcription",
          kind: "local_optional",
          installed: false,
          status: "not_installed",
          detail: "Local Whisper/Parakeet checkpoints are not installed. Real cloud transcription runs via Gemini 3.5 Transcribe.",
        },
      ],
    });
  });

  // ── Real FFmpeg Format Conversion (WAV/audio -> MP3/WAV/M4A) ──
  router.post("/audio/convert", largeJson, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, outputFormat, filename } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        outputFormat?: string;
        filename?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: "Audio data is required." });
        return;
      }
      const targetFormat: "wav" | "mp3" | "m4a" =
        outputFormat === "mp3"
          ? "mp3"
          : outputFormat === "m4a"
            ? "m4a"
            : "wav";
      const inputBuffer = sanitizeBase64Audio(audioBase64);
      const converted = await convertAudioFormat({
        inputBuffer,
        inputMimeType: normalizeMimeAudio(mimeType),
        outputFormat: targetFormat,
      });
      const slug = safeDownloadSlug(filename || "cadence-audio", "cadence-audio");
      res.setHeader("Content-Type", converted.mimeType);
      res.setHeader("Content-Length", converted.buffer.length.toString());
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${slug}.${converted.ext}"`
      );
      res.setHeader("X-Audio-Duration-Seconds", String(converted.durationSeconds));
      res.send(converted.buffer);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Audio conversion failed.",
      });
    }
  });

  // ── Real FFmpeg Audio Effects Studio ──
  router.post("/audio/effects", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const { audioBase64, mimeType, effects, outputFormat } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        effects?: Partial<EffectsParams>;
        outputFormat?: "wav" | "mp3";
      };
      if (!audioBase64) {
        res.status(400).json({ error: "Select or upload audio first." });
        return;
      }
      const inputBuffer = sanitizeBase64Audio(audioBase64);
      const result = await applyAudioEffects({
        inputBuffer,
        inputMimeType: normalizeMimeAudio(mimeType),
        effects: effects || {},
        outputFormat: outputFormat === "mp3" ? "mp3" : "wav",
      });
      res.json({
        audioBase64: result.buffer.toString("base64"),
        mimeType: result.mimeType,
        durationSeconds: result.durationSeconds,
        filterChain: result.filterChain,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to apply audio effects.",
      });
    }
  });

  // ── Effects Presets CRUD ──
  router.get("/audio/presets", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ presets: listAudioPresets(caller.uid) });
  });

  router.post("/audio/presets", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { name, effects } = req.body as {
      name?: string;
      effects?: Record<string, number>;
    };
    const cleanName = (name || "").trim();
    if (!cleanName) {
      res.status(400).json({ error: "Preset name is required." });
      return;
    }
    const preset = saveAudioPreset(caller.uid, cleanName, effects || {});
    res.json({ preset });
  });

  router.delete("/audio/presets/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const deleted = deleteAudioPreset(caller.uid, paramStr(req.params.id));
    res.json({ deleted });
  });

  // ── Multitrack Stories & Podcast Mixer ──
  router.post("/audio/mix", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const { clips, outputFormat, saveToHistory, title } = req.body as {
        clips?: MixClipInput[];
        outputFormat?: "wav" | "mp3";
        saveToHistory?: boolean;
        title?: string;
      };
      if (!Array.isArray(clips) || clips.length === 0) {
        res.status(400).json({ error: "Add at least one clip to the timeline." });
        return;
      }
      const mixed = await mixMultitrackAudio({
        clips,
        outputFormat: outputFormat === "mp3" ? "mp3" : "wav",
      });
      let historyItem = undefined;
      if (saveToHistory) {
        historyItem = saveHistoryRecord({
          uid: caller.uid,
          mode: "story",
          title: (title || "Mixed Story Export").trim(),
          text: `Multitrack mix containing ${clips.filter((c) => !c.muted).length} active clips.`,
          voiceId: "multitrack",
          voiceName: "Multitrack Mix",
          model: "ffmpeg-mixer",
          style: "Custom timeline mix",
          characterCount: 0,
          durationSeconds: mixed.durationSeconds,
          audioBuffer: mixed.buffer,
          mimeType: mixed.mimeType,
        });
      }
      res.json({
        audioBase64: mixed.buffer.toString("base64"),
        mimeType: mixed.mimeType,
        durationSeconds: mixed.durationSeconds,
        historyItem,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Multitrack mixing failed.",
      });
    }
  });

  // ── Persistent Voice Profiles (Cloned + Designed + Custom) ──
  router.get("/voice-profiles", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const profiles = listVoiceProfiles(caller.uid);
    for (const p of profiles) {
      deps.registerCustomVoiceInMemory({
        id: p.id,
        name: p.name,
        geminiVoice: normalizeGeminiVoice(p.geminiVoice),
        defaultStyle: p.defaultStyle,
        accent: p.accent,
        category: p.category,
      });
    }
    res.json({ profiles });
  });

  router.get("/voice-profiles/:id/audio", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const data = getVoiceProfileRefAudio(caller.uid, paramStr(req.params.id));
    if (!data) {
      res.status(404).json({ error: "Reference audio not found." });
      return;
    }
    res.setHeader("Content-Type", data.mimeType);
    res.send(data.buffer);
  });

  router.delete("/voice-profiles/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const id = paramStr(req.params.id);
    const deleted = deleteVoiceProfileRecord(caller.uid, id);
    if (deleted) deps.removeCustomVoiceInMemory(id);
    res.json({ deleted });
  });

  // ── AI Voice Cloning (Explicit Consent + Audio Timbre Profiling) ──
  router.post("/voice-clone/create", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const {
        name,
        description,
        language,
        category,
        gender,
        accent,
        audioBase64,
        mimeType,
        consentAccepted,
      } = req.body as {
        name?: string;
        description?: string;
        language?: string;
        category?: string;
        gender?: "Female" | "Male" | "Neutral";
        accent?: string;
        audioBase64?: string;
        mimeType?: string;
        consentAccepted?: boolean;
      };

      if (consentAccepted !== true) {
        res.status(400).json({
          error:
            "You must confirm that you own this voice or have explicit permission from the speaker before creating a voice profile.",
        });
        return;
      }

      const cleanName = (name || "").trim().slice(0, 64);
      if (!cleanName) {
        res.status(400).json({ error: "Voice profile name is required." });
        return;
      }
      if (!audioBase64) {
        res.status(400).json({ error: "Upload or record a voice reference sample." });
        return;
      }

      const safeMime = normalizeMimeAudio(mimeType);
      const audioBuf = sanitizeBase64Audio(audioBase64);
      const durationSec = await getBufferDurationSeconds(audioBuf, safeMime);
      if (durationSec > 0 && durationSec < 1.0) {
        res.status(400).json({
          error: "Reference clip is too short. Please provide at least 2 seconds of clear speech.",
        });
        return;
      }

      // Convert reference to mp3/wav for reliable multimodal analysis & storage
      let refWavBuf = audioBuf;
      let storedMime = safeMime;
      try {
        const converted = await convertAudioFormat({
          inputBuffer: audioBuf,
          inputMimeType: safeMime,
          outputFormat: "wav",
        });
        refWavBuf = converted.buffer;
        storedMime = "audio/wav";
      } catch {
        // Keep original buffer if FFmpeg conversion isn't needed/possible
      }

      // Analyze acoustic timbre/style via Gemini audio understanding
      let derivedStyle =
        (description || "").trim() ||
        "Natural, articulate, conversational voice matching the reference speaker's warmth and pacing";
      let derivedTone = "Warm & conversational";
      let derivedGender: "Female" | "Male" | "Neutral" =
        gender === "Female" || gender === "Male" ? gender : "Neutral";
      let derivedAccent = (accent || "Voice Default").trim() || "Voice Default";
      let derivedAge = "Adult";
      let derivedGeminiVoice: GeminiVoiceName =
        derivedGender === "Female" ? "Kore" : "Charon";
      let analysisPayload: Record<string, unknown> = {
        method: "gemini-audio-timbre-profile",
        durationSeconds: durationSec,
        note: "Local zero-shot Python cloning weights (Qwen3-TTS/Chatterbox) are not installed in this runtime. Voice characteristics were analyzed to configure style-matched Gemini speech.",
      };

      try {
        const audioAi = getAudioAi();
        const interaction = await audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            {
              type: "audio",
              data: refWavBuf.toString("base64"),
              mime_type: storedMime,
            },
            {
              type: "text",
              text: `Analyze this speaker's voice timbre, pitch, pace, warmth, accent, and expressive cadence (do not transcribe personal secrets). Respond with ONLY raw JSON matching this shape: {"gender":"Female"|"Male"|"Neutral","ageRange":"Young|Adult|Middle-aged|Senior","accent":"e.g. American, Indian / Hindi, British","toneSummary":"3-5 words","defaultStyle":"concise acoustic delivery prompt for TTS","recommendedBaseVoice":"Kore"|"Puck"|"Charon"|"Fenrir"|"Zephyr","notes":"one sentence vocal observation"}. Note: Kore=warm expressive female, Zephyr=soft poised female, Charon=deep resonant male, Puck=friendly upbeat male, Fenrir=bold gravelly male.`,
            },
          ],
        });
        const rawText = extractInteractionText(interaction);
        const parsed = extractJsonObject<{
          gender?: string;
          ageRange?: string;
          accent?: string;
          toneSummary?: string;
          defaultStyle?: string;
          recommendedBaseVoice?: string;
          notes?: string;
        }>(rawText);
        if (parsed) {
          if (parsed.gender === "Female" || parsed.gender === "Male" || parsed.gender === "Neutral") {
            derivedGender = parsed.gender;
          }
          if (parsed.ageRange) derivedAge = String(parsed.ageRange).slice(0, 32);
          if (parsed.accent && (!accent || accent === "Voice Default")) {
            derivedAccent = String(parsed.accent).slice(0, 48);
          }
          if (parsed.toneSummary) derivedTone = String(parsed.toneSummary).slice(0, 64);
          if (parsed.defaultStyle) derivedStyle = String(parsed.defaultStyle).slice(0, 320);
          if (parsed.recommendedBaseVoice) {
            derivedGeminiVoice = normalizeGeminiVoice(parsed.recommendedBaseVoice);
          }
          analysisPayload = {
            ...analysisPayload,
            notes: parsed.notes || "",
            analyzedBy: "gemini-3.5-transcribe",
          };
        }
      } catch {
        // Gracefully keep user-supplied hints if audio analysis call is unavailable
      }

      const storedFile = saveStoredAudio(refWavBuf, extFromAudioMime(storedMime));
      const langValue = (language || "English").trim() || "English";
      const sampleText = langValue.toLowerCase().includes("hindi")
        ? `नमस्ते! यह ${cleanName} की कस्टम आवाज़ प्रोफ़ाइल का प्रीव्यू है।`
        : `Hello! This is a preview of the ${cleanName} voice profile inside Cadence Studio.`;

      const profile = createVoiceProfileRecord({
        id: `custom-clone-${Date.now()}`,
        uid: caller.uid,
        kind: "clone",
        name: cleanName,
        description:
          (description || "").trim() ||
          `Cloned reference profile (${durationSec ? `${durationSec.toFixed(1)}s sample` : "reference clip"}) analyzed for timbre, pacing, and tone.`,
        geminiVoice: derivedGeminiVoice,
        category: (category || "Conversational").trim() || "Conversational",
        gender: derivedGender,
        accent: derivedAccent,
        ageRange: derivedAge,
        toneSummary: derivedTone,
        defaultStyle: derivedStyle,
        sampleText,
        language: langValue,
        refAudioFile: storedFile,
        refMimeType: storedMime,
        consentAcceptedAt: new Date().toISOString(),
        analysis: analysisPayload,
      });

      deps.registerCustomVoiceInMemory({
        id: profile.id,
        name: profile.name,
        geminiVoice: derivedGeminiVoice,
        defaultStyle: profile.defaultStyle,
        accent: profile.accent,
        category: profile.category,
      });

      res.json({ profile });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // ── AI Voice Design (Text Description -> Voice Profile + Live Audition) ──
  router.post("/voice-design/generate", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const { prompt, name, sampleText, language, saveProfile } = req.body as {
        prompt?: string;
        name?: string;
        sampleText?: string;
        language?: string;
        saveProfile?: boolean;
      };
      const cleanPrompt = (prompt || "").trim();
      if (cleanPrompt.length < 8) {
        res.status(400).json({
          error: "Describe the voice you want (at least a short phrase).",
        });
        return;
      }

      let spec = {
        name: (name || "").trim() || "Designed Voice",
        gender: "Neutral" as "Female" | "Male" | "Neutral",
        ageRange: "Adult",
        accent: "Neutral",
        category: "Storytelling",
        toneSummary: "Expressive designed voice",
        defaultStyle: cleanPrompt,
        geminiVoice: "Kore" as GeminiVoiceName,
        language: (language || "English").trim() || "English",
        sampleText: (sampleText || "").trim(),
      };

      try {
        const textAi = getTextAi();
        const designResp = await textAi.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Convert this voice design description into structured TTS parameters. Return ONLY raw JSON (no markdown fences):
{"name":"short memorable name","gender":"Female"|"Male"|"Neutral","ageRange":"Young|Adult|Middle-aged|Senior","accent":"e.g. Indian English, British, American, Japanese","category":"Storytelling|Podcast|Professional Narration|Conversational|Anime-style Fictional|Broadcast|Character","toneSummary":"3-5 words","defaultStyle":"detailed vocal direction for TTS","geminiVoice":"Kore"|"Puck"|"Charon"|"Fenrir"|"Zephyr","language":"English|Hindi (हिन्दी)|Japanese (日本語)|Arabic (العربية)|etc","sampleText":"one natural 18-word audition line matching the language & tone"}

Mapping guide: Kore=expressive female, Zephyr=soft calm female, Charon=deep resonant male, Puck=friendly energetic male, Fenrir=bold dramatic male.
User voice description: "${cleanPrompt}"`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        const parsed = extractJsonObject<Partial<typeof spec>>(designResp.text || "");
        if (parsed) {
          spec = {
            name: (name || "").trim() || String(parsed.name || spec.name).slice(0, 48),
            gender:
              parsed.gender === "Female" || parsed.gender === "Male"
                ? parsed.gender
                : "Neutral",
            ageRange: String(parsed.ageRange || "Adult").slice(0, 32),
            accent: String(parsed.accent || "Neutral").slice(0, 48),
            category: String(parsed.category || "Storytelling").slice(0, 40),
            toneSummary: String(parsed.toneSummary || "Designed studio voice").slice(0, 64),
            defaultStyle: String(parsed.defaultStyle || cleanPrompt).slice(0, 400),
            geminiVoice: normalizeGeminiVoice(parsed.geminiVoice),
            language:
              (language && language !== "Auto-detect" ? language : parsed.language) ||
              "English",
            sampleText:
              (sampleText || "").trim() ||
              String(parsed.sampleText || "").trim() ||
              "Welcome to Cadence Studio. This custom voice was designed directly from your description.",
          };
        }
      } catch {
        // Fallback to heuristic defaults using the user's exact prompt
        if (/female|woman|girl|she/i.test(cleanPrompt)) {
          spec.gender = "Female";
          spec.geminiVoice = /soft|calm|gentle|whisper/i.test(cleanPrompt) ? "Zephyr" : "Kore";
        } else if (/male|man|boy|he|baritone|deep/i.test(cleanPrompt)) {
          spec.gender = "Male";
          spec.geminiVoice = /bright|young|energetic/i.test(cleanPrompt)
            ? "Puck"
            : /gravel|villain|trailer|bold/i.test(cleanPrompt)
              ? "Fenrir"
              : "Charon";
        }
        if (!spec.sampleText) {
          spec.sampleText = /hindi/i.test(cleanPrompt)
            ? "नमस्ते! यह आपकी डिज़ाइन की गई आवाज़ का सीधा ऑडिशन है।"
            : "Every story deserves a voice crafted specifically for its mood, warmth, and rhythm.";
        }
      }

      const synth = await deps.synthesizeSingleSpeech({
        text: spec.sampleText,
        model: "gemini-3.8-flash-tts",
        geminiVoice: spec.geminiVoice,
        style: `${spec.defaultStyle}; ${spec.accent} accent; spoken in ${spec.language}`,
      });

      const wavBuf = Buffer.from(synth.audioBase64, "base64");
      const durationSeconds = await getBufferDurationSeconds(wavBuf, "audio/wav");

      let profile = undefined;
      if (saveProfile) {
        profile = createVoiceProfileRecord({
          id: `custom-design-${Date.now()}`,
          uid: caller.uid,
          kind: "design",
          name: spec.name,
          description: cleanPrompt,
          geminiVoice: spec.geminiVoice,
          category: spec.category,
          gender: spec.gender,
          accent: spec.accent,
          ageRange: spec.ageRange,
          toneSummary: spec.toneSummary,
          defaultStyle: spec.defaultStyle,
          sampleText: spec.sampleText,
          language: spec.language,
          designPrompt: cleanPrompt,
        });
        deps.registerCustomVoiceInMemory({
          id: profile.id,
          name: profile.name,
          geminiVoice: spec.geminiVoice,
          defaultStyle: profile.defaultStyle,
          accent: profile.accent,
          category: profile.category,
        });
      }

      res.json({
        spec,
        audioBase64: synth.audioBase64,
        mimeType: "audio/wav",
        durationSeconds,
        profile,
      });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Save a previously designed voice profile without regenerating
  router.post("/voice-profiles", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const body = req.body as Partial<{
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
      designPrompt: string;
    }>;
    const cleanName = (body.name || "").trim().slice(0, 64);
    if (!cleanName) {
      res.status(400).json({ error: "Voice name is required." });
      return;
    }
    const gv = normalizeGeminiVoice(body.geminiVoice);
    const profile = createVoiceProfileRecord({
      id: `custom-${body.kind === "design" ? "design" : "vp"}-${Date.now()}`,
      uid: caller.uid,
      kind: body.kind === "design" ? "design" : "custom",
      name: cleanName,
      description: (body.description || "Custom studio voice").trim(),
      geminiVoice: gv,
      category: (body.category || "Conversational").trim(),
      gender:
        body.gender === "Female" || body.gender === "Male" ? body.gender : "Neutral",
      accent: (body.accent || "Neutral").trim(),
      ageRange: (body.ageRange || "Adult").trim(),
      toneSummary: (body.toneSummary || "Custom voice").trim(),
      defaultStyle: (body.defaultStyle || body.description || "Natural studio voice").trim(),
      sampleText:
        (body.sampleText || "").trim() ||
        `Hello, I am ${cleanName} inside Cadence Studio.`,
      language: (body.language || "Auto-detect").trim(),
      designPrompt: body.designPrompt,
    });
    deps.registerCustomVoiceInMemory({
      id: profile.id,
      name: profile.name,
      geminiVoice: gv,
      defaultStyle: profile.defaultStyle,
      accent: profile.accent,
      category: profile.category,
    });
    res.json({ profile });
  });

  // ── Speech-to-Text (Real Gemini 3.5 Transcribe + Timestamps) ──
  router.post("/stt/transcribe", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const { audioBase64, mimeType, language, title } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        language?: string;
        title?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: "Upload or record audio to transcribe." });
        return;
      }
      const safeMime = normalizeMimeAudio(mimeType);
      const inputBuf = sanitizeBase64Audio(audioBase64);

      // Normalize to WAV/MP3 for best compatibility across browsers (WebM/Ogg/M4A)
      let sttBuf = inputBuf;
      let sttMime = safeMime;
      let durationSeconds = 0;
      try {
        const converted = await convertAudioFormat({
          inputBuffer: inputBuf,
          inputMimeType: safeMime,
          outputFormat: "wav",
        });
        sttBuf = converted.buffer;
        sttMime = "audio/wav";
        durationSeconds = converted.durationSeconds;
      } catch {
        durationSeconds = await getBufferDurationSeconds(inputBuf, safeMime);
      }

      const langInstruction =
        language && language !== "Auto-detect"
          ? `The primary spoken language is ${language}.`
          : "Detect the spoken language automatically (could be English, Hindi, Hinglish, Japanese, Arabic, etc.).";

      const audioAi = getAudioAi();
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: sttBuf.toString("base64"),
            mime_type: sttMime,
          },
          {
            type: "text",
            text: `Transcribe this audio accurately. ${langInstruction} Return ONLY raw JSON (no markdown fences) matching this exact structure:
{"language":"detected language name","text":"full verbatim transcript","segments":[{"startSec":0.0,"endSec":3.2,"text":"phrase or sentence"}]}.
Ensure startSec and endSec are monotonically increasing numeric timestamps in seconds matching the speech timing.`,
          },
        ],
        store: false,
      });

      const raw = extractInteractionText(interaction);
      const parsed = extractJsonObject<{
        language?: string;
        text?: string;
        segments?: Array<{ startSec?: number; endSec?: number; text?: string }>;
      }>(raw);

      let transcriptText = "";
      let detectedLang = language && language !== "Auto-detect" ? language : "Detected";
      let segments: Array<{ startSec: number; endSec: number; text: string }> = [];

      if (parsed && typeof parsed.text === "string" && parsed.text.trim()) {
        transcriptText = parsed.text.trim();
        if (parsed.language) detectedLang = String(parsed.language).slice(0, 40);
        if (Array.isArray(parsed.segments)) {
          segments = parsed.segments
            .filter((s) => s && typeof s.text === "string" && s.text.trim())
            .map((s) => ({
              startSec: Math.max(0, Number(s.startSec) || 0),
              endSec: Math.max(0, Number(s.endSec) || 0),
              text: String(s.text).trim(),
            }));
        }
      } else {
        transcriptText = raw.trim();
      }

      if (!transcriptText) {
        throw new Error("No speech could be detected in the provided audio.");
      }

      const record = saveTranscriptRecord({
        uid: caller.uid,
        title: (title || "Audio Transcript").trim(),
        language: detectedLang,
        transcriptText,
        segments,
        audioBuffer: sttBuf,
        mimeType: sttMime,
        durationSeconds,
      });

      res.json({
        transcript: record,
        audioBase64: sttBuf.toString("base64"),
        mimeType: sttMime,
      });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  router.get("/stt/transcripts", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ transcripts: listTranscripts(caller.uid) });
  });

  router.get("/stt/transcripts/:id/audio", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const found = getTranscriptAudio(caller.uid, paramStr(req.params.id));
    if (!found) {
      res.status(404).json({ error: "Transcript audio not found." });
      return;
    }
    res.setHeader("Content-Type", found.mimeType);
    res.send(found.buffer);
  });

  router.delete("/stt/transcripts/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const deleted = deleteTranscriptRecord(caller.uid, paramStr(req.params.id));
    res.json({ deleted });
  });

  // ── Persistent Generation History ──
  router.get("/history", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ items: listHistory(caller.uid) });
  });

  router.post("/history", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const body = req.body as {
        id?: string;
        mode?: "single" | "dialogue" | "agent" | "effects" | "audiobook" | "story";
        title?: string;
        text?: string;
        voiceId?: string;
        voiceName?: string;
        secondaryVoiceName?: string;
        model?: string;
        style?: string;
        characterCount?: number;
        durationSeconds?: number;
        audioBase64?: string;
        mimeType?: string;
        settings?: Record<string, unknown>;
      };
      const audioBuffer = body.audioBase64
        ? sanitizeBase64Audio(body.audioBase64)
        : undefined;
      const item = saveHistoryRecord({
        id: body.id,
        uid: caller.uid,
        mode: body.mode || "single",
        title: body.title || "Generated Audio",
        text: body.text || "",
        voiceId: body.voiceId || "roger",
        voiceName: body.voiceName || "Roger",
        secondaryVoiceName: body.secondaryVoiceName,
        model: body.model || "gemini-3.8-flash-tts",
        style: body.style || "",
        characterCount: Number(body.characterCount) || 0,
        durationSeconds: Number(body.durationSeconds) || 0,
        audioBuffer,
        mimeType: body.mimeType || "audio/wav",
        settings: body.settings,
      });
      res.json({ item });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Could not save history item.",
      });
    }
  });

  router.get("/history/:id/audio", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const found = getHistoryAudio(caller.uid, paramStr(req.params.id));
    if (!found) {
      res.status(404).json({ error: "History audio not found." });
      return;
    }
    res.setHeader("Content-Type", found.mimeType);
    res.setHeader("Content-Length", found.buffer.length.toString());
    res.send(found.buffer);
  });

  router.patch("/history/:id/favorite", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { isFavorite } = req.body as { isFavorite?: boolean };
    const updated = toggleHistoryFavorite(
      caller.uid,
      paramStr(req.params.id),
      Boolean(isFavorite)
    );
    res.json({ updated, isFavorite: Boolean(isFavorite) });
  });

  router.delete("/history/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const deleted = deleteHistoryRecord(caller.uid, paramStr(req.params.id));
    res.json({ deleted });
  });

  // ── Audiobook Generator ──
  router.get("/audiobooks", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ audiobooks: listAudiobooks(caller.uid) });
  });

  router.post("/audiobooks", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { id, title, author, chapters, outputFormat } = req.body as {
      id?: string;
      title?: string;
      author?: string;
      chapters?: Array<{
        id: string;
        title: string;
        text: string;
        voiceId: string;
        emotion: string;
        durationSeconds?: number;
      }>;
      outputFormat?: "mp3" | "m4b";
    };
    const saved = saveAudiobookProject({
      id,
      uid: caller.uid,
      title: (title || "Untitled Audiobook").trim(),
      author: (author || "Cadence Studio").trim(),
      chapters: Array.isArray(chapters) ? chapters : [],
      outputFormat: outputFormat === "m4b" ? "m4b" : "mp3",
    });
    res.json({ audiobook: saved });
  });

  router.delete("/audiobooks/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const deleted = deleteAudiobookProject(caller.uid, paramStr(req.params.id));
    res.json({ deleted });
  });

  router.post("/audiobooks/split", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { storyText } = req.body as { storyText?: string };
    const text = (storyText || "").trim();
    if (!text) {
      res.status(400).json({ error: "Paste or upload a story first." });
      return;
    }

    // Deterministic smart split on Chapter headers or double-newline sections (0 AI credits needed!)
    const headingRegex = /^(?:chapter|part|scene|act|अध्याय)\s+[\divxlc]+.*$/gim;
    const matches = [...text.matchAll(headingRegex)];
    const chapters: Array<{ title: string; text: string }> = [];

    if (matches.length >= 2) {
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index ?? 0;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
        const block = text.slice(start, end).trim();
        const nl = block.indexOf("\n");
        const chTitle = nl > 0 ? block.slice(0, nl).trim() : matches[i][0].trim();
        const chBody = nl > 0 ? block.slice(nl + 1).trim() : block;
        if (chBody) chapters.push({ title: chTitle.slice(0, 80), text: chBody });
      }
    } else {
      const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      const targetChunkChars = 480;
      let buf = "";
      let idx = 1;
      for (const p of paras) {
        if (buf.length > 0 && buf.length + p.length > targetChunkChars) {
          chapters.push({ title: `Chapter ${idx++}`, text: buf.trim() });
          buf = p;
        } else {
          buf = buf ? `${buf}\n\n${p}` : p;
        }
      }
      if (buf.trim()) chapters.push({ title: `Chapter ${idx}`, text: buf.trim() });
    }

    res.json({ chapters: chapters.slice(0, 30) });
  });

  router.post("/audiobooks/export", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const { title, author, chapters, outputFormat } = req.body as {
        title?: string;
        author?: string;
        chapters?: AudiobookChapterInput[];
        outputFormat?: "mp3" | "m4b";
      };
      if (!Array.isArray(chapters) || chapters.length === 0) {
        res.status(400).json({ error: "Generate at least one chapter first." });
        return;
      }
      const fmt: "mp3" | "m4b" = outputFormat === "m4b" ? "m4b" : "mp3";
      const exported = await buildAudiobookExport({
        title: (title || "Cadence Audiobook").trim(),
        author: (author || caller.displayName).trim(),
        chapters,
        outputFormat: fmt,
      });
      const slug = safeDownloadSlug(title || "cadence-audiobook", "cadence-audiobook");
      res.setHeader("Content-Type", exported.mimeType);
      res.setHeader("Content-Length", exported.buffer.length.toString());
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${slug}.${exported.ext}"`
      );
      res.setHeader("X-Audio-Duration-Seconds", String(exported.durationSeconds));
      res.send(exported.buffer);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Audiobook export failed.",
      });
    }
  });

  // ── User Settings & Privacy Controls ──
  router.get("/settings", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ settings: getUserSettings(caller.uid) });
  });

  router.put("/settings", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const settings = updateUserSettings(caller.uid, req.body || {});
    res.json({ settings });
  });

  router.delete("/privacy/voice-data", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const removedCount = purgeUserVoiceData(caller.uid);
    res.json({ removedCount });
  });

  // ── Voice Changer (Transcribe source speech + re-synthesize in target voice + optional DSP pitch/gain) ──
  router.post("/voice-changer/transform", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const {
        audioBase64,
        mimeType,
        geminiVoice,
        style,
        pitchShift,
        reverb,
        overrideText,
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        geminiVoice?: string;
        style?: string;
        pitchShift?: number;
        reverb?: number;
        overrideText?: string;
      };

      let spokenText = (overrideText || "").trim();
      if (!spokenText) {
        if (!audioBase64) {
          res.status(400).json({ error: "Upload or record source audio first." });
          return;
        }
        const safeMime = normalizeMimeAudio(mimeType);
        const inputBuf = sanitizeBase64Audio(audioBase64);
        let sttBuf = inputBuf;
        let sttMime = safeMime;
        try {
          const converted = await convertAudioFormat({
            inputBuffer: inputBuf,
            inputMimeType: safeMime,
            outputFormat: "wav",
          });
          sttBuf = converted.buffer;
          sttMime = "audio/wav";
        } catch {
          // Keep original buffer if conversion not needed
        }
        const audioAi = getAudioAi();
        const interaction = await audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            { type: "audio", data: sttBuf.toString("base64"), mime_type: sttMime },
            {
              type: "text",
              text: "Transcribe ONLY the exact spoken words verbatim in their original language. Return plain text only, with no quotes or commentary.",
            },
          ],
          store: false,
        });
        spokenText = extractInteractionText(interaction).trim();
        if (!spokenText) {
          throw new Error("Could not detect clear speech in the provided audio.");
        }
      }

      const targetVoice = normalizeGeminiVoice(geminiVoice);
      const synth = await deps.synthesizeSingleSpeech({
        text: spokenText,
        model: "gemini-3.8-flash-tts",
        geminiVoice: targetVoice,
        style: (style || "Natural, expressive studio vocal delivery matching the original pacing").trim(),
      });

      let outBuf: Buffer = Buffer.from(synth.audioBase64, "base64");
      let outMime = "audio/wav";
      let durationSeconds = await getBufferDurationSeconds(outBuf, "audio/wav");

      const pitch = Number(pitchShift) || 0;
      const rev = Number(reverb) || 0;
      if (Math.abs(pitch) >= 0.5 || rev >= 5) {
        const fx = await applyAudioEffects({
          inputBuffer: outBuf,
          inputMimeType: "audio/wav",
          effects: { pitchShift: pitch, reverb: rev },
          outputFormat: "wav",
        });
        outBuf = fx.buffer;
        outMime = fx.mimeType;
        durationSeconds = fx.durationSeconds || durationSeconds;
      }

      res.json({
        transcriptText: spokenText,
        audioBase64: outBuf.toString("base64"),
        mimeType: outMime,
        durationSeconds,
      });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // ── Dubbing Studio (Transcribe -> Translate -> Synthesize in target language & voice) ──
  router.post("/dubbing/dub", largeJson, async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    try {
      const {
        audioBase64,
        mimeType,
        targetLanguage,
        geminiVoice,
        style,
        overrideTranslation,
        sourceTranscript,
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        targetLanguage?: string;
        geminiVoice?: string;
        style?: string;
        overrideTranslation?: string;
        sourceTranscript?: string;
      };

      const tgtLang = (targetLanguage || "Hindi (हिन्दी)").trim();
      let origText = (sourceTranscript || "").trim();
      let detectedSourceLang = "Auto-detected";
      let translatedText = (overrideTranslation || "").trim();

      if (!translatedText) {
        if (!audioBase64 && !origText) {
          res.status(400).json({ error: "Upload or record source audio first." });
          return;
        }
        if (!origText && audioBase64) {
          const safeMime = normalizeMimeAudio(mimeType);
          const inputBuf = sanitizeBase64Audio(audioBase64);
          let sttBuf = inputBuf;
          let sttMime = safeMime;
          try {
            const converted = await convertAudioFormat({
              inputBuffer: inputBuf,
              inputMimeType: safeMime,
              outputFormat: "wav",
            });
            sttBuf = converted.buffer;
            sttMime = "audio/wav";
          } catch {
            // Keep original buffer
          }
          const audioAi = getAudioAi();
          const interaction = await audioAi.interactions.create({
            model: "gemini-3.5-transcribe",
            input: [
              { type: "audio", data: sttBuf.toString("base64"), mime_type: sttMime },
              {
                type: "text",
                text: 'Transcribe the spoken speech verbatim and identify its language. Return ONLY raw JSON: {"sourceLanguage":"language name","text":"verbatim transcript"}',
              },
            ],
            store: false,
          });
          const raw = extractInteractionText(interaction);
          const parsed = extractJsonObject<{ sourceLanguage?: string; text?: string }>(raw);
          origText = (parsed?.text || raw).trim();
          if (parsed?.sourceLanguage) detectedSourceLang = String(parsed.sourceLanguage).slice(0, 40);
          if (!origText) {
            throw new Error("Could not detect speech in the uploaded audio.");
          }
        }

        const textAi = getTextAi();
        const transResp = await textAi.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: `Translate this spoken script naturally into ${tgtLang} for voice dubbing. Preserve the speaker's tone, emotion, and approximate spoken pacing so it sounds natural when read aloud. Return ONLY the translated text with no quotes or notes:\n\n${origText}`,
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        });
        translatedText = (transResp.text || "").trim();
        if (!translatedText) {
          throw new Error("Translation failed to produce dubbed script.");
        }
      }

      const targetVoice = normalizeGeminiVoice(geminiVoice);
      const synth = await deps.synthesizeSingleSpeech({
        text: translatedText,
        model: "gemini-3.8-flash-tts",
        geminiVoice: targetVoice,
        style: `${(style || "Natural, expressive dubbing voice").trim()}; spoken naturally in ${tgtLang}`,
      });

      const wavBuf = Buffer.from(synth.audioBase64, "base64");
      const durationSeconds = await getBufferDurationSeconds(wavBuf, "audio/wav");

      res.json({
        sourceLanguage: detectedSourceLang,
        sourceTranscript: origText,
        translatedText,
        targetLanguage: tgtLang,
        audioBase64: synth.audioBase64,
        mimeType: "audio/wav",
        durationSeconds,
      });
    } catch (err) {
      const formatted = deps.formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // ── Sound Effects Generator (Real FFmpeg Procedural DSP Synthesis) ──
  router.post("/sfx/generate", async (req: Request, res: Response) => {
    try {
      const { prompt, category, durationSec, intensity, reverb, outputFormat } = req.body as {
        prompt?: string;
        category?: string;
        durationSec?: number;
        intensity?: number;
        reverb?: number;
        outputFormat?: "wav" | "mp3";
      };
      const cleanPrompt = (prompt || "").trim();
      if (!cleanPrompt && !category) {
        res.status(400).json({ error: "Describe the sound effect you want to generate." });
        return;
      }
      const result = await synthesizeSoundEffect({
        prompt: cleanPrompt || category || "ambient sound",
        category,
        durationSec,
        intensity,
        reverb,
        outputFormat,
      });
      res.json({
        audioBase64: result.buffer.toString("base64"),
        mimeType: result.mimeType,
        durationSeconds: result.durationSeconds,
        preset: result.preset,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Sound effect synthesis failed.",
      });
    }
  });

  // ── Podcast Voice Editing & Enhancement Studio (Real FFmpeg DSP) ──
  router.post("/podcast/enhance", largeJson, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, settings, outputFormat, bitrate, sampleRate, channels } = (req.body || {}) as {
        audioBase64?: string;
        mimeType?: string;
        settings?: PodcastEnhancementInput;
        outputFormat?: PodcastExportFormat;
        bitrate?: PodcastBitrate;
        sampleRate?: 44100 | 48000 | 96000;
        channels?: "mono" | "stereo";
      };
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Please record or upload an audio clip first." });
        return;
      }
      const result = await enhancePodcastAudio({
        audioBase64,
        mimeType,
        settings: settings && typeof settings === "object" ? settings : {},
        outputFormat,
        bitrate,
        sampleRate,
        channels,
      });
      res.json({
        audioBase64: result.buffer.toString("base64"),
        mimeType: result.mimeType,
        ext: result.ext,
        durationSeconds: result.durationSeconds,
        appliedStages: result.appliedStages,
        sizeBytes: result.buffer.length,
        effectiveSampleRate: result.effectiveSampleRate,
        effectiveBitrate: result.effectiveBitrate,
        effectiveChannels: result.effectiveChannels,
        note: result.note,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Could not enhance audio clip.",
      });
    }
  });

  router.post("/podcast/export", largeJson, async (req: Request, res: Response) => {
    try {
      const {
        audioBase64,
        mimeType,
        outputFormat,
        bitrate,
        sampleRate,
        channels,
        applyEffects,
        settings,
      } = (req.body || {}) as {
        audioBase64?: string;
        mimeType?: string;
        outputFormat?: PodcastExportFormat;
        bitrate?: PodcastBitrate;
        sampleRate?: 44100 | 48000 | 96000;
        channels?: "mono" | "stereo";
        applyEffects?: boolean;
        settings?: PodcastEnhancementInput;
      };
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Please record or upload an audio clip to export." });
        return;
      }
      const allowedFormats = new Set(["mp3", "wav", "wav24", "flac", "aac", "m4a", "ogg"]);
      const safeFormat: PodcastExportFormat =
        typeof outputFormat === "string" && allowedFormats.has(outputFormat)
          ? (outputFormat as PodcastExportFormat)
          : "mp3";
      const allowedBitrates = new Set([64, 96, 128, 192, 256, 320]);
      const safeBitrate: PodcastBitrate =
        allowedBitrates.has(Number(bitrate)) ? (Number(bitrate) as PodcastBitrate) : 192;
      const safeSampleRate: 44100 | 48000 | 96000 =
        sampleRate === 44100 || sampleRate === 48000 || sampleRate === 96000 ? sampleRate : 48000;
      const safeChannels: "mono" | "stereo" = channels === "mono" ? "mono" : "stereo";

      const result = await exportPodcastAudio({
        audioBase64,
        mimeType,
        outputFormat: safeFormat,
        bitrate: safeBitrate,
        sampleRate: safeSampleRate,
        channels: safeChannels,
        applyEffects: Boolean(applyEffects),
        settings: settings && typeof settings === "object" ? settings : undefined,
      });
      res.json({
        audioBase64: result.buffer.toString("base64"),
        mimeType: result.mimeType,
        ext: result.ext,
        durationSeconds: result.durationSeconds,
        sizeBytes: result.buffer.length,
        effectiveSampleRate: result.effectiveSampleRate,
        effectiveBitrate: result.effectiveBitrate,
        effectiveChannels: result.effectiveChannels,
        note: result.note,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Could not export audio file.",
      });
    }
  });

  // ── Podcast Studio Custom Voice Presets CRUD ──
  router.get("/podcast/presets", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    res.json({ presets: listPodcastPresets(caller.uid) });
  });

  router.post("/podcast/presets", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { name, description, params } = (req.body || {}) as {
      name?: string;
      description?: string;
      params?: Record<string, unknown>;
    };
    const cleanName = typeof name === "string" ? name.trim() : "";
    if (!cleanName) {
      res.status(400).json({ error: "Preset name is required." });
      return;
    }
    const preset = createPodcastPreset(
      caller.uid,
      cleanName,
      typeof description === "string" ? description : "",
      params && typeof params === "object" ? params : {}
    );
    res.status(201).json({ preset });
  });

  router.patch("/podcast/presets/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const { name, description, params } = (req.body || {}) as {
      name?: string;
      description?: string;
      params?: Record<string, unknown>;
    };
    const updated = updatePodcastPreset(caller.uid, paramStr(req.params.id), {
      name,
      description,
      params,
    });
    if (!updated) {
      res.status(404).json({ error: "Custom preset not found." });
      return;
    }
    res.json({ preset: updated });
  });

  router.delete("/podcast/presets/:id", async (req: Request, res: Response) => {
    const caller = await deps.requireVerifiedCaller(req, res);
    if (!caller) return;
    const deleted = deletePodcastPreset(caller.uid, paramStr(req.params.id));
    res.json({ deleted });
  });

  return router;
}
