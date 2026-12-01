import { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu } from 'lucide-react';
import type {
  AuthStatusResponse,
  CalendarDayAdmin,
  CalendarSettings,
  DashboardStats,
  PublicCalendarDay,
  PublicCalendarResponse,
} from './types/calendar';
import {
  deleteAdminDayPhoto,
  fetchAdminOverview,
  fetchAuthStatus,
  fetchPublicCalendar,
  logoutAdmin,
  resetAdminDay,
  setAdminToken,
  unlockWithFamilyPassword,
  verifyFamilyInvite,
} from './lib/api';
import { getSupabaseClient, initSupabaseClient } from './lib/supabase';
import { musicBox } from './lib/audio';
import { ToastProvider, useToast } from './components/ToastContext';
import { Snowfall } from './components/Snowfall';
import { Header, type PublicRoute } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { AdventCalendar } from './components/AdventCalendar';
import { PhotoModal } from './components/PhotoModal';
import { PhotoGallery } from './components/PhotoGallery';
import { FamilyAccessGate } from './components/FamilyAccessGate';
import { LoginPage } from './components/LoginPage';
import { AdminSidebar, type AdminTab } from './components/admin/AdminSidebar';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { CalendarManager } from './components/admin/CalendarManager';
import { DailyContentEditor } from './components/admin/DailyContentEditor';
import { PhotoUploader } from './components/admin/PhotoUploader';
import { AdminGalleryView } from './components/admin/AdminGalleryView';
import { MessagesManager } from './components/admin/MessagesManager';
import { SettingsPanel } from './components/admin/SettingsPanel';

const OPENED_STORAGE_KEY = 'lm_opened_doors_v1';

function resolveRouteFromPath(pathname: string): PublicRoute {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/memories') || pathname.startsWith('/gallery')) return 'memories';
  return 'calendar';
}

function AppContent() {
  const { notify, confirm } = useToast();

  const [route, setRoute] = useState<PublicRoute>(() =>
    resolveRouteFromPath(window.location.pathname)
  );
  const [publicData, setPublicData] = useState<PublicCalendarResponse | null>(null);
  const [publicLoading, setPublicLoading] = useState(true);
  const [publicError, setPublicError] = useState<string | null>(null);

  // Modal & Music state
  const [selectedDay, setSelectedDay] = useState<PublicCalendarDay | null>(null);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [openedDoors, setOpenedDoors] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(OPENED_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as number[]) : [];
    } catch {
      return [];
    }
  });

  // Auth & Admin state
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [adminMobileOpen, setAdminMobileOpen] = useState(false);
  const [adminStats, setAdminStats] = useState<DashboardStats | null>(null);
  const [adminSettings, setAdminSettings] = useState<CalendarSettings | null>(null);
  const [adminDays, setAdminDays] = useState<CalendarDayAdmin[]>([]);
  const [adminServerToday, setAdminServerToday] = useState<string>('');
  const [editingDay, setEditingDay] = useState<CalendarDayAdmin | null>(null);

  const navigate = useCallback((nextRoute: PublicRoute) => {
    setRoute(nextRoute);
    const targetPath =
      nextRoute === 'admin' ? '/admin' : nextRoute === 'memories' ? '/memories' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(resolveRouteFromPath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadPublic = useCallback(async () => {
    setPublicLoading(true);
    setPublicError(null);
    try {
      const data = await fetchPublicCalendar();
      setPublicData(data);
    } catch (err) {
      setPublicError((err as Error).message);
    } finally {
      setPublicLoading(false);
    }
  }, []);

  const loadAdminOverview = useCallback(async () => {
    try {
      const overview = await fetchAdminOverview();
      setAdminStats(overview.stats);
      setAdminSettings(overview.settings);
      setAdminDays(overview.days);
      setAdminServerToday(overview.serverToday);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  }, [notify]);

  const checkAuthAndInit = useCallback(async () => {
    setAuthChecking(true);
    try {
      await initSupabaseClient();
      const sb = getSupabaseClient();
      if (sb) {
        const { data } = await sb.auth.getSession();
        if (data.session?.access_token) {
          setAdminToken(data.session.access_token);
        }
      }
      const status = await fetchAuthStatus();
      setAuthStatus(status);
      if (status.authenticated) {
        await loadAdminOverview();
      }
    } catch {
      // ignore initial check error
    } finally {
      setAuthChecking(false);
    }
  }, [loadAdminOverview]);

  // Verify invite token if present in URL query string on arrival
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get('invite');
    if (invite) {
      verifyFamilyInvite(invite)
        .then(() => {
          notify('Welcome! Private family invitation accepted.', 'success');
          window.history.replaceState({}, '', window.location.pathname);
          return loadPublic();
        })
        .catch((err) => {
          notify((err as Error).message, 'error');
        });
    } else {
      void loadPublic();
    }
    void checkAuthAndInit();
  }, [checkAuthAndInit, loadPublic, notify]);

  const markDoorOpened = (dayNumber: number) => {
    setOpenedDoors((prev) => {
      if (prev.includes(dayNumber)) return prev;
      const next = [...prev, dayNumber];
      try {
        localStorage.setItem(OPENED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleSelectPublicDay = (day: PublicCalendarDay) => {
    if (!day.is_unlocked) {
      notify(`Door ${day.day_number} opens on ${day.scheduled_date}.`, 'info');
      return;
    }
    if (!day.is_available) {
      notify(`Today's memory for Day ${day.day_number} is still being wrapped.`, 'info');
      return;
    }
    markDoorOpened(day.day_number);
    setSelectedDay(day);
  };

  const availableDays = useMemo(
    () => (publicData?.days || []).filter((d) => d.is_available),
    [publicData]
  );

  const todayAvailableDay = useMemo(
    () => availableDays.find((d) => d.is_today) || null,
    [availableDays]
  );

  const handleToggleMusic = () => {
    const next = musicBox.toggle();
    setIsMusicPlaying(next);
  };

  const handleLogout = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    await logoutAdmin();
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false, user: null } : null));
    notify('Signed out of Parent Studio.', 'info');
    navigate('calendar');
  };

  const handleAdminDeleteDay = async (day: CalendarDayAdmin) => {
    const ok = await confirm({
      title: `Reset Day ${day.day_number}?`,
      description: 'This deletes the uploaded photograph and clears the daily message for this door.',
      confirmLabel: 'Delete Content',
      destructive: true,
    });
    if (!ok) return;
    try {
      await resetAdminDay(day.day_number);
      await loadAdminOverview();
      await loadPublic();
      notify(`Day ${day.day_number} cleared.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleAdminDeletePhoto = async (day: CalendarDayAdmin) => {
    const ok = await confirm({
      title: `Delete Photo from Day ${day.day_number}?`,
      description: 'This removes the stored image file permanently.',
      confirmLabel: 'Delete Photo',
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteAdminDayPhoto(day.day_number);
      await loadAdminOverview();
      await loadPublic();
      notify(`Day ${day.day_number} photograph removed.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  // ---------------------------------------------------------------------------
  // Admin Route (/admin)
  // ---------------------------------------------------------------------------
  if (route === 'admin') {
    if (authChecking) {
      return (
        <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center">
          <p className="font-serif-display text-2xl text-[#7B7065]">Loading Parent Studio...</p>
        </div>
      );
    }

    if (!authStatus?.authenticated) {
      return (
        <LoginPage
          needsSetup={Boolean(authStatus?.needsSetup)}
          supabaseConfigured={Boolean(authStatus?.supabaseConfigured)}
          onAuthenticated={async () => {
            await checkAuthAndInit();
            await loadPublic();
          }}
          onBackToCalendar={() => navigate('calendar')}
        />
      );
    }

    return (
      <div className="min-h-screen bg-[#FAF8F3] flex flex-col lg:flex-row">
        <AdminSidebar
          activeTab={adminTab}
          userEmail={authStatus.user?.email || 'Parent Admin'}
          mobileOpen={adminMobileOpen}
          onCloseMobile={() => setAdminMobileOpen(false)}
          onSelectTab={(tab) => {
            setEditingDay(null);
            setAdminTab(tab);
          }}
          onViewPublic={() => {
            void loadPublic();
            navigate('calendar');
          }}
          onLogout={handleLogout}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile Admin Header */}
          <div className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E8DED0] px-4 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setAdminMobileOpen(true)}
              aria-label="Open admin navigation"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#51483F]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-serif-display text-xl text-[#51483F]">Parent Studio</span>
            <button
              type="button"
              onClick={() => navigate('calendar')}
              className="text-xs font-medium text-[#A98B68] min-h-[44px] px-2"
            >
              Calendar
            </button>
          </div>

          <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-7xl w-full mx-auto">
            {editingDay ? (
              <DailyContentEditor
                day={editingDay}
                onBack={() => setEditingDay(null)}
                onSaved={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : adminTab === 'dashboard' && adminStats && adminSettings ? (
              <AdminDashboard
                stats={adminStats}
                settings={adminSettings}
                days={adminDays}
                serverToday={adminServerToday}
                onNavigateTab={setAdminTab}
                onEditDay={(day) => setEditingDay(day)}
              />
            ) : adminTab === 'calendar' ? (
              <CalendarManager
                days={adminDays}
                onEditDay={(day) => setEditingDay(day)}
                onDeleteDay={handleAdminDeleteDay}
              />
            ) : adminTab === 'upload' ? (
              <PhotoUploader
                days={adminDays}
                onUploaded={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : adminTab === 'gallery' ? (
              <AdminGalleryView
                days={adminDays}
                onEditDay={(day) => setEditingDay(day)}
                onDeletePhoto={handleAdminDeletePhoto}
                onGoToUpload={() => setAdminTab('upload')}
              />
            ) : adminTab === 'messages' ? (
              <MessagesManager
                days={adminDays}
                onDayUpdated={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : adminTab === 'settings' && adminSettings ? (
              <SettingsPanel
                settings={adminSettings}
                onSettingsSaved={async (updated) => {
                  setAdminSettings(updated);
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : (
              <div className="py-12 text-center text-sm text-[#7B7065]">
                Loading workspace...
              </div>
            )}
          </main>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Public Advent Calendar & Memory Gallery
  // ---------------------------------------------------------------------------
  const calendarMeta = publicData?.calendar;
  const showSnow = Boolean(calendarMeta?.snow_enabled ?? true);

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#51483F] flex flex-col relative">
      <Snowfall enabled={showSnow} />

      <Header
        title={calendarMeta?.calendar_title || '24 Little Moments'}
        activeRoute={route}
        onNavigate={navigate}
        musicEnabled={Boolean(calendarMeta?.music_enabled ?? true)}
        isMusicPlaying={isMusicPlaying}
        onToggleMusic={handleToggleMusic}
      />

      <main className="flex-1 relative z-20">
        {publicError ? (
          <div className="max-w-lg mx-auto my-16 px-4 text-center">
            <div className="bg-white border border-[#E8DED0] rounded-3xl p-8">
              <h1 className="font-serif-display text-3xl text-[#51483F]">Unable to Load Calendar</h1>
              <p className="mt-2 text-sm text-[#7B7065]">{publicError}</p>
              <button
                type="button"
                onClick={loadPublic}
                className="mt-5 min-h-[44px] px-5 py-2 rounded-xl bg-[#C4A477] text-white text-sm font-medium"
              >
                Try Again
              </button>
            </div>
          </div>
        ) : publicData?.requires_access ? (
          <FamilyAccessGate
            calendarTitle={calendarMeta?.calendar_title || '24 Little Moments'}
            babyName={calendarMeta?.baby_name || ''}
            accessMode={publicData.access_mode}
            publicEnabled={publicData.public_calendar_enabled}
            onUnlockPassword={async (pw) => {
              await unlockWithFamilyPassword(pw);
              await loadPublic();
            }}
            onGoToAdmin={() => navigate('admin')}
          />
        ) : route === 'memories' ? (
          <PhotoGallery
            days={publicData?.days || []}
            babyName={calendarMeta?.baby_name}
            loading={publicLoading}
            onOpenMemory={(day) => setSelectedDay(day)}
            onBackToCalendar={() => navigate('calendar')}
          />
        ) : (
          <>
            <HeroSection
              babyName={calendarMeta?.baby_name || ''}
              calendarYear={calendarMeta?.calendar_year || 2026}
              heroTitle={calendarMeta?.hero_title || 'A Little Surprise Every Day'}
              heroSubtitle={
                calendarMeta?.hero_subtitle ||
                '24 days. 24 little memories. One beautiful story.'
              }
              timezone={calendarMeta?.timezone || 'Europe/Bucharest'}
              countdownVisible={Boolean(calendarMeta?.countdown_visible ?? true)}
              todayAvailableNumber={todayAvailableDay?.day_number || null}
              onOpenToday={() => todayAvailableDay && handleSelectPublicDay(todayAvailableDay)}
              onExploreCalendar={() => {
                document.getElementById('advent-grid')?.scrollIntoView({ behavior: 'smooth' });
              }}
            />

            <AdventCalendar
              days={publicData?.days || []}
              openedDayNumbers={openedDoors}
              loading={publicLoading}
              onSelectDay={handleSelectPublicDay}
            />
          </>
        )}
      </main>

      <footer className="relative z-20 border-t border-[#E8DED0] bg-[#FAF8F3] py-6 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#7B7065]">
          <p>
            {calendarMeta?.calendar_title || '24 Little Moments'} · Baby&apos;s First Christmas{' '}
            {calendarMeta?.calendar_year || 2026}
          </p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('memories')}
              className="hover:text-[#51483F] transition-colors"
            >
              Our Little Memories
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate('admin')}
              className="hover:text-[#51483F] transition-colors"
            >
              Parent Studio
            </button>
          </div>
        </div>
      </footer>

      <PhotoModal
        day={selectedDay}
        availableDays={availableDays}
        babyName={calendarMeta?.baby_name}
        onClose={() => setSelectedDay(null)}
        onNavigateDay={(d) => {
          markDoorOpened(d.day_number);
          setSelectedDay(d);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}
