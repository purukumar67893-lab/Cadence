import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Eraser,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Wand2,
} from 'lucide-react';
import {
  ACCENT_OPTIONS,
  EMOTION_OPTIONS,
  LANGUAGE_OPTIONS,
  SCRIPT_STARTERS,
  STUDIO_MODELS,
  STYLE_PRESETS,
} from '../data/voices';
import type {
  StudioVoice,
  TtsGenerationSettings,
  TtsModelId,
} from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface TextToSpeechViewProps {
  voices: StudioVoice[];
  text: string;
  onChangeText: (text: string) => void;
  settings: TtsGenerationSettings;
  onChangeSettings: (next: TtsGenerationSettings) => void;
  onOpenVoicePicker: () => void;
  onSelectVoice: (voice: StudioVoice) => void;
  previewingVoiceId: string | null;
  playingPreviewVoiceId: string | null;
  onPreviewVoice: (voice: StudioVoice) => void;
  onGenerate: () => Promise<void>;
  isGenerating: boolean;
  error: string | null;
  onClearError: () => void;
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onPromptSignIn: () => void;
}

export function TextToSpeechView({
  voices,
  text,
  onChangeText,
  settings,
  onChangeSettings,
  onOpenVoicePicker,
  onSelectVoice,
  previewingVoiceId,
  playingPreviewVoiceId,
  onPreviewVoice,
  onGenerate,
  isGenerating,
  error,
  onClearError,
  isSignedIn,
  getAuthHeaders,
  onPromptSignIn,
}: TextToSpeechViewProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [isPolishing, setIsPolishing] = useState(false);
  const [polishError, setPolishError] = useState<string | null>(null);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);

  const selectedVoice: StudioVoice =
    voices.find((v) => v.id === settings.voiceId) || voices[0];

  const charCount = text.length;
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const estSeconds = Math.max(1, Math.round((wordCount / 2.5) / settings.pace));

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isGenerating && text.trim()) {
        onGenerate();
      }
    }
  };

  const insertCue = (cue: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChangeText(`${text} ${cue}`.trim());
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const prefixSpace = before.length > 0 && !before.endsWith(' ') ? ' ' : '';
    const suffixSpace = after.length > 0 && !after.startsWith(' ') ? ' ' : '';
    const updated = `${before}${prefixSpace}${cue}${suffixSpace}${after}`;
    onChangeText(updated);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + prefixSpace.length + cue.length + suffixSpace.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handlePolish = async () => {
    if (!text.trim() || isPolishing) return;
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    setIsPolishing(true);
    setPolishError(null);
    onClearError();
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/tts/polish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          text,
          goal: settings.style || selectedVoice.defaultStyle,
          language: settings.language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not refine script.');
      }
      if (data.text) {
        onChangeText(data.text);
      }
    } catch (err) {
      setPolishError(err instanceof Error ? err.message : 'Script refinement failed.');
    } finally {
      setIsPolishing(false);
    }
  };

  const handleResetDefaults = () => {
    onChangeSettings({
      voiceId: selectedVoice.id,
      model: 'gemini-3.8-flash-tts',
      language: 'Auto-detect',
      accent: 'Voice Default',
      emotion: 'Balanced',
      style: selectedVoice.defaultStyle,
      pace: 1.0,
      pitch: 0,
      stability: 55,
      similarity: 75,
      expressiveness: 55,
    });
  };

  const inspectorContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* Voice Selector */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Voice
            </label>
            <button
              type="button"
              onClick={onOpenVoicePicker}
              className="text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline-offset-4 hover:underline"
            >
              Browse all {voices.length}
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenVoicePicker}
            className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors flex items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 dark:focus-visible:ring-zinc-100"
          >
            <div className="flex items-center gap-3 min-w-0">
              <VoiceAvatar voice={selectedVoice} size="md" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                  {selectedVoice.name}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {selectedVoice.toneSummary}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          </button>
        </div>

        {/* Language Selector */}
        <div>
          <label
            htmlFor="language-select"
            className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
          >
            Language (English / Hindi / Multilingual)
          </label>
          <select
            id="language-select"
            value={settings.language}
            onChange={(e) =>
              onChangeSettings({ ...settings, language: e.target.value })
            }
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus-visible:ring-zinc-100"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        {/* Model Selector */}
        <div>
          <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
            Model
          </label>
          <div className="grid grid-cols-1 gap-2">
            {STUDIO_MODELS.map((m) => {
              const active = settings.model === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    onChangeSettings({ ...settings, model: m.id as TtsModelId })
                  }
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      {m.name}
                    </span>
                    <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                      {m.latencyLabel}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    {m.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Accent & Emotion Selectors */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label
              htmlFor="accent-select"
              className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
            >
              Accent
            </label>
            <select
              id="accent-select"
              value={settings.accent}
              onChange={(e) =>
                onChangeSettings({ ...settings, accent: e.target.value })
              }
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
            <label
              htmlFor="emotion-select"
              className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
            >
              Emotion
            </label>
            <select
              id="emotion-select"
              value={settings.emotion}
              onChange={(e) =>
                onChangeSettings({ ...settings, emotion: e.target.value })
              }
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

        {/* Delivery Style & Emotion */}
        <div>
          <label
            htmlFor="voice-style-input"
            className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
          >
            Style & Voice Design Prompt
          </label>
          <textarea
            id="voice-style-input"
            rows={2}
            value={settings.style}
            onChange={(e) =>
              onChangeSettings({ ...settings, style: e.target.value })
            }
            placeholder="e.g. Laid-back, casual, resonant voice"
            className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs leading-relaxed text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 resize-none"
          />

          <div className="mt-2 flex flex-wrap gap-1.5">
            {STYLE_PRESETS.slice(0, 6).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeSettings({ ...settings, style: preset })}
                className={`px-2.5 py-1 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 ${
                  settings.style === preset
                    ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Acoustic Sliders */}
        <div className="space-y-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="stability-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Stability
              </label>
              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {settings.stability}%
              </span>
            </div>
            <input
              id="stability-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={settings.stability}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  stability: Number(e.target.value),
                })
              }
              className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
            />
            <div className="flex justify-between text-[11px] text-zinc-400 mt-1">
              <span>More variable</span>
              <span>More stable</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="similarity-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Clarity & Similarity
              </label>
              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {settings.similarity}%
              </span>
            </div>
            <input
              id="similarity-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={settings.similarity}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  similarity: Number(e.target.value),
                })
              }
              className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
            />
            <div className="flex justify-between text-[11px] text-zinc-400 mt-1">
              <span>Natural room</span>
              <span>Studio crisp</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="pace-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Speaking Speed
              </label>
              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {settings.pace.toFixed(2)}x
              </span>
            </div>
            <input
              id="pace-slider"
              type="range"
              min={0.7}
              max={1.4}
              step={0.05}
              value={settings.pace}
              onChange={(e) =>
                onChangeSettings({ ...settings, pace: Number(e.target.value) })
              }
              className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
            />
            <div className="flex justify-between text-[11px] text-zinc-400 mt-1">
              <span>0.70x</span>
              <span>1.00x</span>
              <span>1.40x</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="pitch-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Pitch Control
              </label>
              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {(settings.pitch || 0) > 0 ? `+${settings.pitch}` : settings.pitch || 0} st
              </span>
            </div>
            <input
              id="pitch-slider"
              type="range"
              min={-8}
              max={8}
              step={1}
              value={settings.pitch || 0}
              onChange={(e) =>
                onChangeSettings({ ...settings, pitch: Number(e.target.value) })
              }
              className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
            />
            <div className="flex justify-between text-[11px] text-zinc-400 mt-1">
              <span>Deeper (-8)</span>
              <span>Natural (0)</span>
              <span>Higher (+8)</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="expressiveness-slider"
                className="font-medium text-zinc-700 dark:text-zinc-300"
              >
                Style Exaggeration
              </label>
              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {settings.expressiveness}%
              </span>
            </div>
            <input
              id="expressiveness-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={settings.expressiveness}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  expressiveness: Number(e.target.value),
                })
              }
              className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
            />
            <div className="flex justify-between text-[11px] text-zinc-400 mt-1">
              <span>Restrained</span>
              <span>Balanced</span>
              <span>Vivid</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset values</span>
          </button>
        </div>
      </div>

      {/* Bottom Generate CTA */}
      <div className="p-5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 shrink-0 space-y-2.5">
        {!isSignedIn ? (
          <button
            type="button"
            onClick={onPromptSignIn}
            className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white transition-colors font-display text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <span>Sign In to Generate Speech</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onGenerate}
            disabled={isGenerating || !text.trim()}
            className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 disabled:pointer-events-none text-white transition-colors font-display text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Synthesizing Audio...</span>
              </>
            ) : (
              <>
                <span>Generate Speech</span>
                <span className="text-xs font-mono font-normal opacity-75 hidden sm:inline">
                  ⌘↵
                </span>
              </>
            )}
          </button>
        )}
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center">
          AI-generated speech · Disclose synthetic audio where appropriate
        </p>
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
      {/* Main Script Editor Canvas */}
      <section className="flex-1 flex flex-col min-w-0 min-h-[380px] lg:min-h-0 bg-white dark:bg-zinc-950">
        {/* Starter Templates & Script Toolbar */}
        <div className="px-4 sm:px-8 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {SCRIPT_STARTERS.map((starter) => (
              <button
                key={starter.label}
                type="button"
                onClick={() => {
                  onChangeText(starter.text);
                  onChangeSettings({
                    ...settings,
                    voiceId: starter.voiceId || settings.voiceId,
                    language: starter.language || settings.language,
                    style: starter.style,
                    model:
                      starter.label === 'Expressive Cue Demo'
                        ? 'gemini-3.8-flash-tts'
                        : settings.model,
                  });
                }}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {starter.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePolish}
              disabled={isPolishing || !text.trim()}
              className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-45 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {isPolishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              <span>Polish Script</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeText('')}
              disabled={!text}
              aria-label="Clear script editor"
              className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileSettingsOpen((o) => !o)}
              className="lg:hidden h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* Error notice */}
        {(error || polishError) && (
          <div
            role="alert"
            className="mx-4 sm:mx-8 mt-4 px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error || polishError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClearError();
                setPolishError(null);
              }}
              className="text-xs font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Mobile settings collapsible */}
        {mobileSettingsOpen && (
          <div className="lg:hidden border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
            {inspectorContent}
          </div>
        )}

        {/* Active Voice Bar (Visible on both desktop & mobile) */}
        <div className="px-4 sm:px-8 py-2.5 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/30 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <VoiceAvatar voice={selectedVoice} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-display font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                {selectedVoice.name}
                <span className="font-sans font-normal text-zinc-500 dark:text-zinc-400">
                  {' '}
                  · {selectedVoice.toneSummary}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onPreviewVoice(selectedVoice)}
              disabled={previewingVoiceId === selectedVoice.id}
              className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {previewingVoiceId === selectedVoice.id ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : playingPreviewVoiceId === selectedVoice.id ? (
                <Square className="w-2.5 h-2.5 fill-current" />
              ) : (
                <Play className="w-2.5 h-2.5 fill-current" />
              )}
              <span>
                {playingPreviewVoiceId === selectedVoice.id ? 'Stop' : 'Sample'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeText(selectedVoice.sampleText)}
              className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              Load Sample Line
            </button>

            {selectedVoice.id !== 'roger' && (
              <button
                type="button"
                onClick={() => {
                  const roger = voices.find((v) => v.id === 'roger');
                  if (roger) onSelectVoice(roger);
                }}
                className="h-7 px-2.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                Use Roger
              </button>
            )}

            <button
              type="button"
              onClick={onOpenVoicePicker}
              className="lg:hidden h-7 px-2.5 rounded-md bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium whitespace-nowrap shrink-0"
            >
              Voices
            </button>
          </div>
        </div>

        {/* Textarea Canvas */}
        <div className="flex-1 flex flex-col px-4 sm:px-8 py-6 overflow-y-auto min-h-0">
          <div className="max-w-3xl w-full mx-auto flex-1 flex flex-col">
            <label htmlFor="tts-script-editor" className="sr-only">
              Speech synthesis script
            </label>
            <textarea
              id="tts-script-editor"
              ref={textareaRef}
              value={text}
              onChange={(e) => onChangeText(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={5000}
              placeholder="Start typing in English, Hindi (हिन्दी), or any language..."
              className="w-full flex-1 min-h-[240px] bg-transparent text-base sm:text-[17px] leading-[1.7] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none resize-none"
            />
          </div>
        </div>

        {/* Editor Bottom Telemetry Bar */}
        <div className="px-4 sm:px-8 py-3 border-t border-zinc-100 dark:border-zinc-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {settings.model === 'gemini-3.8-flash-tts' ? (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400 mr-1 hidden sm:inline">
                  Vocal cues:
                </span>
                {['<breath>', '<laugh>', '<gasp>'].map((cue) => (
                  <button
                    key={cue}
                    type="button"
                    onClick={() => insertCue(cue)}
                    className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 font-mono text-[11px] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
                  >
                    + {cue}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Using {selectedVoice.name} · {settings.language}
              </span>
            )}
          </div>

          <div className="flex items-center gap-4 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            <span>{wordCount} words</span>
            <span aria-hidden="true">·</span>
            <span>~{estSeconds}s est.</span>
            <span aria-hidden="true">·</span>
            <span className={charCount > 4500 ? 'text-amber-600 dark:text-amber-400' : ''}>
              {charCount.toLocaleString()} / 5,000 chars
            </span>
          </div>
        </div>

        {/* Mobile Sticky Generate Button */}
        <div className="lg:hidden px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 shrink-0">
          {!isSignedIn ? (
            <button
              type="button"
              onClick={onPromptSignIn}
              className="w-full h-11 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-display text-sm font-semibold flex items-center justify-center gap-2"
            >
              <span>Sign In to Generate Speech</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating || !text.trim()}
              className="w-full h-11 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-display text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing...</span>
                </>
              ) : (
                <span>Generate Speech</span>
              )}
            </button>
          )}
        </div>
      </section>

      {/* Right Settings Inspector (Desktop) */}
      <aside className="hidden lg:flex w-[348px] xl:w-[368px] shrink-0 border-l border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex-col min-h-0">
        {inspectorContent}
      </aside>
    </div>
  );
}
