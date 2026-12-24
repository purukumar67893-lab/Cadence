import { useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  ACCENT_OPTIONS,
  EMOTION_OPTIONS,
  LANGUAGE_OPTIONS,
} from '../data/voices';
import type {
  DialogueLine,
  DialogueSpeakerConfig,
  StudioVoice,
} from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface DialogueStudioViewProps {
  voices: StudioVoice[];
  speakerA: DialogueSpeakerConfig;
  speakerB: DialogueSpeakerConfig;
  lines: DialogueLine[];
  onChangeSpeakerA: (next: DialogueSpeakerConfig) => void;
  onChangeSpeakerB: (next: DialogueSpeakerConfig) => void;
  onChangeLines: (next: DialogueLine[]) => void;
  onGenerateDialogue: () => Promise<void>;
  isGenerating: boolean;
  error: string | null;
  onClearError: () => void;
  isSignedIn: boolean;
  onPromptSignIn: () => void;
}

const SAMPLE_DIALOGUES: Array<{
  title: string;
  speakerA: DialogueSpeakerConfig;
  speakerB: DialogueSpeakerConfig;
  lines: Array<{ speaker: 'A' | 'B'; text: string }>;
}> = [
  {
    title: 'Roger & Aria Podcast',
    speakerA: {
      label: 'Roger',
      voiceId: 'roger',
      language: 'English',
      accent: 'American',
      emotion: 'Laid-Back & Casual',
      style: 'Laid-back, casual, resonant podcast host',
    },
    speakerB: {
      label: 'Aria',
      voiceId: 'aria',
      language: 'English',
      accent: 'American',
      emotion: 'Warm & Friendly',
      style: 'Curious, articulate co-host',
    },
    lines: [
      {
        speaker: 'A',
        text: 'Welcome back to Soundstage! <breath> Today we are testing real-time dual-speaker synthesis right inside the studio.',
      },
      {
        speaker: 'B',
        text: '|Yeah|, and what really stands out is how relaxed and natural the pacing feels between turns <laugh>.',
      },
      {
        speaker: 'A',
        text: 'Right? No robotic stiffness—just two voices having an easy conversation.',
      },
    ],
  },
  {
    title: 'Hindi Podcast (हिन्दी)',
    speakerA: {
      label: 'Aarav',
      voiceId: 'aarav',
      language: 'Hindi (हिन्दी)',
      accent: 'Indian / Hindi',
      emotion: 'Warm & Friendly',
      style: 'Natural, conversational Hindi podcast host',
    },
    speakerB: {
      label: 'Ananya',
      voiceId: 'ananya',
      language: 'Hindi (हिन्दी)',
      accent: 'Indian / Hindi',
      emotion: 'Balanced',
      style: 'Warm, articulate Hindi co-host',
    },
    lines: [
      {
        speaker: 'A',
        text: 'नमस्ते दोस्तों! <breath> आज हम बात करेंगे कि एआई वॉइस स्टूडियो हिंदी में कितनी स्वाभाविक आवाज़ बना सकता है।',
      },
      {
        speaker: 'B',
        text: '|हाँ|, बिल्कुल! अब आप सीधे ब्राउज़र से हिंदी और हिंग्लिश पॉडकास्ट तैयार कर सकते हैं।',
      },
    ],
  },
  {
    title: 'Product Support Call',
    speakerA: {
      label: 'Claire',
      voiceId: 'claire',
      language: 'English',
      accent: 'Canadian',
      emotion: 'Empathetic',
      style: 'Warm, empathetic customer specialist',
    },
    speakerB: {
      label: 'Marcus',
      voiceId: 'marcus',
      language: 'English',
      accent: 'American',
      emotion: 'Balanced',
      style: 'Polite, slightly hurried customer calling from airport',
    },
    lines: [
      {
        speaker: 'A',
        text: 'Thank you for calling Horizon Air, this is Claire. How can I help with your itinerary today?',
      },
      {
        speaker: 'B',
        text: 'Hi Claire, <breath> my connecting flight in Chicago just moved up by forty minutes. Am I still going to make the transfer?',
      },
      {
        speaker: 'A',
        text: '|Mhm|, let me check that gate assignment right now—good news, your next flight departs directly across the concourse.',
      },
    ],
  },
];

export function DialogueStudioView({
  voices,
  speakerA,
  speakerB,
  lines,
  onChangeSpeakerA,
  onChangeSpeakerB,
  onChangeLines,
  onGenerateDialogue,
  isGenerating,
  error,
  onClearError,
  isSignedIn,
  onPromptSignIn,
}: DialogueStudioViewProps) {
  const [focusedLineId, setFocusedLineId] = useState<string | null>(
    lines[0]?.id ?? null
  );

  const voiceA: StudioVoice =
    voices.find((v) => v.id === speakerA.voiceId) || voices[0];
  const voiceB: StudioVoice =
    voices.find((v) => v.id === speakerB.voiceId) || voices[1] || voices[0];

  const totalChars = lines.reduce((sum, l) => sum + l.text.length, 0);

  const addLine = (speaker: 'A' | 'B') => {
    const newId = `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    onChangeLines([...lines, { id: newId, speaker, text: '' }]);
    setFocusedLineId(newId);
  };

  const updateLine = (id: string, patch: Partial<DialogueLine>) => {
    onChangeLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    onChangeLines(lines.filter((l) => l.id !== id));
  };

  const insertCueIntoFocused = (cue: string) => {
    const targetId = focusedLineId || lines[lines.length - 1]?.id;
    if (!targetId) return;
    onChangeLines(
      lines.map((l) =>
        l.id === targetId
          ? { ...l, text: l.text ? `${l.text.trimEnd()} ${cue}` : cue }
          : l
      )
    );
  };

  const loadPreset = (preset: (typeof SAMPLE_DIALOGUES)[number]) => {
    onChangeSpeakerA(preset.speakerA);
    onChangeSpeakerB(preset.speakerB);
    const nextLines = preset.lines.map((l, i) => ({
      id: `preset-${Date.now()}-${i}`,
      speaker: l.speaker,
      text: l.text,
    }));
    onChangeLines(nextLines);
    setFocusedLineId(nextLines[0]?.id ?? null);
  };

  const renderSpeakerPanel = (
    title: string,
    cfg: DialogueSpeakerConfig,
    voice: StudioVoice,
    onChange: (next: DialogueSpeakerConfig) => void
  ) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          {title}
        </span>
        <span className="text-xs font-mono text-zinc-400">
          {cfg.language}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
            Name
          </label>
          <input
            type="text"
            value={cfg.label}
            onChange={(e) => onChange({ ...cfg, label: e.target.value })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          />
        </div>

        <div>
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
            Voice
          </label>
          <select
            value={cfg.voiceId}
            onChange={(e) => {
              const v = voices.find((item) => item.id === e.target.value);
              onChange({
                ...cfg,
                voiceId: e.target.value,
                style: v ? v.defaultStyle : cfg.style,
              });
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.accent}){v.isCustom ? ' · Custom' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
          Language
        </label>
        <select
          value={cfg.language}
          onChange={(e) => onChange({ ...cfg, language: e.target.value })}
          className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
            Accent
          </label>
          <select
            value={cfg.accent}
            onChange={(e) => onChange({ ...cfg, accent: e.target.value })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            {ACCENT_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
            Emotion
          </label>
          <select
            value={cfg.emotion}
            onChange={(e) => onChange({ ...cfg, emotion: e.target.value })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
          >
            {EMOTION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
          Persona & Style
        </label>
        <input
          type="text"
          value={cfg.style}
          onChange={(e) => onChange({ ...cfg, style: e.target.value })}
          className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
        />
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden bg-white dark:bg-zinc-950">
      {/* Main Screenplay Script Editor */}
      <section className="flex-1 flex flex-col min-w-0 min-h-[380px] lg:min-h-0">
        <div className="px-4 sm:px-8 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto">
            {SAMPLE_DIALOGUES.map((preset) => (
              <button
                key={preset.title}
                type="button"
                onClick={() => loadPreset(preset)}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0"
              >
                {preset.title}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 text-xs overflow-x-auto">
            <span className="text-zinc-500 dark:text-zinc-400 mr-1 hidden sm:inline">
              Insert cue:
            </span>
            {['|yeah|', '|mhm|', '<breath>', '<laugh>', '<gasp>'].map((cue) => (
              <button
                key={cue}
                type="button"
                onClick={() => insertCueIntoFocused(cue)}
                className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 font-mono text-[11px] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0"
              >
                {cue}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mx-4 sm:mx-8 mt-4 px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={onClearError}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 min-h-0">
          <div className="max-w-3xl mx-auto space-y-3">
            {lines.map((line, index) => {
              const isA = line.speaker === 'A';
              const activeVoice = isA ? voiceA : voiceB;
              const speakerLabel = isA ? speakerA.label : speakerB.label;

              return (
                <div
                  key={line.id}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 focus-within:border-zinc-400 dark:focus-within:border-zinc-600 transition-colors"
                >
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <VoiceAvatar voice={activeVoice} size="sm" />
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(line.id, { speaker: isA ? 'B' : 'A' })
                        }
                        title="Click to switch speaker"
                        className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-zinc-950 dark:text-zinc-50 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
                      >
                        <span>{speakerLabel}</span>
                        <ArrowUpDown className="w-3 h-3 text-zinc-400" />
                      </button>
                      <span className="text-xs text-zinc-400 font-mono tabular-nums">
                        Turn {index + 1}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeLine(line.id)}
                      disabled={lines.length <= 1}
                      aria-label={`Remove turn ${index + 1}`}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 disabled:opacity-30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={line.text}
                    onFocus={() => setFocusedLineId(line.id)}
                    onChange={(e) => updateLine(line.id, { text: e.target.value })}
                    placeholder={`Write ${speakerLabel}'s line...`}
                    className="w-full bg-transparent text-sm sm:text-[15px] leading-relaxed text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none resize-y"
                  />
                </div>
              );
            })}

            <div className="pt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => addLine('A')}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add {speakerA.label} turn</span>
              </button>
              <button
                type="button"
                onClick={() => addLine('B')}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add {speakerB.label} turn</span>
              </button>
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-8 py-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
          <span>Model: Flash Expressive TTS</span>
          <span className="font-mono tabular-nums">
            {totalChars.toLocaleString()} / 6,000 chars
          </span>
        </div>
      </section>

      {/* Right Dual-Speaker Cast Inspector */}
      <aside className="w-full lg:w-[348px] xl:w-[368px] shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-200 dark:border-zinc-800 flex flex-col min-h-0">
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {renderSpeakerPanel('Speaker 1', speakerA, voiceA, onChangeSpeakerA)}
          <hr className="border-zinc-200 dark:border-zinc-800" />
          {renderSpeakerPanel('Speaker 2', speakerB, voiceB, onChangeSpeakerB)}
        </div>

        <div className="p-5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 shrink-0 space-y-2.5">
          {!isSignedIn ? (
            <button
              type="button"
              onClick={onPromptSignIn}
              className="w-full h-11 px-4 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors font-display text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <span>Sign In to Generate Dialogue</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onGenerateDialogue}
              disabled={isGenerating || totalChars === 0}
              className="w-full h-11 px-4 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-45 transition-colors font-display text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Dialogue...</span>
                </>
              ) : (
                <span>Generate Dialogue</span>
              )}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
