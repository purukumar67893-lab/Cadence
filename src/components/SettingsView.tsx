import { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HelpCircle,
  Moon,
  Settings,
  Sliders,
  Sun,
  Volume2,
} from 'lucide-react';
import { LANGUAGE_OPTIONS } from '../data/voices';
import type {
  StudioVoice,
  UserStudioSettings,
} from '../types/studio';

type SettingsTab = 'models' | 'audio' | 'preferences' | 'help';

interface SettingsViewProps {
  isDark: boolean;
  onToggleTheme: (nextDark: boolean) => void;
  settings: UserStudioSettings;
  onSaveSettings: (next: UserStudioSettings) => Promise<void>;
  voices: StudioVoice[];
}

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
  { id: 'models', label: 'Model Settings', icon: Cpu },
  { id: 'audio', label: 'Audio Settings', icon: Volume2 },
  { id: 'preferences', label: 'Preferences', icon: Sliders },
  { id: 'help', label: 'Help & Support', icon: HelpCircle },
];

const SHORTCUTS = [
  { keys: '⌘ / Ctrl + Enter', action: 'Generate speech in Text to Speech' },
  { keys: 'Click waveform', action: 'Seek directly inside the active audio track' },
  { keys: '1x / 1.25x / 1.5x', action: 'Cycle playback speed on the bottom player bar' },
];

const HELP_ITEMS = [
  {
    q: 'Recording with your microphone',
    a: 'Click Record Mic inside Voice Cloning, Speech to Text, Voice Changer, or Dubbing Studio. Grant browser microphone permission and speak clearly for 5–15 seconds before pressing Stop.',
  },
  {
    q: 'Supported audio upload formats',
    a: 'You can drag and drop or browse WAV, MP3, M4A, WebM, OGG, and FLAC files. Longer recordings are automatically prepared for transcription, dubbing, voice conversion, or audio effects processing.',
  },
  {
    q: 'Exporting audio files',
    a: 'Every generated take in the bottom player bar and History can be downloaded as lossless WAV or 192 kbps MP3. Audiobooks also export chapterized M4B containers.',
  },
  {
    q: 'Voice cloning consent',
    a: 'Only upload or record voices that belong to you or for which you have explicit permission from the speaker.',
  },
];

export function SettingsView({
  isDark,
  onToggleTheme,
  settings,
  onSaveSettings,
  voices,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('models');
  const [savedNotice, setSavedNotice] = useState(false);

  const updateField = async <K extends keyof UserStudioSettings>(
    key: K,
    value: UserStudioSettings[K]
  ) => {
    const next = { ...settings, [key]: value };
    await onSaveSettings(next);
    if (key === 'defaultTheme') {
      onToggleTheme(value === 'dark');
    }
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white flex items-center gap-2.5">
              <Settings className="w-6 h-6 text-violet-500" />
              <span>Settings</span>
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Manage default voice behavior, audio output quality, theme preferences, and studio help.
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Saved</span>
            </span>
          )}
        </div>

        {/* Tab Strip */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 overflow-x-auto"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Model Settings */}
        {activeTab === 'models' && (
          <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Default Voice & Language
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Pre-select the default voice profile and spoken language when opening studios.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  Default Voice
                </label>
                <select
                  value={settings.defaultVoiceId}
                  onChange={(e) => updateField('defaultVoiceId', e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.accent})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  Default Language
                </label>
                <select
                  value={settings.defaultLanguage}
                  onChange={(e) => updateField('defaultLanguage', e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-start gap-2.5 pt-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.showAiDisclosure}
                onChange={(e) => updateField('showAiDisclosure', e.target.checked)}
                className="mt-0.5 accent-violet-600"
              />
              <span className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Show AI-generated speech disclosure reminders in Text to Speech and Voice Cloning views.
              </span>
            </label>
          </section>
        )}

        {/* Audio Settings */}
        {activeTab === 'audio' && (
          <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Export Format & Quality
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Choose the default file format and mastering preset used across studio downloads.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  Default Export Format
                </label>
                <select
                  value={settings.defaultExportFormat}
                  onChange={(e) =>
                    updateField('defaultExportFormat', e.target.value as 'wav' | 'mp3' | 'm4b')
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                >
                  <option value="mp3">MP3 (192 kbps)</option>
                  <option value="wav">WAV (24 kHz PCM)</option>
                  <option value="m4b">M4B (Audiobook Chapter Container)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                  Audio Quality Preset
                </label>
                <select
                  value={settings.audioQuality}
                  onChange={(e) =>
                    updateField(
                      'audioQuality',
                      e.target.value as UserStudioSettings['audioQuality']
                    )
                  }
                  className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs text-zinc-950 dark:text-zinc-100"
                >
                  <option value="standard">Standard (Fast previews)</option>
                  <option value="high">High (Balanced studio clarity)</option>
                  <option value="master">Master (Maximum fidelity)</option>
                </select>
              </div>
            </div>
          </section>
        )}

        {/* Preferences */}
        {activeTab === 'preferences' && (
          <div className="space-y-5">
            <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                  Appearance Theme
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Switch between the dark charcoal studio theme and light mode.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 max-w-sm">
                <button
                  type="button"
                  onClick={() => updateField('defaultTheme', 'dark')}
                  className={`h-11 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                    isDark
                      ? 'border-violet-500 bg-violet-600/15 text-violet-400'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  <span>Dark Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateField('defaultTheme', 'light')}
                  className={`h-11 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                    !isDark
                      ? 'border-violet-500 bg-violet-500/10 text-violet-700'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  <span>Light</span>
                </button>
              </div>
            </section>

            <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-3">
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Studio Shortcuts
              </h2>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {SHORTCUTS.map((s) => (
                  <div
                    key={s.keys}
                    className="py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-zinc-600 dark:text-zinc-300">{s.action}</span>
                    <kbd className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono text-[11px] text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* Help & Support */}
        {activeTab === 'help' && (
          <section className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-950 dark:text-white">
                Getting Started with Cadence
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Quick reference for recording, uploading, dubbing, sound effects, and exporting audio.
              </p>
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {HELP_ITEMS.map((item) => (
                <div key={item.q} className="py-4 first:pt-1 last:pb-1 space-y-1">
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                    {item.q}
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {item.a}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
