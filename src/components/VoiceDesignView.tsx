import { useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/voices';
import type { VoiceProfile } from '../types/studio';
import { downloadConvertedAudio } from '../utils/audio';

interface DesignedSpec {
  name: string;
  gender: 'Female' | 'Male' | 'Neutral';
  ageRange: string;
  accent: string;
  category: string;
  toneSummary: string;
  defaultStyle: string;
  geminiVoice: string;
  language: string;
  sampleText: string;
}

interface VoiceDesignViewProps {
  profiles: VoiceProfile[];
  isSignedIn: boolean;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onProfileSaved: (profile: VoiceProfile) => void;
  onDeleteProfile: (id: string) => Promise<void>;
  onUseProfileInTts: (profileId: string) => void;
  onPromptSignIn: () => void;
}

const EXAMPLE_PROMPTS = [
  'A young female narrator with a warm, soft, emotional Indian English accent.',
  'A deep, calm late-night male podcast host with subtle studio warmth and steady rhythm.',
  'An energetic, heroic young anime protagonist with bright expressive inflection.',
  'A poised, comforting Hindi storyteller suitable for classic literature and poetry.',
  'A crisp British documentary narrator with rich baritone clarity and measured pauses.',
];

export function VoiceDesignView({
  profiles,
  isSignedIn,
  getAuthHeaders,
  onProfileSaved,
  onDeleteProfile,
  onUseProfileInTts,
  onPromptSignIn,
}: VoiceDesignViewProps) {
  const [prompt, setPrompt] = useState(EXAMPLE_PROMPTS[0]);
  const [customName, setCustomName] = useState('');
  const [language, setLanguage] = useState('Auto-detect');
  const [sampleText, setSampleText] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [resultSpec, setResultSpec] = useState<DesignedSpec | null>(null);
  const [resultAudio, setResultAudio] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const designedProfiles = profiles.filter((p) => p.kind === 'design');

  const handleGenerate = async () => {
    setError(null);
    setStatusMsg(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (prompt.trim().length < 8) {
      setError('Enter a descriptive voice prompt first.');
      return;
    }

    setIsGenerating(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/voice-design/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          name: customName.trim() || undefined,
          language,
          sampleText: sampleText.trim() || undefined,
          saveProfile: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice design generation failed.');
      setResultSpec(data.spec as DesignedSpec);
      setResultAudio(data.audioBase64 || null);
      if (!customName.trim() && data.spec?.name) {
        setCustomName(String(data.spec.name));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to design voice.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!resultSpec || !isSignedIn) return;
    setIsSaving(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/voice-profiles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          kind: 'design',
          name: customName.trim() || resultSpec.name,
          description: prompt.trim(),
          geminiVoice: resultSpec.geminiVoice,
          category: resultSpec.category,
          gender: resultSpec.gender,
          accent: resultSpec.accent,
          ageRange: resultSpec.ageRange,
          toneSummary: resultSpec.toneSummary,
          defaultStyle: resultSpec.defaultStyle,
          sampleText: resultSpec.sampleText,
          language: resultSpec.language,
          designPrompt: prompt.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save designed voice.');
      if (data.profile) {
        onProfileSaved(data.profile as VoiceProfile);
        setStatusMsg(`Saved "${data.profile.name}" to your Voice Library.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save voice profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadSample = async (format: 'wav' | 'mp3') => {
    if (!resultAudio || !resultSpec) return;
    try {
      await downloadConvertedAudio({
        audioBase64: resultAudio,
        mimeType: 'audio/wav',
        outputFormat: format,
        filenameBase: `cadence-design-${resultSpec.name}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-blue-500" />
            <span>AI Voice Design</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Describe the exact age, gender, accent, pacing, and emotion you imagine. Cadence builds the voice specification and generates a live audition clip.
          </p>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMsg && (
          <div className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMsg}</span>
          </div>
        )}

        <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-2">
              Describe your voice
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='e.g. "A young female narrator with a warm, soft, emotional Indian English accent."'
              className="w-full px-3.5 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500 resize-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {EXAMPLE_PROMPTS.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setPrompt(ex)}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-violet-400 text-[11px] text-zinc-700 dark:text-zinc-300 transition-colors text-left"
              >
                {ex.slice(0, 56)}{ex.length > 56 ? '…' : ''}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Voice Name (optional)
              </label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Auto-named if empty"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Language Preference
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                Audition Line (optional)
              </label>
              <input
                type="text"
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
                placeholder="Auto-generated if empty"
                className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || prompt.trim().length < 8}
            className="h-11 px-6 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center gap-2 transition-all"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Designing & Synthesizing Preview...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{isSignedIn ? 'Design Voice & Audition' : 'Sign In & Design Voice'}</span>
              </>
            )}
          </button>
        </section>

        {/* Audition Result */}
        {resultSpec && resultAudio && (
          <section className="p-6 rounded-2xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
                  {customName.trim() || resultSpec.name}
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-0.5">
                  {resultSpec.gender} · {resultSpec.ageRange} · {resultSpec.accent} · {resultSpec.category} · {resultSpec.language}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={isSaving}
                className="h-9 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5" />
                )}
                <span>Save to Voice Library</span>
              </button>
            </div>

            <p className="text-xs text-zinc-700 dark:text-zinc-300 italic">
              “{resultSpec.sampleText}”
            </p>

            <audio
              controls
              src={`data:audio/wav;base64,${resultAudio}`}
              className="w-full h-10"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Style prompt: {resultSpec.defaultStyle}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadSample('wav')}
                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                >
                  Download WAV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSample('mp3')}
                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                >
                  Download MP3
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResultSpec(null);
                    setResultAudio(null);
                  }}
                  aria-label="Delete audition output"
                  title="Delete output"
                  className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Saved Designed Voices */}
        <section className="space-y-3 pb-6">
          <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
            Saved Designed Voices ({designedProfiles.length})
          </h2>
          {designedProfiles.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Your saved designed voices will appear here and across Text to Speech, Dialogue, and Audiobooks.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {designedProfiles.map((p) => (
                <article
                  key={p.id}
                  className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                        {p.name}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {p.gender} · {p.accent} · {p.category}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(p.id)}
                      className="p-1.5 rounded-md text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {p.description}
                  </p>
                  <button
                    type="button"
                    onClick={() => onUseProfileInTts(p.id)}
                    className="h-8 px-3.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                  >
                    Use in TTS
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
