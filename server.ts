import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { createStudioRouter } from "./server/studioRoutes.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

interface VerifiedCaller {
  uid: string;
  email: string;
  displayName: string;
}

const DEFAULT_STUDIO_CALLER: VerifiedCaller = {
  uid: "studio-local",
  email: "studio@cadence.local",
  displayName: "Studio User",
};

async function requireVerifiedCaller(
  _req: Request,
  _res: Response
): Promise<VerifiedCaller | null> {
  return DEFAULT_STUDIO_CALLER;
}

type GeminiVoiceName = "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";
type TtsModelId = "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts";

interface VoiceLookupEntry {
  id: string;
  name: string;
  geminiVoice: GeminiVoiceName;
  defaultStyle: string;
  accent: string;
  category: string;
}

const VOICE_MAP: Record<string, VoiceLookupEntry> = {
  roger: {
    id: "roger",
    name: "Roger",
    geminiVoice: "Charon",
    defaultStyle: "Laid-back, casual, resonant male voice with effortless conversational warmth and relaxed pacing",
    accent: "American",
    category: "Conversational",
  },
  aria: {
    id: "aria",
    name: "Aria",
    geminiVoice: "Kore",
    defaultStyle: "Expressive, articulate, poised female voice with natural warmth and subtle inflection",
    accent: "American",
    category: "Narrative",
  },
  sarah: {
    id: "sarah",
    name: "Sarah",
    geminiVoice: "Zephyr",
    defaultStyle: "Soft, mature, reassuring young adult female voice ideal for clear news and narration",
    accent: "American",
    category: "Broadcast",
  },
  laura: {
    id: "laura",
    name: "Laura",
    geminiVoice: "Kore",
    defaultStyle: "Upbeat, expressive young female voice with bright social media energy",
    accent: "American",
    category: "Conversational",
  },
  charlie: {
    id: "charlie",
    name: "Charlie",
    geminiVoice: "Puck",
    defaultStyle: "Natural, friendly, conversational Australian male voice with relaxed charm",
    accent: "Australian",
    category: "Conversational",
  },
  george: {
    id: "george",
    name: "George",
    geminiVoice: "Charon",
    defaultStyle: "Warm, resonant British male storyteller with rich documentary gravitas",
    accent: "British",
    category: "Narrative",
  },
  callum: {
    id: "callum",
    name: "Callum",
    geminiVoice: "Fenrir",
    defaultStyle: "Intense, gravelly transatlantic character voice for trailers and video games",
    accent: "Transatlantic",
    category: "Character",
  },
  river: {
    id: "river",
    name: "River",
    geminiVoice: "Zephyr",
    defaultStyle: "Confident, calm, neutral-toned conversational voice with smooth modern cadence",
    accent: "American",
    category: "Conversational",
  },
  liam: {
    id: "liam",
    name: "Liam",
    geminiVoice: "Puck",
    defaultStyle: "Articulate young adult American male voice with clear educational pacing",
    accent: "American",
    category: "Narrative",
  },
  charlotte: {
    id: "charlotte",
    name: "Charlotte",
    geminiVoice: "Zephyr",
    defaultStyle: "Poised, alluring Swedish-accented English voice for dramatic storytelling and games",
    accent: "Swedish",
    category: "Character",
  },
  alice: {
    id: "alice",
    name: "Alice",
    geminiVoice: "Kore",
    defaultStyle: "Confident, crisp British news anchor with polished Received Pronunciation",
    accent: "British",
    category: "Broadcast",
  },
  matilda: {
    id: "matilda",
    name: "Matilda",
    geminiVoice: "Kore",
    defaultStyle: "Warm, welcoming American audiobook narrator with rich storytelling cadence",
    accent: "American",
    category: "Narrative",
  },
  will: {
    id: "will",
    name: "Will",
    geminiVoice: "Puck",
    defaultStyle: "Friendly, positive, upbeat young American male voice for social media",
    accent: "American",
    category: "Conversational",
  },
  jessica: {
    id: "jessica",
    name: "Jessica",
    geminiVoice: "Zephyr",
    defaultStyle: "Expressive, energetic young American female conversational voice",
    accent: "American",
    category: "Conversational",
  },
  eric: {
    id: "eric",
    name: "Eric",
    geminiVoice: "Charon",
    defaultStyle: "Trustworthy, friendly middle-aged American male conversational narrator",
    accent: "American",
    category: "Conversational",
  },
  chris: {
    id: "chris",
    name: "Chris",
    geminiVoice: "Puck",
    defaultStyle: "Casual, natural American male voice speaking effortlessly like a friend",
    accent: "American",
    category: "Conversational",
  },
  brian: {
    id: "brian",
    name: "Brian",
    geminiVoice: "Fenrir",
    defaultStyle: "Deep, smooth, comforting American narrator with rich baritone warmth",
    accent: "American",
    category: "Narrative",
  },
  daniel: {
    id: "daniel",
    name: "Daniel",
    geminiVoice: "Charon",
    defaultStyle: "Authoritative, articulate British news and documentary broadcaster",
    accent: "British",
    category: "Broadcast",
  },
  lily: {
    id: "lily",
    name: "Lily",
    geminiVoice: "Zephyr",
    defaultStyle: "Warm, velvety, refined British female voice for audiobooks and calm narration",
    accent: "British",
    category: "Narrative",
  },
  bill: {
    id: "bill",
    name: "Bill",
    geminiVoice: "Fenrir",
    defaultStyle: "Wise, weathered, trustworthy senior American documentary narrator",
    accent: "American",
    category: "Narrative",
  },
  rachel: {
    id: "rachel",
    name: "Rachel",
    geminiVoice: "Kore",
    defaultStyle: "Calm, clear, classic American female narration voice",
    accent: "American",
    category: "Narrative",
  },
  adam: {
    id: "adam",
    name: "Adam",
    geminiVoice: "Fenrir",
    defaultStyle: "Deep, bold, commanding American narrator for trailers and viral explainers",
    accent: "American",
    category: "Broadcast",
  },
  antoni: {
    id: "antoni",
    name: "Antoni",
    geminiVoice: "Puck",
    defaultStyle: "Well-rounded, expressive young American male voice for general narration",
    accent: "American",
    category: "Narrative",
  },
  bella: {
    id: "bella",
    name: "Bella",
    geminiVoice: "Zephyr",
    defaultStyle: "Soft, gentle, soothing young female voice for meditation and stories",
    accent: "American",
    category: "Wellness",
  },
  domi: {
    id: "domi",
    name: "Domi",
    geminiVoice: "Kore",
    defaultStyle: "Strong, assertive, high-confidence young female voice for promos and trailers",
    accent: "American",
    category: "Character",
  },
  josh: {
    id: "josh",
    name: "Josh",
    geminiVoice: "Charon",
    defaultStyle: "Deep, smooth young American male narrator with modern podcast presence",
    accent: "American",
    category: "Narrative",
  },
  sam: {
    id: "sam",
    name: "Sam",
    geminiVoice: "Puck",
    defaultStyle: "Slightly raspy, authentic young male voice with dynamic storytelling range",
    accent: "American",
    category: "Character",
  },
  aarav: {
    id: "aarav",
    name: "Aarav",
    geminiVoice: "Puck",
    defaultStyle: "Warm, fluent Hindi and Indian English conversational speaker with clear natural pronunciation",
    accent: "Indian / Hindi",
    category: "Conversational",
  },
  ananya: {
    id: "ananya",
    name: "Ananya",
    geminiVoice: "Kore",
    defaultStyle: "Polished, expressive Hindi storyteller and studio presenter with gentle warmth",
    accent: "Indian / Hindi",
    category: "Narrative",
  },
  vikram: {
    id: "vikram",
    name: "Vikram",
    geminiVoice: "Fenrir",
    defaultStyle: "Deep, authoritative Hindi & Indian English broadcast narrator with commanding clarity",
    accent: "Indian / Hindi",
    category: "Broadcast",
  },
  priya: {
    id: "priya",
    name: "Priya",
    geminiVoice: "Zephyr",
    defaultStyle: "Gentle, reassuring Hindi and Hinglish voice ideal for meditation, wellness, and customer care",
    accent: "Indian / Hindi",
    category: "Wellness",
  },
  marcus: {
    id: "marcus",
    name: "Marcus",
    geminiVoice: "Fenrir",
    defaultStyle: "Confident, grounded broadcast anchor with crisp consonant articulation",
    accent: "American",
    category: "Broadcast",
  },
  elena: {
    id: "elena",
    name: "Elena",
    geminiVoice: "Zephyr",
    defaultStyle: "Expressive literary audiobook narrator with measured, thoughtful pauses",
    accent: "Transatlantic",
    category: "Narrative",
  },
  julian: {
    id: "julian",
    name: "Julian",
    geminiVoice: "Puck",
    defaultStyle: "Engaging, curious podcast host with upbeat conversational energy",
    accent: "American",
    category: "Conversational",
  },
  soren: {
    id: "soren",
    name: "Soren",
    geminiVoice: "Charon",
    defaultStyle: "Unhurried, tranquil, reassuring voice with gentle breathing room",
    accent: "Nordic-neutral",
    category: "Wellness",
  },
  claire: {
    id: "claire",
    name: "Claire",
    geminiVoice: "Zephyr",
    defaultStyle: "Approachable, empathetic customer specialist with clear diction",
    accent: "Canadian",
    category: "Conversational",
  },
  theo: {
    id: "theo",
    name: "Theo",
    geminiVoice: "Puck",
    defaultStyle: "Quick-witted, playful British storyteller with lively inflection",
    accent: "British",
    category: "Character",
  },
  nadia: {
    id: "nadia",
    name: "Nadia",
    geminiVoice: "Kore",
    defaultStyle: "Precise, objective investigative journalist reporting from studio",
    accent: "American",
    category: "Broadcast",
  },
  victor: {
    id: "victor",
    name: "Victor",
    geminiVoice: "Fenrir",
    defaultStyle: "Gritty, cinematic trailer narrator with commanding low resonance",
    accent: "Mid-Atlantic",
    category: "Character",
  },
  maya: {
    id: "maya",
    name: "Maya",
    geminiVoice: "Zephyr",
    defaultStyle: "Soft, encouraging wellness guide with unhurried, soothing tone",
    accent: "Australian",
    category: "Wellness",
  },
  devon: {
    id: "devon",
    name: "Devon",
    geminiVoice: "Charon",
    defaultStyle: "Calm, structured technical educator explaining complex concepts clearly",
    accent: "American",
    category: "Broadcast",
  },
  lyra: {
    id: "lyra",
    name: "Lyra",
    geminiVoice: "Kore",
    defaultStyle: "Sleek, composed spacecraft interface voice with subtle warmth",
    accent: "Neutral",
    category: "Character",
  },
};

const VALID_GEMINI_VOICES = new Set<GeminiVoiceName>([
  "Kore",
  "Puck",
  "Charon",
  "Fenrir",
  "Zephyr",
]);

function getAiClient(apiVersion?: "v1beta" | "v1alpha"): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function resolveVoice(
  voiceIdOrName?: string,
  overrideGeminiVoice?: string
): VoiceLookupEntry {
  const key = (voiceIdOrName || "roger").trim().toLowerCase();
  const base = VOICE_MAP[key];
  const validOverride =
    overrideGeminiVoice &&
    VALID_GEMINI_VOICES.has(overrideGeminiVoice as GeminiVoiceName)
      ? (overrideGeminiVoice as GeminiVoiceName)
      : undefined;

  if (base) {
    return validOverride ? { ...base, geminiVoice: validOverride } : base;
  }
  const capitalized = (key.charAt(0).toUpperCase() + key.slice(1)) as GeminiVoiceName;
  if (VALID_GEMINI_VOICES.has(capitalized)) {
    return {
      id: key,
      name: capitalized,
      geminiVoice: validOverride || capitalized,
      defaultStyle: "Natural, articulate studio narration",
      accent: "Neutral",
      category: "Narrative",
    };
  }
  return {
    id: key,
    name: voiceIdOrName || "Custom Voice",
    geminiVoice: validOverride || "Charon",
    defaultStyle: "Natural, articulate studio narration",
    accent: "Neutral",
    category: "Custom",
  };
}

interface SpeechStyleOptions {
  baseStyle: string;
  customStyle?: string;
  language?: string;
  accent?: string;
  emotion?: string;
  pace?: number;
  pitch?: number;
  stability?: number;
  similarity?: number;
  expressiveness?: number;
}

function buildSpeechStyle(opts: SpeechStyleOptions): string {
  const parts: string[] = [];

  if (opts.customStyle && opts.customStyle.trim().length > 0) {
    parts.push(opts.customStyle.trim());
  } else {
    parts.push(opts.baseStyle);
  }

  if (
    opts.language &&
    opts.language !== "Auto-detect" &&
    opts.language.trim().length > 0
  ) {
    parts.push(`spoken fluently in ${opts.language.trim()}`);
  }

  if (opts.accent && opts.accent !== "Voice Default" && opts.accent.trim()) {
    parts.push(`${opts.accent.trim()} accent`);
  }

  if (opts.emotion && opts.emotion !== "Balanced" && opts.emotion.trim()) {
    parts.push(`${opts.emotion.trim().toLowerCase()} emotional tone`);
  }

  if (typeof opts.pace === "number") {
    if (opts.pace <= 0.8) parts.push("slow, deliberate speaking pace");
    else if (opts.pace < 0.94) parts.push("slightly unhurried speaking pace");
    else if (opts.pace >= 1.25) parts.push("fast, brisk speaking pace");
    else if (opts.pace > 1.06) parts.push("slightly brisk speaking pace");
  }

  if (typeof opts.pitch === "number") {
    if (opts.pitch <= -4) parts.push("much deeper, lower vocal pitch");
    else if (opts.pitch <= -1.5) parts.push("slightly lower, warmer pitch");
    else if (opts.pitch >= 4) parts.push("brighter, higher vocal pitch");
    else if (opts.pitch >= 1.5) parts.push("slightly lifted, higher pitch");
  }

  if (typeof opts.stability === "number") {
    if (opts.stability >= 75) parts.push("highly consistent, steady vocal delivery");
    else if (opts.stability <= 30) parts.push("dynamic, varied vocal inflection");
  }

  if (typeof opts.similarity === "number") {
    if (opts.similarity >= 80) parts.push("crisp studio close-mic clarity");
    else if (opts.similarity <= 30) parts.push("soft, natural room texture");
  }

  if (typeof opts.expressiveness === "number") {
    if (opts.expressiveness >= 75) parts.push("richly expressive emotional range");
    else if (opts.expressiveness <= 25)
      parts.push("restrained, even, matter-of-fact delivery");
  }

  return parts.join("; ");
}

function isSchemaFieldError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Unknown name") ||
    msg.includes("Cannot find field") ||
    msg.includes("INVALID_ARGUMENT")
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("429") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("503")
  );
}

const TTS_CACHE = new Map<string, { audioBase64: string; model: TtsModelId }>();
const MAX_TTS_CACHE_SIZE = 150;
const modelCooldownUntil: Record<TtsModelId, number> = {
  "gemini-3.8-flash-lite-tts": 0,
  "gemini-3.8-flash-tts": 0,
};

function getCachedTts(key: string) {
  const hit = TTS_CACHE.get(key);
  if (!hit) return undefined;
  TTS_CACHE.delete(key);
  TTS_CACHE.set(key, hit);
  return hit;
}

function setCachedTts(
  key: string,
  val: { audioBase64: string; model: TtsModelId }
) {
  if (TTS_CACHE.size >= MAX_TTS_CACHE_SIZE) {
    const oldestKey = TTS_CACHE.keys().next().value;
    if (oldestKey) TTS_CACHE.delete(oldestKey);
  }
  TTS_CACHE.set(key, val);
}

async function synthesizeSingleSpeech(params: {
  text: string;
  model: TtsModelId;
  geminiVoice: GeminiVoiceName;
  style: string;
}): Promise<{ audioBase64: string; model: TtsModelId }> {
  const cacheKey = `${params.geminiVoice}|${params.style}|${params.text}`;
  const cached = getCachedTts(cacheKey);
  if (cached) {
    return cached;
  }

  const alternateModel: TtsModelId =
    params.model === "gemini-3.8-flash-lite-tts"
      ? "gemini-3.8-flash-tts"
      : "gemini-3.8-flash-lite-tts";

  const now = Date.now();
  const primaryInCooldown = modelCooldownUntil[params.model] > now;
  const altInCooldown = modelCooldownUntil[alternateModel] > now;

  const modelOrder: TtsModelId[] =
    primaryInCooldown && !altInCooldown
      ? [alternateModel, params.model]
      : [params.model, alternateModel];

  const attempts: Array<{
    apiVersion: "v1beta" | "v1alpha";
    useSpeechMetadata: boolean;
    useSpeechConfig: boolean;
    inlineStylePrompt: boolean;
  }> = [
    {
      apiVersion: "v1beta",
      useSpeechMetadata: true,
      useSpeechConfig: true,
      inlineStylePrompt: false,
    },
    {
      apiVersion: "v1alpha",
      useSpeechMetadata: true,
      useSpeechConfig: true,
      inlineStylePrompt: false,
    },
    {
      apiVersion: "v1beta",
      useSpeechMetadata: false,
      useSpeechConfig: true,
      inlineStylePrompt: true,
    },
    {
      apiVersion: "v1beta",
      useSpeechMetadata: false,
      useSpeechConfig: false,
      inlineStylePrompt: true,
    },
  ];

  let lastError: unknown;

  for (const activeModel of modelOrder) {
    let modelRateLimited = false;

    for (const attempt of attempts) {
      for (let retry = 0; retry < 2; retry++) {
        try {
          const ai = getAiClient(attempt.apiVersion);
          const partText = attempt.inlineStylePrompt
            ? `Speak in this style (${params.style}): ${params.text}`
            : params.text;

          const part = attempt.useSpeechMetadata
            ? { text: partText, speechMetadata: { style: params.style } }
            : { text: partText };

          const config: Record<string, unknown> = {
            responseModalities: ["AUDIO"],
          };

          if (attempt.useSpeechConfig) {
            config.speechConfig = {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: params.geminiVoice,
                },
              },
            };
          }

          const response = await ai.models.generateContent({
            model: activeModel,
            contents: [
              {
                role: "user",
                parts: [part],
              },
            ],
            config,
          });

          const base64Audio =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

          if (base64Audio) {
            const result = { audioBase64: base64Audio, model: activeModel };
            setCachedTts(cacheKey, result);
            return result;
          }
          lastError = new Error(
            "The speech model did not return audio data. Try adjusting the script."
          );
          break;
        } catch (err) {
          lastError = err;
          if (isRateLimitError(err)) {
            if (retry === 0) {
              await sleep(600);
              continue;
            }
            modelCooldownUntil[activeModel] = Date.now() + 60_000;
            modelRateLimited = true;
            break;
          }
          if (!isSchemaFieldError(err)) {
            throw err;
          }
          break;
        }
      }

      if (modelRateLimited) {
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Speech synthesis failed across available API modes.");
}

async function synthesizeDialogueSpeech(params: {
  speakerA: { name: string; geminiVoice: GeminiVoiceName; style: string };
  speakerB: { name: string; geminiVoice: GeminiVoiceName; style: string };
  lines: Array<{ speaker: "A" | "B"; text: string }>;
}): Promise<string> {
  const attempts: Array<{
    apiVersion: "v1beta" | "v1alpha";
    useSpeechMetadata: boolean;
  }> = [
    { apiVersion: "v1beta", useSpeechMetadata: true },
    { apiVersion: "v1alpha", useSpeechMetadata: true },
    { apiVersion: "v1beta", useSpeechMetadata: false },
  ];

  let lastError: unknown;

  for (const attempt of attempts) {
    for (let retry = 0; retry < 3; retry++) {
      try {
        const ai = getAiClient(attempt.apiVersion);
        const parts = params.lines.map((line) => {
          const isA = line.speaker === "A";
          const speakerLabel = isA ? params.speakerA.name : params.speakerB.name;
          const speakerStyle = isA ? params.speakerA.style : params.speakerB.style;
          const lineText = `${speakerLabel}: ${line.text}`;
          return attempt.useSpeechMetadata
            ? {
                text: lineText,
                speechMetadata: {
                  speaker: speakerLabel,
                  style: speakerStyle,
                },
              }
            : { text: lineText };
        });

        const response = await ai.models.generateContent({
          model: "gemini-3.8-flash-tts",
          contents: [
            {
              role: "user",
              parts,
            },
          ],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: [
                  {
                    speaker: params.speakerA.name,
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: params.speakerA.geminiVoice,
                      },
                    },
                  },
                  {
                    speaker: params.speakerB.name,
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: params.speakerB.geminiVoice,
                      },
                    },
                  },
                ],
              },
            },
          },
        });

        const base64Audio =
          response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

        if (base64Audio) {
          return base64Audio;
        }
        lastError = new Error("Dialogue synthesis returned no audio data.");
        break;
      } catch (err) {
        lastError = err;
        if (isRateLimitError(err) && retry < 2) {
          await sleep(800 * (retry + 1));
          continue;
        }
        if (!isSchemaFieldError(err)) {
          throw err;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Dialogue synthesis failed.");
}

function computeWavDurationSeconds(base64Audio: string): number {
  const byteLength = Buffer.from(base64Audio, "base64").length;
  const pcmBytes = Math.max(0, byteLength - 44);
  const duration = pcmBytes / (24000 * 2);
  return Math.round(duration * 10) / 10;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("GEMINI_API_KEY is not configured")) {
    return {
      status: 500,
      message:
        "Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (
    raw.includes("PERMISSION_DENIED") ||
    raw.includes("API_KEY_INVALID") ||
    raw.includes("403")
  ) {
    return {
      status: 403,
      message:
        "API key permission denied or invalid. Please verify your GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message:
        "Rate limit or quota exceeded. Please wait briefly or check your quota in Settings > Secrets.",
    };
  }
  if (raw.includes("NOT_FOUND") || raw.includes("404")) {
    return {
      status: 404,
      message: "Requested speech synthesis model was not found.",
    };
  }
  return {
    status: 500,
    message: raw || "Speech synthesis failed unexpectedly.",
  };
}

async function startServer() {
  const app = express();
  const defaultJson = express.json({ limit: "2mb" });
  const largeAudioPaths = new Set([
    "/api/audio/convert",
    "/api/audio/effects",
    "/api/audio/mix",
    "/api/voice-clone/create",
    "/api/voice-changer/transform",
    "/api/dubbing/dub",
    "/api/stt/transcribe",
    "/api/history",
    "/api/audiobooks/export",
    "/api/podcast/enhance",
    "/api/podcast/export",
  ]);
  app.use((req, res, next) => {
    const normalizedPath = req.path.length > 1 ? req.path.replace(/\/+$/, "") : req.path;
    if (largeAudioPaths.has(normalizedPath)) return next();
    return defaultJson(req, res, next);
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "cadence-tts-studio" });
  });

  app.use(
    "/api",
    createStudioRouter({
      requireVerifiedCaller,
      synthesizeSingleSpeech,
      registerCustomVoiceInMemory: (entry) => {
        VOICE_MAP[entry.id] = entry;
      },
      removeCustomVoiceInMemory: (id) => {
        delete VOICE_MAP[id];
      },
      formatApiError,
    })
  );

  app.get("/api/voices", (_req: Request, res: Response) => {
    res.json({
      voices: Object.values(VOICE_MAP),
      unlimitedCustomVoices: true,
      models: [
        {
          id: "gemini-3.8-flash-lite-tts",
          name: "Flash Lite TTS",
          supportsDialogue: false,
        },
        {
          id: "gemini-3.8-flash-tts",
          name: "Flash Expressive TTS",
          supportsDialogue: true,
        },
      ],
    });
  });

  // Register a custom voice persona for studio & REST API usage (unlimited)
  app.post("/api/voices/custom", (req: Request, res: Response) => {
    const { id, name, geminiVoice, defaultStyle, accent, category } = req.body as {
      id?: string;
      name?: string;
      geminiVoice?: string;
      defaultStyle?: string;
      accent?: string;
      category?: string;
    };

    const cleanName = (name || "").trim().slice(0, 64);
    if (!cleanName) {
      res.status(400).json({ error: "Custom voice name is required." });
      return;
    }

    const baseSlug =
      (id || cleanName)
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "") || `custom-${Date.now()}`;

    const resolvedGemini: GeminiVoiceName =
      geminiVoice && VALID_GEMINI_VOICES.has(geminiVoice as GeminiVoiceName)
        ? (geminiVoice as GeminiVoiceName)
        : "Charon";

    const entry: VoiceLookupEntry = {
      id: baseSlug,
      name: cleanName,
      geminiVoice: resolvedGemini,
      defaultStyle:
        (defaultStyle || "").trim() ||
        "Natural, articulate custom studio voice",
      accent: (accent || "").trim() || "Voice Default",
      category: (category || "").trim() || "Conversational",
    };

    VOICE_MAP[entry.id] = entry;
    res.json({ voice: entry, totalVoices: Object.keys(VOICE_MAP).length });
  });

  app.delete("/api/voices/custom/:id", (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const key = (rawId || "").trim().toLowerCase();
    if (key && VOICE_MAP[key] && key.startsWith("custom-")) {
      delete VOICE_MAP[key];
    }
    res.json({ removed: key, totalVoices: Object.keys(VOICE_MAP).length });
  });

  // Single-speaker studio generation endpoint
  app.post("/api/tts/generate", async (req: Request, res: Response) => {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const {
        text,
        voiceId,
        geminiVoice,
        model,
        language,
        accent,
        emotion,
        style,
        pace,
        pitch,
        stability,
        similarity,
        expressiveness,
      } = req.body as {
        text?: string;
        voiceId?: string;
        geminiVoice?: string;
        model?: TtsModelId;
        language?: string;
        accent?: string;
        emotion?: string;
        style?: string;
        pace?: number;
        pitch?: number;
        stability?: number;
        similarity?: number;
        expressiveness?: number;
      };

      const trimmedText = (text || "").trim();
      if (!trimmedText) {
        res.status(400).json({ error: "Text input is required." });
        return;
      }
      if (trimmedText.length > 5000) {
        res.status(400).json({
          error: "Text exceeds the 5,000-character single-generation limit.",
        });
        return;
      }

      const selectedVoice = resolveVoice(voiceId, geminiVoice);
      const selectedModel: TtsModelId =
        model === "gemini-3.8-flash-lite-tts"
          ? "gemini-3.8-flash-lite-tts"
          : "gemini-3.8-flash-tts";

      const resolvedStyle = buildSpeechStyle({
        baseStyle: selectedVoice.defaultStyle,
        customStyle: style,
        language,
        accent,
        emotion,
        pace,
        pitch,
        stability,
        similarity,
        expressiveness,
      });

      const synth = await synthesizeSingleSpeech({
        text: trimmedText,
        model: selectedModel,
        geminiVoice: selectedVoice.geminiVoice,
        style: resolvedStyle,
      });

      const durationSeconds = computeWavDurationSeconds(synth.audioBase64);

      res.json({
        audioBase64: synth.audioBase64,
        mimeType: "audio/wav",
        durationSeconds,
        model: synth.model,
        voiceId: selectedVoice.id,
        voiceName: selectedVoice.name,
        geminiVoice: selectedVoice.geminiVoice,
        style: resolvedStyle,
        characterCount: trimmedText.length,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Dual-speaker dialogue / screenplay synthesis using gemini-3.8-flash-tts
  app.post("/api/tts/dialogue", async (req: Request, res: Response) => {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const { speakerA, speakerB, lines } = req.body as {
        speakerA?: {
          label?: string;
          voiceId?: string;
          geminiVoice?: string;
          language?: string;
          accent?: string;
          emotion?: string;
          style?: string;
        };
        speakerB?: {
          label?: string;
          voiceId?: string;
          geminiVoice?: string;
          language?: string;
          accent?: string;
          emotion?: string;
          style?: string;
        };
        lines?: Array<{ speaker: "A" | "B"; text: string }>;
      };

      if (!Array.isArray(lines) || lines.length === 0) {
        res.status(400).json({ error: "At least one dialogue line is required." });
        return;
      }

      const cleanLines = lines
        .map((l) => ({
          speaker: (l.speaker === "B" ? "B" : "A") as "A" | "B",
          text: (l.text || "").trim(),
        }))
        .filter((l) => l.text.length > 0);

      if (cleanLines.length === 0) {
        res.status(400).json({ error: "Dialogue lines cannot be empty." });
        return;
      }

      const voiceA = resolveVoice(
        speakerA?.voiceId || "roger",
        speakerA?.geminiVoice
      );
      const voiceB = resolveVoice(
        speakerB?.voiceId || "aria",
        speakerB?.geminiVoice
      );

      const nameA = (speakerA?.label || voiceA.name || "Host").trim().slice(0, 32);
      let nameB = (speakerB?.label || voiceB.name || "Guest").trim().slice(0, 32);
      if (nameA.toLowerCase() === nameB.toLowerCase()) {
        nameB = `${nameB} 2`;
      }

      const totalChars = cleanLines.reduce((acc, item) => acc + item.text.length, 0);
      if (totalChars > 6000) {
        res.status(400).json({
          error: "Combined dialogue exceeds the 6,000-character limit.",
        });
        return;
      }

      const styleA = buildSpeechStyle({
        baseStyle: voiceA.defaultStyle,
        customStyle: speakerA?.style,
        language: speakerA?.language,
        accent: speakerA?.accent,
        emotion: speakerA?.emotion,
      });
      const styleB = buildSpeechStyle({
        baseStyle: voiceB.defaultStyle,
        customStyle: speakerB?.style,
        language: speakerB?.language,
        accent: speakerB?.accent,
        emotion: speakerB?.emotion,
      });

      const base64Audio = await synthesizeDialogueSpeech({
        speakerA: {
          name: nameA,
          geminiVoice: voiceA.geminiVoice,
          style: styleA,
        },
        speakerB: {
          name: nameB,
          geminiVoice: voiceB.geminiVoice,
          style: styleB,
        },
        lines: cleanLines,
      });

      const durationSeconds = computeWavDurationSeconds(base64Audio);

      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
        durationSeconds,
        model: "gemini-3.8-flash-tts",
        characterCount: totalChars,
        speakers: [nameA, nameB],
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Conversational Voice Agent endpoint: generates LLM reply + speaks it via Gemini TTS
  app.post("/api/agent/chat", async (req: Request, res: Response) => {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const {
        messages,
        systemPrompt,
        voiceId,
        geminiVoice,
        language,
        agentName,
      } = req.body as {
        messages?: Array<{ role: "user" | "assistant"; text: string }>;
        systemPrompt?: string;
        voiceId?: string;
        geminiVoice?: string;
        language?: string;
        agentName?: string;
      };

      const cleanMessages = (messages || []).filter((m) => m.text?.trim());
      if (cleanMessages.length === 0) {
        res.status(400).json({ error: "Please send a message to the voice agent." });
        return;
      }

      const selectedVoice = resolveVoice(voiceId || "roger", geminiVoice);

      const langInstruction =
        language && language !== "Auto-detect"
          ? `Respond strictly in ${language}.`
          : "Match the user's language (English, Hindi, Hinglish, etc.).";

      const conversationPrompt = cleanMessages
        .slice(-10)
        .map((m) => `${m.role === "user" ? "User" : agentName || selectedVoice.name}: ${m.text}`)
        .join("\n");

      const ai = getAiClient();
      const sysInst = `${systemPrompt || "You are a helpful conversational voice agent."} ${langInstruction} Keep replies concise (1 to 3 short spoken sentences), natural to say aloud, and never use markdown symbols like asterisks or bullet points.`;

      let replyText = "";
      let lastTextErr: unknown;
      for (const modelName of ["gemini-4-hydrogen", "gemini-3.1-flash-lite"] as const) {
        try {
          const llmRes = await ai.models.generateContent({
            model: modelName,
            contents: `${conversationPrompt}\n${agentName || selectedVoice.name}:`,
            config: {
              systemInstruction: sysInst,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          replyText = (llmRes.text || "").trim();
          if (replyText) break;
        } catch (err) {
          lastTextErr = err;
          if (!isRateLimitError(err)) {
            throw err;
          }
        }
      }

      if (!replyText) {
        throw lastTextErr || new Error("Agent did not produce a reply.");
      }

      const speechStyle = buildSpeechStyle({
        baseStyle: selectedVoice.defaultStyle,
        language,
      });

      const synth = await synthesizeSingleSpeech({
        text: replyText,
        model: "gemini-3.8-flash-tts",
        geminiVoice: selectedVoice.geminiVoice,
        style: speechStyle,
      });

      const durationSeconds = computeWavDurationSeconds(synth.audioBase64);

      res.json({
        replyText,
        audioBase64: synth.audioBase64,
        mimeType: "audio/wav",
        durationSeconds,
        model: synth.model,
        voiceId: selectedVoice.id,
        voiceName: selectedVoice.name,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Cadence REST API endpoint: POST /api/v1/text-to-speech/:voiceId
  app.post(
    "/api/v1/text-to-speech/:voiceId",
    async (req: Request, res: Response) => {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      try {
        const { voiceId } = req.params;
        const { text, model_id, voice_settings } = req.body as {
          text?: string;
          model_id?: string;
          voice_settings?: {
            gemini_voice?: string;
            style?: string;
            language?: string;
            accent?: string;
            emotion?: string;
            stability?: number;
            similarity_boost?: number;
            similarity?: number;
            speed?: number;
            expressiveness?: number;
          };
        };

        const trimmedText = (text || "").trim();
        if (!trimmedText) {
          res.status(400).json({
            detail: { status: "invalid_request", message: "text is required" },
          });
          return;
        }

        const selectedVoice = resolveVoice(
          Array.isArray(voiceId) ? voiceId[0] : voiceId,
          voice_settings?.gemini_voice
        );
        const selectedModel: TtsModelId =
          model_id === "gemini-3.8-flash-lite-tts"
            ? "gemini-3.8-flash-lite-tts"
            : "gemini-3.8-flash-tts";

        const resolvedStyle = buildSpeechStyle({
          baseStyle: selectedVoice.defaultStyle,
          customStyle: voice_settings?.style,
          language: voice_settings?.language,
          accent: voice_settings?.accent,
          emotion: voice_settings?.emotion,
          pace: voice_settings?.speed,
          stability: voice_settings?.stability,
          similarity:
            voice_settings?.similarity ?? voice_settings?.similarity_boost,
          expressiveness: voice_settings?.expressiveness,
        });

        const synth = await synthesizeSingleSpeech({
          text: trimmedText,
          model: selectedModel,
          geminiVoice: selectedVoice.geminiVoice,
          style: resolvedStyle,
        });

        const base64Audio = synth.audioBase64;
        const wavBuffer = Buffer.from(base64Audio, "base64");
        const durationSeconds = computeWavDurationSeconds(base64Audio);

        if (req.query.format === "json") {
          res.json({
            audio_base64: base64Audio,
            content_type: "audio/wav",
            duration_seconds: durationSeconds,
            voice_id: selectedVoice.id,
            model_id: synth.model,
            character_count: trimmedText.length,
          });
          return;
        }

        res.setHeader("Content-Type", "audio/wav");
        res.setHeader("Content-Length", wavBuffer.length.toString());
        res.setHeader(
          "Content-Disposition",
          `inline; filename="${selectedVoice.id}-speech.wav"`
        );
        res.setHeader("X-Character-Count", trimmedText.length.toString());
        res.setHeader("X-Audio-Duration-Seconds", durationSeconds.toString());
        res.send(wavBuffer);
      } catch (err) {
        const formatted = formatApiError(err);
        res.status(formatted.status).json({
          detail: { status: "error", message: formatted.message },
        });
      }
    }
  );

  // Script polish helper using gemini-4-hydrogen with fallback
  app.post("/api/tts/polish", async (req: Request, res: Response) => {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return;

    try {
      const { text, goal, language } = req.body as {
        text?: string;
        goal?: string;
        language?: string;
      };
      const trimmed = (text || "").trim();
      if (!trimmed) {
        res.status(400).json({ error: "Enter a draft or topic first." });
        return;
      }

      const langRule =
        language && language !== "Auto-detect"
          ? `Write the refined script in ${language}.`
          : "Keep the same language as the input (e.g., Hindi if input is Hindi, English if English).";

      const ai = getAiClient();
      let polished = "";
      let lastErr: unknown;
      for (const modelName of ["gemini-4-hydrogen", "gemini-3.1-flash-lite"] as const) {
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: `Rewrite or expand the following text so it sounds natural, vivid, and rhythmic when spoken aloud by a voice actor. ${langRule} Keep it concise (under 90 words). Use subtle punctuation for natural pauses, and optionally include at most one <breath> cue where natural. Return ONLY the spoken script text with no quotes or commentary.\n\nTone goal: ${goal || "natural spoken narration"}\n\nInput:\n${trimmed}`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          });
          polished = (response.text || "").trim();
          if (polished) break;
        } catch (err) {
          lastErr = err;
          if (!isRateLimitError(err)) {
            throw err;
          }
        }
      }

      if (!polished) {
        throw lastErr || new Error("Failed to refine script.");
      }

      res.json({ text: polished });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.use(
    (
      err: { status?: number; statusCode?: number; type?: string; message?: string },
      _req: Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (err?.type === "entity.too.large" || err?.status === 413 || err?.statusCode === 413) {
        res.status(413).json({
          error: "Uploaded audio payload is too large. Please use a shorter clip or a smaller file.",
        });
        return;
      }
      next(err);
    }
  );

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: "spa",
    });
    app.get("/@vite/client", async (_req: Request, res: Response, next: express.NextFunction) => {
      try {
        const transformed = await vite.transformRequest("/@vite/client");
        if (!transformed?.code) {
          next();
          return;
        }
        const patched = transformed.code.replace(
          "transport.connect(createHMRHandler(handleMessage));",
          "/* HMR WebSocket disabled */"
        );
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Cadence Speech Studio running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
