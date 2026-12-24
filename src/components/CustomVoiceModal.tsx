import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Play,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { ACCENT_OPTIONS } from '../data/voices';
import type {
  GeminiVoiceName,
  StudioVoice,
  VoiceCategory,
} from '../types/studio';

interface CustomVoiceModalProps {
  open: boolean;
  onClose: () => void;
  onCreateVoice: (voice: StudioVoice) => void;
}

const BASE_TIMBRES: Array<{
  id: GeminiVoiceName;
  label: string;
  traits: string;
}> = [
  { id: 'Charon', label: 'Charon', traits: 'Deep, grounded & resonant' },
  { id: 'Kore', label: 'Kore', traits: 'Expressive, articulate & balanced' },
  { id: 'Puck', label: 'Puck', traits: 'Bright, upbeat & conversational' },
  { id: 'Fenrir', label: 'Fenrir', traits: 'Bold, gritty & commanding' },
  { id: 'Zephyr', label: 'Zephyr', traits: 'Soft, airy & calming' },
];

const CATEGORIES: VoiceCategory[] = [
  'Conversational',
  'Narrative',
  'Broadcast',
  'Character',
  'Wellness',
];

const VOICE_DESIGN_IDEAS: Array<{
  name: string;
  geminiVoice: GeminiVoiceName;
  category: VoiceCategory;
  gender: 'Male' | 'Female' | 'Neutral';
  accent: string;
  style: string;
  sampleText: string;
}> = [
  {
    name: 'Kabir — Midnight FM',
    geminiVoice: 'Charon',
    category: 'Conversational',
    gender: 'Male',
    accent: 'Indian / Hindi',
    style:
      'Laid-back late-night Hindi & Hinglish radio host with velvety baritone warmth and gentle pacing',
    sampleText:
      'रात के ग्यारह बज चुके हैं, और आप सुन रहे हैं मिडनाइट स्टूडियो। आराम से बैठिए, आज की कहानी बहुत खास है।',
  },
  {
    name: 'Meera — Storyteller',
    geminiVoice: 'Kore',
    category: 'Narrative',
    gender: 'Female',
    accent: 'Indian / Hindi',
    style:
      'Expressive Indian female audiobook narrator with clear diction and captivating emotional nuance',
    sampleText:
      'बारिश की हल्की बूंदें खिड़की पर दस्तक दे रही थीं, और हर शब्द में एक अनकही दास्तान छुपी थी।',
  },
  {
    name: 'Zane — Tech Founder',
    geminiVoice: 'Puck',
    category: 'Broadcast',
    gender: 'Male',
    accent: 'American',
    style:
      'Crisp, enthusiastic startup keynote presenter with natural cadence and confident upward energy',
    sampleText:
      'Today we are opening unlimited custom voice synthesis so every creator can design the exact voice their story deserves.',
  },
  {
    name: 'Isolde — Noir Detective',
    geminiVoice: 'Fenrir',
    category: 'Character',
    gender: 'Female',
    accent: 'British',
    style:
      'Smoky, deliberate British noir narrator with sharp wit and measured dramatic pauses',
    sampleText:
      'Rain always remembers what the city tries to forget. Step into the light and tell me what really happened.',
  },
  {
    name: 'Sora — Dawn Breath',
    geminiVoice: 'Zephyr',
    category: 'Wellness',
    gender: 'Female',
    accent: 'Neutral Broadcast',
    style:
      'Gentle, unhurried breathwork coach with soothing airy warmth and calm grounding resonance',
    sampleText:
      'Let your shoulders drop away from your ears. Take a slow breath in for four counts, and release any tension.',
  },
];

const MONOGRAM_SWATCHES = [
  'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900',
  'bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900',
  'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900',
  'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900',
];

export function CustomVoiceModal({
  open,
  onClose,
  onCreateVoice,
}: CustomVoiceModalProps) {
  const [name, setName] = useState('');
  const [geminiVoice, setGeminiVoice] = useState<GeminiVoiceName>('Charon');
  const [category, setCategory] = useState<VoiceCategory>('Conversational');
  const [gender, setGender] = useState<'Male' | 'Female' | 'Neutral'>('Male');
  const [accent, setAccent] = useState('American');
  const [stylePrompt, setStylePrompt] = useState(
    'Laid-back, warm, conversational studio voice with natural pacing and clear articulation'
  );
  const [sampleText, setSampleText] = useState(
    'Hello! This is my custom designed AI voice synthesized live in the Cadence studio.'
  );

  const [isTesting, setIsTesting] = useState(false);
  const [isPlayingTest, setIsPlayingTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopTestAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlayingTest(false);
  };

  useEffect(() => {
    if (!open) {
      stopTestAudio();
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleRandomizeIdea = () => {
    const idea =
      VOICE_DESIGN_IDEAS[
        Math.floor(Math.random() * VOICE_DESIGN_IDEAS.length)
      ];
    setName(idea.name);
    setGeminiVoice(idea.geminiVoice);
    setCategory(idea.category);
    setGender(idea.gender);
    setAccent(idea.accent);
    setStylePrompt(idea.style);
    setSampleText(idea.sampleText);
    setError(null);
  };

  const handleTestLive = async () => {
    if (isPlayingTest) {
      stopTestAudio();
      return;
    }
    const textToSpeak = sampleText.trim();
    if (!textToSpeak || isTesting) return;

    setIsTesting(true);
    setError(null);
    try {
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToSpeak,
          voiceId: `preview-${Date.now()}`,
          geminiVoice,
          model: 'gemini-3.8-flash-tts',
          accent,
          style: stylePrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Voice test failed.');
      }
      if (data.audioBase64) {
        const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
        audioRef.current = audio;
        setIsPlayingTest(true);
        audio.onended = () => setIsPlayingTest(false);
        audio.onerror = () => setIsPlayingTest(false);
        audio.play().catch(() => setIsPlayingTest(false));
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to test custom voice.'
      );
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter a name for your custom voice.');
      return;
    }
    const cleanStyle =
      stylePrompt.trim() || 'Natural, articulate custom studio voice';
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const id = `custom-${slug || 'voice'}-${Date.now().toString(36)}`;

    const shortSummary =
      cleanStyle.length > 44
        ? `${cleanStyle.slice(0, 42).trimEnd()}...`
        : cleanStyle;

    const newVoice: StudioVoice = {
      id,
      name: cleanName,
      geminiVoice,
      category,
      accent,
      gender,
      ageRange: 'Custom',
      toneSummary: shortSummary,
      defaultStyle: cleanStyle,
      description: cleanStyle,
      sampleText:
        sampleText.trim() ||
        `Hello, I am ${cleanName}, ready to narrate your next script.`,
      monogramBg:
        MONOGRAM_SWATCHES[
          Math.floor(Math.random() * MONOGRAM_SWATCHES.length)
        ],
      isCustom: true,
    };

    stopTestAudio();
    onCreateVoice(newVoice);
    setName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Create Custom Voice"
    >
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-zinc-50 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Voice Designer · Unlimited Custom Voices</span>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Design any persona, accent, or Hindi/English timbre and use it across Studio, Dialogue, Agents & API.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice designer"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Identity & Base Timbre
            </span>
            <button
              type="button"
              onClick={handleRandomizeIdea}
              className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Wand2 className="w-3 h-3" />
              <span>Randomize Idea</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="custom-voice-name"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Voice Name
              </label>
              <input
                id="custom-voice-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rohan — Late Night Radio"
                className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="custom-voice-timbre"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Acoustic Base Timbre
              </label>
              <select
                id="custom-voice-timbre"
                value={geminiVoice}
                onChange={(e) =>
                  setGeminiVoice(e.target.value as GeminiVoiceName)
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              >
                {BASE_TIMBRES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} — {t.traits}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="custom-voice-category"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Category
              </label>
              <select
                id="custom-voice-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as VoiceCategory)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="custom-voice-gender"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Gender
              </label>
              <select
                id="custom-voice-gender"
                value={gender}
                onChange={(e) =>
                  setGender(e.target.value as 'Male' | 'Female' | 'Neutral')
                }
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Neutral">Neutral</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="custom-voice-accent"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Accent
              </label>
              <select
                id="custom-voice-accent"
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
              >
                {ACCENT_OPTIONS.filter((a) => a !== 'Voice Default').map(
                  (opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="custom-voice-style"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              Voice Persona & Style Direction
            </label>
            <textarea
              id="custom-voice-style"
              rows={2}
              value={stylePrompt}
              onChange={(e) => setStylePrompt(e.target.value)}
              placeholder="Describe age, texture, pacing, emotion, and acoustic feel..."
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="custom-voice-sample"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              Audition Line (English, Hindi, or any language)
            </label>
            <textarea
              id="custom-voice-sample"
              rows={2}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 resize-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestLive}
            disabled={isTesting || !sampleText.trim()}
            className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {isTesting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPlayingTest ? (
              <Square className="w-3 h-3 fill-current" />
            ) : (
              <Play className="w-3 h-3 fill-current" />
            )}
            <span>{isPlayingTest ? 'Stop Test' : 'Test Voice Live'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors font-display text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Save & Use Voice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
