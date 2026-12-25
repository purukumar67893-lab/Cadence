export type GeminiVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type TtsModelId = 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';

export type StudioView =
  | 'dashboard'
  | 'tts'
  | 'stt'
  | 'changer'
  | 'cloning'
  | 'design'
  | 'dubbing'
  | 'sfx'
  | 'effects'
  | 'podcast-studio'
  | 'projects'
  | 'stories'
  | 'audiobook'
  | 'dialogue'
  | 'agents'
  | 'voices'
  | 'my-voices'
  | 'history'
  | 'settings';

export interface UsageEventRecord {
  id: number;
  eventType: string;
  creditsDelta: number;
  remainingAfter: number;
  detail: string;
  createdAtMs: number;
}

export interface UsageStatusPayload {
  uid: string;
  email: string;
  displayName: string;
  dailyLimit: number;
  usedCredits: number;
  remainingCredits: number;
  dateKey: string;
  timezone: string;
  lastResetAtMs: number;
  nextResetAtMs: number;
  serverNowMs: number;
  recentEvents: UsageEventRecord[];
}

export type VoiceCategory =
  | 'Narrative'
  | 'Conversational'
  | 'Broadcast'
  | 'Character'
  | 'Wellness'
  | 'Storytelling'
  | 'Podcast'
  | 'Professional Narration'
  | 'Anime';

export interface StudioVoice {
  id: string;
  name: string;
  geminiVoice: GeminiVoiceName;
  category: VoiceCategory;
  accent: string;
  gender: 'Female' | 'Male' | 'Neutral';
  ageRange: string;
  toneSummary: string;
  defaultStyle: string;
  description: string;
  sampleText: string;
  avatarUrl?: string;
  monogramBg: string;
  isCustom?: boolean;
  profileKind?: 'clone' | 'design' | 'custom';
  language?: string;
  hasReferenceAudio?: boolean;
  consentAcceptedAt?: string;
}

export interface TtsGenerationSettings {
  voiceId: string;
  model: TtsModelId;
  language: string;
  accent: string;
  emotion: string;
  style: string;
  pace: number; // 0.70 to 1.40
  pitch?: number; // -8 to +8 semitones (style guided)
  stability: number; // 0 to 100
  similarity: number; // 0 to 100
  expressiveness: number; // 0 to 100
}

export interface GeneratedAudioItem {
  id: string;
  mode: 'single' | 'dialogue' | 'agent' | 'effects' | 'podcast' | 'audiobook' | 'story' | 'changer' | 'dubbing' | 'sfx';
  title: string;
  text: string;
  voiceId: string;
  voiceName: string;
  secondaryVoiceName?: string;
  model: TtsModelId | string;
  style: string;
  characterCount: number;
  durationSeconds: number;
  createdAt: string;
  audioBase64?: string;
  hasServerAudio?: boolean;
  isFavorite?: boolean;
  mimeType: string;
}

export interface DialogueLine {
  id: string;
  speaker: 'A' | 'B';
  text: string;
}

export interface DialogueSpeakerConfig {
  label: string;
  voiceId: string;
  language: string;
  accent: string;
  emotion: string;
  style: string;
}

export interface VoiceAgentPreset {
  id: string;
  name: string;
  role: string;
  voiceId: string;
  language: string;
  greeting: string;
  systemPrompt: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  audioBase64?: string;
  durationSeconds?: number;
  createdAt: string;
}

export interface VoiceProfile {
  id: string;
  kind: 'clone' | 'design' | 'custom';
  name: string;
  description: string;
  geminiVoice: GeminiVoiceName;
  category: string;
  gender: 'Female' | 'Male' | 'Neutral';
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

export interface EffectsConfig {
  reverb: number;
  echo: number;
  echoDelayMs: number;
  chorus: number;
  flanger: number;
  pitchShift: number;
  compressor: number;
  gainDb: number;
  highPassHz: number;
  lowPassHz: number;
}

export interface AudioPreset {
  id: string;
  name: string;
  effects: EffectsConfig;
  createdAt: string;
}

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export interface TranscriptRecord {
  id: string;
  title: string;
  language: string;
  transcriptText: string;
  segments: TranscriptSegment[];
  durationSeconds: number;
  hasAudio: boolean;
  mimeType?: string;
  createdAt: string;
}

export interface AudiobookChapter {
  id: string;
  title: string;
  text: string;
  voiceId: string;
  emotion: string;
  audioBase64?: string;
  mimeType?: string;
  durationSeconds?: number;
  status?: 'idle' | 'generating' | 'ready' | 'error';
  error?: string;
}

export interface AudiobookProject {
  id: string;
  title: string;
  author: string;
  chapters: AudiobookChapter[];
  outputFormat: 'mp3' | 'm4b';
  updatedAt?: string;
  createdAt?: string;
}

export interface StoryClip {
  id: string;
  trackId: string;
  title: string;
  audioBase64: string;
  mimeType: string;
  durationSec: number; // full source length
  startSec: number; // timeline start offset
  trimStartSec: number; // offset inside source
  trimEndSec: number; // end inside source
  gainDb: number;
  color: string;
}

export interface StoryTrack {
  id: string;
  name: string;
  muted: boolean;
  gainDb: number;
}

export interface EngineStatusItem {
  id: string;
  name: string;
  role: string;
  kind: 'cloud' | 'local' | 'local_optional';
  installed: boolean;
  status: 'active' | 'missing_key' | 'unavailable' | 'not_installed';
  detail: string;
}

export interface EngineStatusResponse {
  geminiConfigured: boolean;
  ffmpeg: {
    available: boolean;
    version: string;
    encoders: { mp3: boolean; aac: boolean };
  };
  engines: EngineStatusItem[];
}

export interface UserStudioSettings {
  defaultLanguage: string;
  defaultExportFormat: 'wav' | 'mp3' | 'm4b';
  defaultTheme: 'dark' | 'light';
  defaultVoiceId: string;
  audioQuality: 'standard' | 'high' | 'master';
  showAiDisclosure: boolean;
}

export interface PodcastEnhancementParams {
  pitchShift: number; // -12 to +12 semitones
  gainDb: number; // -12 to +12 dB input/stage gain
  bass: number; // -12 to +12 dB
  treble: number; // -12 to +12 dB
  vocalClarity: number; // 0 to 100
  noiseReduction: number; // 0 to 100
  backgroundNoiseRemoval: boolean; // Stronger adaptive ambience/bg removal
  echoRemoval: boolean; // Room echo & reverb tail suppression
  reverb: number; // 0 to 100
  echo: number; // 0 to 100
  compression: number; // 0 to 100
  vocalPresence: number; // 0 to 100
  brightness: number; // 0 to 100
  warmth: number; // 0 to 100
  deEsser: number; // 0 to 100
  volume: number; // 0 to 200 (%)
  speed: number; // 0.5 to 2.0
  highPassHz: number; // 20 to 600 Hz
  lowPassHz: number; // 2000 to 20000 Hz
  stereoEnhancement: number; // 0 to 100
  noiseGate: boolean;
  limiter: boolean;
  autoNormalize: boolean;
  autoVolumeBalance: boolean; // Dynamic frame-by-frame volume balancing (dynaudnorm)
  breathReduction: boolean;
  deClick: boolean;
  eqBands: number[]; // 10 bands: [31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k], each -12..+12 dB
}

export interface CustomPodcastPresetRecord {
  id: string;
  name: string;
  description: string;
  params: PodcastEnhancementParams;
  createdAt: string;
  updatedAt: string;
}

export type PodcastExportFormat = 'mp3' | 'wav' | 'wav24' | 'flac' | 'aac' | 'ogg';
export type PodcastBitrate = 64 | 96 | 128 | 192 | 256 | 320;
export type PodcastSampleRate = 44100 | 48000 | 96000;
export type PodcastChannels = 'mono' | 'stereo';

