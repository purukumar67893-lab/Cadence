import { Menu, Moon, Sun } from 'lucide-react';
import type { StudioView } from '../types/studio';

interface TopBarProps {
  activeView: StudioView;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenMobileNav: () => void;
}

const BREADCRUMBS: Record<StudioView, { group: string; page: string }> = {
  dashboard: { group: 'Main', page: 'Home' },
  tts: { group: 'Main', page: 'Text to Speech' },
  stt: { group: 'Main', page: 'Speech to Text' },
  changer: { group: 'Main', page: 'Voice Changer' },
  cloning: { group: 'Main', page: 'Voice Cloning' },
  design: { group: 'Main', page: 'Voice Design' },
  dubbing: { group: 'Main', page: 'Dubbing Studio' },
  sfx: { group: 'Main', page: 'Sound Effects' },
  'podcast-studio': { group: 'Main', page: 'Podcast Studio' },
  effects: { group: 'Main', page: 'Audio Studio' },
  projects: { group: 'Creative Studio', page: 'Projects' },
  stories: { group: 'Creative Studio', page: 'Stories' },
  audiobook: { group: 'Creative Studio', page: 'Audiobooks' },
  dialogue: { group: 'Creative Studio', page: 'Dialogue' },
  agents: { group: 'Creative Studio', page: 'Voice Agents' },
  voices: { group: 'Creative Studio', page: 'Voice Library' },
  'my-voices': { group: 'Creative Studio', page: 'My Voices' },
  history: { group: 'Creative Studio', page: 'History' },
  settings: { group: 'Settings', page: 'Settings' },
};

export function TopBar({
  activeView,
  isDark,
  onToggleTheme,
  onOpenMobileNav,
}: TopBarProps) {
  const crumb = BREADCRUMBS[activeView];

  return (
    <header className="h-14 px-4 sm:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          <Menu className="w-5 h-5" />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-zinc-500 dark:text-zinc-400 whitespace-nowrap hidden sm:inline">
            {crumb.group}
          </span>
          <span className="text-zinc-300 dark:text-zinc-700 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-display font-semibold text-zinc-950 dark:text-zinc-50 truncate">
            {crumb.page}
          </span>
        </nav>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light studio theme' : 'Switch to dark studio theme'}
          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors flex items-center gap-2 text-xs font-medium whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 dark:focus-visible:ring-zinc-100"
        >
          {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
        </button>
      </div>
    </header>
  );
}
