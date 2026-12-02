import { useState } from 'react';
import { Volume2, VolumeX, Menu, X } from 'lucide-react';
import type { UserRole } from '../types/calendar';
import { useOverlayBack } from '../lib/overlayHistory';

export type AppRoute =
  | 'home'
  | 'calendar'
  | 'memories'
  | 'admin'
  | 'login'
  | 'signup'
  | 'forgot-password'
  | 'reset-password'
  | 'invite';

interface HeaderProps {
  title: string;
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  musicEnabled: boolean;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
  isAuthenticated: boolean;
  userRole?: UserRole | null;
  onLogout?: () => void;
}

export function Header({
  title,
  activeRoute,
  onNavigate,
  musicEnabled,
  isMusicPlaying,
  onToggleMusic,
  isAuthenticated,
  userRole,
  onLogout,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useOverlayBack('header-mobile-menu', mobileMenuOpen, () => setMobileMenuOpen(false));

  const handleNav = (route: AppRoute) => {
    setMobileMenuOpen(false);
    onNavigate(route);
  };

  const canOpenStudio = userRole === 'admin' || userRole === 'parent';

  return (
    <header className="sticky top-0 z-30 bg-[#FAF8F3]/90 backdrop-blur-md border-b border-[#E8DED0]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('calendar')}
          className="font-serif-display text-xl sm:text-2xl font-medium tracking-tight text-[#51483F] hover:text-[#A98B68] transition-colors whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4A477] rounded"
        >
          {title || '24 Little Moments'}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#7B7065]">
          <button
            type="button"
            onClick={() => handleNav('calendar')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b ${
              activeRoute === 'calendar' || activeRoute === 'home'
                ? 'text-[#51483F] border-[#C4A477]'
                : 'border-transparent hover:text-[#51483F] hover:border-[#E8DED0]'
            }`}
          >
            Advent Calendar
          </button>
          <button
            type="button"
            onClick={() => handleNav('memories')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b ${
              activeRoute === 'memories'
                ? 'text-[#51483F] border-[#C4A477]'
                : 'border-transparent hover:text-[#51483F] hover:border-[#E8DED0]'
            }`}
          >
            Memory Wall
          </button>
          {canOpenStudio ? (
            <button
              type="button"
              onClick={() => handleNav('admin')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b ${
                activeRoute === 'admin'
                  ? 'text-[#51483F] border-[#C4A477]'
                  : 'border-transparent hover:text-[#51483F] hover:border-[#E8DED0]'
              }`}
            >
              Parent Studio
            </button>
          ) : isAuthenticated ? (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onLogout?.();
              }}
              className="py-1 whitespace-nowrap shrink-0 transition-colors border-b border-transparent hover:text-[#51483F] hover:border-[#E8DED0]"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className="py-1 whitespace-nowrap shrink-0 transition-colors border-b border-transparent hover:text-[#51483F] hover:border-[#E8DED0]"
            >
              Sign In
            </button>
          )}
        </nav>

        {/* Zone 3: Primary control + Mobile menu trigger */}
        <div className="flex items-center gap-2 shrink-0">
          {musicEnabled && (
            <button
              type="button"
              onClick={onToggleMusic}
              aria-label={isMusicPlaying ? 'Pause holiday music' : 'Play holiday music'}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 ${
                isMusicPlaying
                  ? 'bg-[#C4A477] text-white border-[#C4A477]'
                  : 'bg-white text-[#51483F] border-[#E8DED0] hover:border-[#C4A477]'
              }`}
            >
              {isMusicPlaying ? (
                <Volume2 className="w-4 h-4 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 shrink-0 text-[#A98B68]" />
              )}
              <span className="hidden sm:inline">
                {isMusicPlaying ? 'Pause Lullaby' : 'Play Lullaby'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#51483F] hover:bg-[#E8DED0]/40 transition-colors"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#E8DED0] bg-[#FAF8F3] px-4 py-3 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => handleNav('calendar')}
            className={`min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors ${
              activeRoute === 'calendar' || activeRoute === 'home'
                ? 'bg-white text-[#51483F] border border-[#E8DED0]'
                : 'text-[#7B7065] hover:text-[#51483F]'
            }`}
          >
            Advent Calendar
          </button>
          <button
            type="button"
            onClick={() => handleNav('memories')}
            className={`min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors ${
              activeRoute === 'memories'
                ? 'bg-white text-[#51483F] border border-[#E8DED0]'
                : 'text-[#7B7065] hover:text-[#51483F]'
            }`}
          >
            Memory Wall
          </button>
          {canOpenStudio ? (
            <button
              type="button"
              onClick={() => handleNav('admin')}
              className={`min-h-[44px] px-3 rounded-xl text-left text-sm font-medium transition-colors ${
                activeRoute === 'admin'
                  ? 'bg-white text-[#51483F] border border-[#E8DED0]'
                  : 'text-[#7B7065] hover:text-[#51483F]'
              }`}
            >
              Parent Studio
            </button>
          ) : isAuthenticated ? (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onLogout?.();
              }}
              className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium text-[#7B7065] hover:text-[#51483F]"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('login')}
              className="min-h-[44px] px-3 rounded-xl text-left text-sm font-medium text-[#7B7065] hover:text-[#51483F]"
            >
              Sign In
            </button>
          )}
        </div>
      )}
    </header>
  );
}
