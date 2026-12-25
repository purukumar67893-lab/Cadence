import {
  AudioLines,
  BookOpen,
  Bot,
  Captions,
  Fingerprint,
  FolderKanban,
  Globe,
  History,
  Home,
  Layers,
  Library,
  MessageSquareText,
  Mic2,
  RefreshCw,
  Settings,
  Sliders,
  Sparkles,
  UserCheck,
  Waves,
  X,
} from 'lucide-react';
import type { StudioView } from '../types/studio';

interface SidebarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  sessionCharsUsed: number;
  historyCount: number;
  totalVoicesCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: StudioView; label: string; icon: typeof AudioLines }>;
}> = [
  {
    title: 'Main',
    items: [
      { id: 'dashboard', label: 'Home', icon: Home },
      { id: 'tts', label: 'Text to Speech', icon: AudioLines },
      { id: 'stt', label: 'Speech to Text', icon: Captions },
      { id: 'changer', label: 'Voice Changer', icon: RefreshCw },
      { id: 'cloning', label: 'Voice Cloning', icon: Fingerprint },
      { id: 'design', label: 'Voice Design', icon: Sparkles },
      { id: 'dubbing', label: 'Dubbing Studio', icon: Globe },
      { id: 'sfx', label: 'Sound Effects', icon: Waves },
      { id: 'podcast-studio', label: 'Podcast Studio', icon: Mic2 },
      { id: 'effects', label: 'Audio Studio', icon: Sliders },
    ],
  },
  {
    title: 'Creative Studio',
    items: [
      { id: 'projects', label: 'Projects', icon: FolderKanban },
      { id: 'stories', label: 'Stories', icon: Layers },
      { id: 'audiobook', label: 'Audiobooks', icon: BookOpen },
      { id: 'dialogue', label: 'Dialogue', icon: MessageSquareText },
      { id: 'agents', label: 'Voice Agents', icon: Bot },
      { id: 'voices', label: 'Voice Library', icon: Library },
      { id: 'my-voices', label: 'My Voices', icon: UserCheck },
      { id: 'history', label: 'History', icon: History },
    ],
  },
  {
    title: 'Settings',
    items: [{ id: 'settings', label: 'Settings', icon: Settings }],
  },
];

export function Sidebar({
  activeView,
  onSelectView,
  sessionCharsUsed,
  historyCount,
  totalVoicesCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-[#0c0c12] border-r border-zinc-200 dark:border-zinc-800/90 select-none">
      {/* Brand header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/90 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md"
        >
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center shrink-0">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              className="text-white"
              aria-hidden="true"
            >
              <rect x="3" y="8" width="2.5" height="8" rx="1.25" fill="currentColor" />
              <rect x="8.25" y="4" width="2.5" height="16" rx="1.25" fill="currentColor" />
              <rect x="13.5" y="6" width="2.5" height="12" rx="1.25" fill="currentColor" />
              <rect x="18.75" y="9.5" width="2.5" height="5" rx="1.25" fill="currentColor" />
            </svg>
          </span>
          <span className="font-display text-base font-bold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap shrink-0">
            Cadence
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped Workspace Nav */}
      <div className="px-3 py-3 flex-1 overflow-y-auto space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              {group.title}
            </div>
            <nav className="space-y-0.5" aria-label={group.title}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                      isActive
                        ? 'bg-gradient-to-r from-violet-600/90 to-blue-600/90 text-white shadow-xs'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'history' && historyCount > 0 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          isActive ? 'text-violet-100' : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {historyCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        ))}
      </div>

      {/* Footer summary */}
      <div className="p-4 border-t border-zinc-200 dark:border-zinc-800/90 shrink-0">
        <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
          <span>{totalVoicesCount} voices</span>
          <span>{sessionCharsUsed.toLocaleString()} chars</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 h-full">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-zinc-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-[264px] max-w-[85vw] h-full z-10 shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
