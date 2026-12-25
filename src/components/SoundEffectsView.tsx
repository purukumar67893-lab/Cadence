import { useState } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  Trash2,
  Waves,
} from 'lucide-react';
import type { GeneratedAudioItem } from '../types/studio';
import { downloadBase64Direct, downloadConvertedAudio } from '../utils/audio';

interface SoundEffectsViewProps {
  onPlayGeneratedAudio: (item: GeneratedAudioItem) => void;
}

const SFX_CATEGORIES = [
  { id: 'rain', label: 'Rain', sample: 'Steady monsoon rain falling on a rooftop' },
  { id: 'thunder', label: 'Thunder', sample: 'Deep rolling distant thunder rumble' },
  { id: 'ocean', label: 'Ocean Waves', sample: 'Gentle ocean surf crashing on shore' },
  { id: 'wind', label: 'Wind', sample: 'Atmospheric howling wind through trees' },
  { id: 'fire', label: 'Campfire', sample: 'Warm crackling wood campfire at night' },
  { id: 'footsteps', label: 'Footsteps', sample: 'Rhythmic footsteps walking on gravel' },
  { id: 'impact', label: 'Bass Drop', sample: 'Cinematic sub bass drop impact boom' },
  { id: 'whoosh', label: 'Whoosh', sample: 'Fast cinematic transition swoosh sweep' },
  { id: 'laser', label: 'Sci-Fi Zap', sample: 'Retro futuristic laser beam zap' },
  { id: 'chime', label: 'UI Chime', sample: 'Bright harmonic success notification chime' },
  { id: 'click', label: 'UI Click', sample: 'Crisp tactile interface button click' },
  { id: 'heartbeat', label: 'Heartbeat', sample: 'Slow suspenseful human heartbeat pulse' },
  { id: 'applause', label: 'Applause', sample: 'Warm studio audience applause cheer' },
  { id: 'ambient', label: 'Ambient Pad', sample: 'Dreamy soft cinematic synthesizer drone' },
];

export function SoundEffectsView({ onPlayGeneratedAudio }: SoundEffectsViewProps) {
  const [prompt, setPrompt] = useState(SFX_CATEGORIES[0].sample);
  const [category, setCategory] = useState('rain');
  const [durationSec, setDurationSec] = useState(5);
  const [intensity, setIntensity] = useState(75);
  const [reverb, setReverb] = useState(35);

  const [isGenerating, setIsGenerating] = useState(false);
  const [resultBase64, setResultBase64] = useState<string | null>(null);
  const [resultMimeType, setResultMimeType] = useState('audio/wav');
  const [resultDuration, setResultDuration] = useState(0);
  const [resultLabel, setResultLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async () => {
    setError(null);
    if (!prompt.trim() && !category) {
      setError('Describe the sound effect first.');
      return;
    }
    setIsGenerating(true);
    try {
      const res = await fetch('/api/sfx/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          category,
          durationSec,
          intensity,
          reverb,
          outputFormat: 'wav',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sound effect generation failed.');
      const label = prompt.trim() || category;
      setResultBase64(data.audioBase64);
      setResultMimeType(data.mimeType || 'audio/wav');
      setResultDuration(Number(data.durationSeconds) || durationSec);
      setResultLabel(label);

      if (data.audioBase64) {
        onPlayGeneratedAudio({
          id: `sfx-${Date.now()}`,
          mode: 'sfx',
          title: `SFX: ${label.slice(0, 38)}`,
          text: label,
          voiceId: 'sfx-dsp',
          voiceName: 'Sound FX',
          model: 'ffmpeg-dsp',
          style: `${data.preset || category} · ${durationSec}s`,
          characterCount: 0,
          durationSeconds: Number(data.durationSeconds) || durationSec,
          createdAt: new Date().toISOString(),
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to synthesize sound effect.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async (format: 'wav' | 'mp3') => {
    if (!resultBase64) return;
    try {
      if (format === 'wav') {
        downloadBase64Direct(resultBase64, 'audio/wav', `cadence-sfx-${category}.wav`);
      } else {
        await downloadConvertedAudio({
          audioBase64: resultBase64,
          mimeType: resultMimeType,
          outputFormat: 'mp3',
          filenameBase: `cadence-sfx-${category}`,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800 space-y-1.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Waves className="w-6 h-6 text-violet-500" />
            <span>Sound Effects</span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
            Synthesize custom ambient beds, foley textures, cinematic impacts, transitions, and UI sounds instantly using server-side FFmpeg procedural audio DSP.
          </p>
        </div>

        {error && (
          <div role="alert" className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-5">
          <div className="space-y-2">
            <label htmlFor="sfx-prompt" className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">
              Describe your sound effect
            </label>
            <textarea
              id="sfx-prompt"
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Heavy thunder rumble during a monsoon rainstorm..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-sm text-zinc-950 dark:text-zinc-100 resize-none"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Quick Presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SFX_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCategory(cat.id);
                    setPrompt(cat.sample);
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    category === cat.id
                      ? 'border-violet-500 bg-violet-600 text-white'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-violet-400'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-1">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-zinc-700 dark:text-zinc-200">Duration</span>
                <span className="font-mono tabular-nums text-violet-500">{durationSec}s</span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-zinc-700 dark:text-zinc-200">Intensity</span>
                <span className="font-mono tabular-nums text-violet-500">{intensity}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={100}
                step={5}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-zinc-700 dark:text-zinc-200">Space & Reverb</span>
                <span className="font-mono tabular-nums text-violet-500">{reverb}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={reverb}
                onChange={(e) => setReverb(Number(e.target.value))}
                className="w-full studio-slider bg-zinc-200 dark:bg-zinc-800"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating}
            className="h-11 px-6 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-45 text-white font-display text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Synthesizing Sound...</span>
              </>
            ) : (
              <>
                <Waves className="w-4 h-4" />
                <span>Generate Sound Effect</span>
              </>
            )}
          </button>
        </section>

        {resultBase64 && (
          <section className="p-5 rounded-2xl border border-violet-300 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                  {resultLabel}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {resultDuration.toFixed(1)}s · 24 kHz studio render
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownload('wav')}
                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>WAV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload('mp3')}
                  className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>MP3</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResultBase64(null);
                    setResultDuration(0);
                    setResultLabel('');
                  }}
                  aria-label="Delete generated sound effect"
                  className="h-8 px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
            <audio controls src={`data:${resultMimeType};base64,${resultBase64}`} className="w-full h-10" />
          </section>
        )}
      </div>
    </div>
  );
}
