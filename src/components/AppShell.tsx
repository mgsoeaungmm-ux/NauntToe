import type {ReactNode} from 'react';
import {
  Clapperboard,
  FolderClock,
  Home,
  Plus,
  Settings,
  Upload,
} from 'lucide-react';
import type {ScreenId} from '../types/recap';

interface AppShellProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onNewProject: () => void;
  children: ReactNode;
}

type PrimaryTab = 'dashboard' | 'import' | 'studio' | 'history' | 'settings';

const STUDIO_SCREENS = new Set<ScreenId>([
  'analysis',
  'script',
  'voiceover',
  'subtitles',
  'preview',
  'export',
]);

function getActivePrimaryTab(screen: ScreenId): PrimaryTab {
  if (STUDIO_SCREENS.has(screen)) {
    return 'studio';
  }
  if (screen === 'import' || screen === 'history' || screen === 'settings') {
    return screen;
  }
  return 'dashboard';
}

const PRIMARY_TABS: Array<{
  id: PrimaryTab;
  targetScreen: ScreenId;
  label: string;
  icon: typeof Home;
}> = [
  {id: 'dashboard', targetScreen: 'dashboard', label: 'ပင်မ', icon: Home},
  {id: 'import', targetScreen: 'import', label: 'တင်မည်', icon: Upload},
  {id: 'studio', targetScreen: 'analysis', label: 'စတူဒီယို', icon: Clapperboard},
  {id: 'history', targetScreen: 'history', label: 'မှတ်တမ်း', icon: FolderClock},
  {id: 'settings', targetScreen: 'settings', label: 'ဆက်တင်', icon: Settings},
];

export function AppShell({
  activeScreen,
  onNavigate,
  onNewProject,
  children,
}: AppShellProps) {
  const activePrimary = getActivePrimaryTab(activeScreen);

  return (
    <div className="min-h-dvh bg-white text-slate-900 flex flex-col">
      {/* Compact Sticky Top Bar — 3-zone contract, text-only NT Recap brand */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-full px-4 md:px-6 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="text-lg md:text-xl font-bold tracking-tight whitespace-nowrap shrink-0 min-h-[44px] flex items-center focus-visible:outline-2 focus-visible:outline-sky-600 rounded-md"
          >
            <span className="text-slate-900">NT</span>
            <span className="ml-1 text-sky-600">Recap</span>
          </button>

          <nav
            aria-label="အဓိက လမ်းညွှန်မီနူး"
            className="hidden md:flex items-center gap-6"
          >
            {PRIMARY_TABS.map((item) => {
              const isActive = activePrimary === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.targetScreen)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[44px] flex items-center focus-visible:outline-2 focus-visible:outline-sky-600 ${
                    isActive
                      ? 'text-sky-700'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-sky-500 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onNewProject}
              className="px-3.5 md:px-4 min-h-[40px] md:min-h-[42px] rounded-xl bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white text-xs md:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <Plus className="w-4 h-4 text-sky-100" aria-hidden="true" />
              <span>ပရောဂျက်အသစ်</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-4 md:pt-7 pb-24 md:pb-12">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar — 5 thumb-friendly tabs */}
      <nav
        aria-label="မိုဘိုင်း လမ်းညွှန်မီနူး"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {PRIMARY_TABS.map((item) => {
            const Icon = item.icon;
            const isActive = activePrimary === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.targetScreen)}
                className={`flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors focus-visible:outline-2 focus-visible:outline-sky-600 ${
                  isActive
                    ? 'text-sky-600'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[11px] font-medium mt-1 whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
