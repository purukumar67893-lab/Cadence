import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Bot,
  Captions,
  Fingerprint,
  FolderKanban,
  Globe,
  History,
  Layers,
  Library,
  MessageSquareText,
  Mic2,
  Play,
  RefreshCw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  Waves,
} from 'lucide-react';
import type {
  GeneratedAudioItem,
  StudioView,
  StudioVoice,
} from '../types/studio';
import { VoiceAvatar } from './VoiceAvatar';

interface DashboardViewProps {
  totalVoicesCount: number;
  customProfilesCount: number;
  historyCount: number;
  recentItems: GeneratedAudioItem[];
  savedVoices?: StudioVoice[];
  onUseVoice?: (voice: StudioVoice) => void;
  onNavigate: (view: StudioView) => void;
  onPlayItem: (item: GeneratedAudioItem) => void;
  onDeleteItem?: (id: string) => void;
}

const QUICK_ACTIONS: Array<{
  id: StudioView;
  title: string;
  description: string;
  icon: typeof AudioLines;
  accent: string;
}> = [
  {
    id: 'tts',
    title: 'Generate Speech',
    description: 'Turn scripts into lifelike multilingual speech with fine voice controls.',
    icon: AudioLines,
    accent: 'from-violet-600/20 to-indigo-600/10 text-violet-600 dark:text-violet-400',
  },
  {
    id: 'cloning',
    title: 'Clone a Voice',
    description: 'Upload or record a reference sample to create a reusable voice profile.',
    icon: Fingerprint,
    accent: 'from-purple-600/20 to-violet-600/10 text-purple-600 dark:text-purple-400',
  },
  {
    id: 'design',
    title: 'Design a Voice',
    description: 'Describe age, tone, accent, and pacing to generate a brand-new voice.',
    icon: Sparkles,
    accent: 'from-indigo-600/20 to-blue-600/10 text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'audiobook',
    title: 'Create an Audiobook',
    description: 'Organize chapters, cast character voices, and export MP3 or M4B.',
    icon: BookOpen,
    accent: 'from-blue-600/20 to-cyan-600/10 text-blue-600 dark:text-blue-400',
  },
  {
    id: 'dubbing',
    title: 'Start Dubbing',
    description: 'Transcribe, translate, and re-voice audio clips in another language.',
    icon: Globe,
    accent: 'from-violet-600/20 to-purple-600/10 text-violet-600 dark:text-violet-400',
  },
  {
    id: 'changer',
    title: 'Voice Changer',
    description: 'Transform recorded or uploaded speech into any voice in your library.',
    icon: RefreshCw,
    accent: 'from-purple-600/20 to-fuchsia-600/10 text-purple-600 dark:text-purple-400',
  },
  {
    id: 'sfx',
    title: 'Sound Effects',
    description: 'Synthesize ambient textures, impacts, whooshes, chimes, and foley.',
    icon: Waves,
    accent: 'from-blue-600/20 to-indigo-600/10 text-blue-600 dark:text-blue-400',
  },
  {
    id: 'stt',
    title: 'Speech to Text',
    description: 'Transcribe recordings into editable text with timestamps and SRT export.',
    icon: Captions,
    accent: 'from-indigo-600/20 to-violet-600/10 text-indigo-600 dark:text-indigo-400',
  },
];

const CREATIVE_WORKSPACES: Array<{
  id: StudioView;
  title: string;
  description: string;
  icon: typeof AudioLines;
}> = [
  {
    id: 'podcast-studio',
    title: 'Podcast Studio',
    description: 'CapCut-style voice enhancement, 10-band EQ, A/B compare & 24-bit export.',
    icon: Mic2,
  },
  {
    id: 'effects',
    title: 'Audio Studio',
    description: 'Reverb, echo, pitch shift, EQ, compressor, and mastering presets.',
    icon: Sliders,
  },
  {
    id: 'stories',
    title: 'Stories Editor',
    description: 'Multitrack timeline with trim, split, gain, mute, and mixed export.',
    icon: Layers,
  },
  {
    id: 'dialogue',
    title: 'Dialogue Studio',
    description: 'Script natural dual-speaker podcasts and interviews with vocal cues.',
    icon: MessageSquareText,
  },
  {
    id: 'agents',
    title: 'Voice Agents',
    description: 'Interactive spoken assistants in English, Hindi, and Hinglish.',
    icon: Bot,
  },
  {
    id: 'projects',
    title: 'Projects',
    description: 'Browse saved audiobooks, story mixes, and multi-speaker sessions.',
    icon: FolderKanban,
  },
  {
    id: 'voices',
    title: 'Voice Library',
    description: 'Explore and favorite studio voices across accents and genres.',
    icon: Library,
  },
  {
    id: 'my-voices',
    title: 'My Voices',
    description: 'Quick access to your cloned, designed, and starred library voices.',
    icon: UserCheck,
  },
  {
    id: 'history',
    title: 'History',
    description: 'Replay takes, favorite renders, regenerate scripts, and export audio.',
    icon: History,
  },
  {
    id: 'settings',
    title: 'Settings',
    description: 'Appearance theme, default voice, language, and audio export settings.',
    icon: Settings,
  },
];

export function DashboardView({
  totalVoicesCount,
  customProfilesCount,
  historyCount,
  recentItems,
  savedVoices = [],
  onUseVoice,
  onNavigate,
  onPlayItem,
  onDeleteItem,
}: DashboardViewProps) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#09090d]">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        {/* Welcome Header */}
        <section className="relative overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800/90 bg-gradient-to-br from-violet-50 via-white to-blue-50 dark:from-[#141024] dark:via-[#0d0d14] dark:to-[#0c1122] p-6 sm:p-8">
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-medium tracking-wide uppercase text-violet-600 dark:text-violet-400">
                Cadence AI Voice Studio
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
                Create lifelike voices, dubs, and soundscapes
              </h1>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Generate speech, transform voice recordings, dub across languages, synthesize sound effects, and assemble audiobooks or stories from one dark-studio workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('tts')}
                className="h-10 px-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-sm font-display font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0"
              >
                <AudioLines className="w-4 h-4" />
                <span>Generate Speech</span>
              </button>
            </div>
          </div>
        </section>

        {/* Key Stats */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div className="p-4 sm:p-5 rounded-xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Studio Voices
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">
                {totalVoicesCount}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                {customProfilesCount} custom saved
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('my-voices')}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              My Voices
            </button>
          </div>

          <div className="p-4 sm:p-5 rounded-xl border border-zinc-200 dark:border-zinc-800/90 bg-zinc-50/70 dark:bg-zinc-900/40 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Saved Clips
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">
                {historyCount}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                WAV & MP3 ready
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              View Projects
            </button>
          </div>
        </section>

        {/* Quick Actions */}
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-white">
                Quick Actions
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Start creating right away with any core AI audio workflow.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => onNavigate(action.id)}
                  className="group p-4 rounded-xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/45 hover:border-violet-400/70 dark:hover:border-violet-500/60 hover:bg-violet-50/30 dark:hover:bg-zinc-900 text-left transition-all flex flex-col gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <div
                    className={`w-9 h-9 rounded-lg bg-gradient-to-br ${action.accent} flex items-center justify-center shrink-0`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white flex items-center justify-between gap-2">
                      <span className="truncate">{action.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-violet-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </h3>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed line-clamp-2">
                      {action.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* My Saved Voices Preview */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-white">
              My Saved Voices
            </h2>
            <div className="flex items-center gap-4 text-xs font-medium">
              <button
                type="button"
                onClick={() => onNavigate('voices')}
                className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
              >
                Browse Library
              </button>
              <button
                type="button"
                onClick={() => onNavigate('my-voices')}
                className="text-violet-600 dark:text-violet-400 hover:underline"
              >
                Manage All
              </button>
            </div>
          </div>

          {savedVoices.length === 0 ? (
            <div className="p-5 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Clone a voice, design a new persona, or star voices in the Voice Library to pin them here.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('cloning')}
                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  Clone Voice
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('voices')}
                  className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-violet-600 text-white text-xs font-medium hover:bg-zinc-700 dark:hover:bg-violet-500 whitespace-nowrap"
                >
                  Explore Library
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {savedVoices.slice(0, 4).map((voice) => (
                <div
                  key={voice.id}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-zinc-900/40 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <VoiceAvatar voice={voice} size="md" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                        {voice.name}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {voice.accent}
                      </div>
                    </div>
                  </div>
                  {onUseVoice && (
                    <button
                      type="button"
                      onClick={() => onUseVoice(voice)}
                      className="h-7 px-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-800 hover:bg-violet-600 dark:hover:bg-violet-600 text-white text-xs font-medium transition-colors shrink-0"
                    >
                      Use
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Generations */}
        {recentItems.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-white">
                Recent Generations
              </h2>
              <div className="flex items-center gap-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white"
                >
                  Projects
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('history')}
                  className="text-violet-600 dark:text-violet-400 hover:underline"
                >
                  View all history
                </button>
              </div>
            </div>
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900/40">
              {recentItems.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-zinc-50 dark:hover:bg-zinc-900/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-950 dark:text-zinc-100 truncate">
                      {item.voiceName}
                      <span className="text-zinc-400 font-normal"> · {item.title}</span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {item.text}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 hidden sm:inline">
                      {item.durationSeconds.toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      onClick={() => onPlayItem(item)}
                      className="h-8 px-3 rounded-lg bg-zinc-900 dark:bg-violet-600 text-white hover:bg-zinc-700 dark:hover:bg-violet-500 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Play</span>
                    </button>
                    {onDeleteItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        aria-label={`Delete ${item.title}`}
                        title="Delete output"
                        className="h-8 w-8 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-500 hover:border-red-300 dark:hover:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Creative Studio Workspaces */}
        <section className="space-y-4 pb-6">
          <div>
            <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-white">
              Creative Studio Tools
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Post-production, multi-speaker editing, voice agents, and workspace preferences.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CREATIVE_WORKSPACES.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onNavigate(tool.id)}
                  className="group p-4 rounded-xl border border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/40 dark:bg-zinc-900/30 hover:border-violet-400/60 dark:hover:border-violet-500/50 hover:bg-white dark:hover:bg-zinc-900/70 text-left transition-colors flex items-start gap-3.5"
                >
                  <span className="w-8 h-8 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 flex items-center justify-center shrink-0 mt-0.5 transition-colors">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                      <span>{tool.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-zinc-400 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                      {tool.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
