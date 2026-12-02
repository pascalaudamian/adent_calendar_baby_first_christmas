import { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, Share2 } from 'lucide-react';
import type {
  ActivityLogRecord,
  AuthStatusResponse,
  CalendarDayAdmin,
  CalendarSettings,
  DashboardStats,
  PublicCalendarDay,
  PublicCalendarResponse,
  UserProfile,
} from './types/calendar';
import {
  deleteAdminDayPhoto,
  fetchAdminOverview,
  fetchAuthStatus,
  fetchPublicCalendar,
  logoutAdmin,
  resetAdminDay,
  setAdminToken,
  syncSupabaseSessionCookie,
  unlockWithFamilyPassword,
  verifyFamilyInvite,
} from './lib/api';
import { ensureSupabaseClient, getSupabaseClient } from './lib/supabase';
import { musicBox } from './lib/audio';
import {
  OverlayHistoryProvider,
  useOverlayHistoryNavigation,
} from './lib/overlayHistory';
import { ToastProvider, useToast } from './components/ToastContext';
import { Snowfall } from './components/Snowfall';
import { Header, type AppRoute } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { AdventCalendar } from './components/AdventCalendar';
import { PhotoModal } from './components/PhotoModal';
import { PhotoGallery } from './components/PhotoGallery';
import { FamilyAccessGate } from './components/FamilyAccessGate';
import { LoginPage, type AuthPageMode } from './components/LoginPage';
import { SignUpPage } from './components/SignUpPage';
import { InvitationLandingPage } from './components/InvitationLandingPage';
import { AccessDeniedPage } from './components/AccessDeniedPage';
import { AdminSidebar, type AdminTab } from './components/admin/AdminSidebar';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { CalendarManager } from './components/admin/CalendarManager';
import { DailyContentEditor } from './components/admin/DailyContentEditor';
import { PhotoUploader } from './components/admin/PhotoUploader';
import { AdminGalleryView } from './components/admin/AdminGalleryView';
import { MessagesManager } from './components/admin/MessagesManager';
import { SettingsPanel } from './components/admin/SettingsPanel';
import { FamilyInvitationsManager } from './components/admin/FamilyInvitationsManager';
import { FamilyMembersManager } from './components/admin/FamilyMembersManager';
import { AccountSettingsPanel } from './components/admin/AccountSettingsPanel';
import { ShareCalendarModal } from './components/admin/ShareCalendarModal';

const OPENED_STORAGE_KEY = 'lm_opened_doors_v1';

interface ParsedLocation {
  route: AppRoute;
  adminTab: AdminTab;
  inviteToken: string | null;
}

const ADMIN_PATH_TO_TAB: Record<string, AdminTab> = {
  '': 'overview',
  overview: 'overview',
  calendar: 'calendar',
  photos: 'photos',
  messages: 'messages',
  invitations: 'invitations',
  family: 'family',
  gallery: 'gallery',
  settings: 'settings',
  account: 'account',
};

function parseRoute(pathname: string): ParsedLocation {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login') {
    return { route: 'login', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/signup') {
    return { route: 'signup', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/forgot-password') {
    return { route: 'forgot-password', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/reset-password') {
    return { route: 'reset-password', adminTab: 'overview', inviteToken: null };
  }
  if (clean.startsWith('/invite/')) {
    const tokenPart = clean.slice('/invite/'.length).split('/')[0] || '';
    return {
      route: 'invite',
      adminTab: 'overview',
      inviteToken: tokenPart ? decodeURIComponent(tokenPart) : null,
    };
  }
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    const sub = clean.slice('/admin'.length).replace(/^\/+/, '').split('/')[0] || '';
    const tab = ADMIN_PATH_TO_TAB[sub] || 'overview';
    return { route: 'admin', adminTab: tab, inviteToken: null };
  }
  if (clean === '/memories' || clean.startsWith('/memories/') || clean === '/gallery') {
    return { route: 'memories', adminTab: 'overview', inviteToken: null };
  }
  if (clean === '/calendar' || clean.startsWith('/calendar/')) {
    return { route: 'calendar', adminTab: 'overview', inviteToken: null };
  }
  return { route: 'home', adminTab: 'overview', inviteToken: null };
}

function buildPathForRoute(route: AppRoute, adminTab: AdminTab = 'overview'): string {
  if (route === 'login') return '/login';
  if (route === 'signup') return '/signup';
  if (route === 'forgot-password') return '/forgot-password';
  if (route === 'reset-password') return '/reset-password';
  if (route === 'memories') return '/memories';
  if (route === 'calendar') return '/calendar';
  if (route === 'admin') {
    return adminTab === 'overview' ? '/admin' : `/admin/${adminTab}`;
  }
  return '/';
}

function AppContent() {
  const { notify, confirm } = useToast();
  const { pushRouteHistory, setRoutePopStateHandler } = useOverlayHistoryNavigation();

  const initialLoc = useMemo(() => parseRoute(window.location.pathname), []);
  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [adminTab, setAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [inviteToken, setInviteToken] = useState<string | null>(initialLoc.inviteToken);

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
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [intendedAdminTab, setIntendedAdminTab] = useState<AdminTab>(initialLoc.adminTab);
  const [adminMobileOpen, setAdminMobileOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [adminStats, setAdminStats] = useState<DashboardStats | null>(null);
  const [adminSettings, setAdminSettings] = useState<CalendarSettings | null>(null);
  const [adminDays, setAdminDays] = useState<CalendarDayAdmin[]>([]);
  const [adminActivity, setAdminActivity] = useState<ActivityLogRecord[]>([]);
  const [adminServerToday, setAdminServerToday] = useState<string>('');
  const [editingDay, setEditingDay] = useState<CalendarDayAdmin | null>(null);

  const navigate = useCallback(
    (nextRoute: AppRoute, nextAdminTab: AdminTab = 'overview') => {
      setRoute(nextRoute);
      if (nextRoute === 'admin') {
        setAdminTab(nextAdminTab);
        setEditingDay(null);
      }
      const targetPath = buildPathForRoute(nextRoute, nextAdminTab);
      pushRouteHistory(targetPath);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushRouteHistory]
  );

  const selectAdminTab = useCallback(
    (tab: AdminTab) => {
      setEditingDay(null);
      setAdminTab(tab);
      const targetPath = buildPathForRoute('admin', tab);
      pushRouteHistory(targetPath);
    },
    [pushRouteHistory]
  );

  useEffect(() => {
    setRoutePopStateHandler(() => {
      const parsed = parseRoute(window.location.pathname);
      setRoute(parsed.route);
      setAdminTab(parsed.adminTab);
      setInviteToken(parsed.inviteToken);
    });
  }, [setRoutePopStateHandler]);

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
    setAdminError(null);
    try {
      const overview = await fetchAdminOverview();
      setAdminStats(overview.stats);
      setAdminSettings(overview.settings);
      setAdminDays(overview.days);
      setAdminActivity(overview.recentActivity || []);
      setAdminServerToday(overview.serverToday);
    } catch (err) {
      const message = (err as Error).message || 'Unable to load Parent Studio workspace.';
      setAdminError(message);
      notify(message, 'error');
    }
  }, [notify]);

  const checkAuthAndInit = useCallback(async () => {
    setAuthChecking(true);
    setAuthError(null);
    try {
      const sb = await ensureSupabaseClient();
      let sbAccessToken: string | null = null;
      if (sb) {
        const { data } = await sb.auth.getSession();
        sbAccessToken = data.session?.access_token || null;
        if (sbAccessToken) {
          setAdminToken(sbAccessToken);
        }
      }

      let status = await fetchAuthStatus();
      if (status.authError) {
        setAuthError(status.authError);
      }

      // If browser Supabase session exists but HTTP-only cookie is missing or expired, sync cookie
      if (sbAccessToken && (!status.authenticated || !status.hasAuthCookie)) {
        try {
          const synced = await syncSupabaseSessionCookie(sbAccessToken, true);
          status = {
            ...status,
            authenticated: true,
            hasAuthCookie: true,
            hasFamilyAccess:
              synced.user.role === 'admin' || synced.user.role === 'parent'
                ? true
                : status.hasFamilyAccess,
            user: synced.user,
            authError: undefined,
          };
          setAuthError(null);
        } catch (syncErr) {
          if (!status.authenticated) {
            setAuthError((syncErr as Error).message);
          }
        }
      }

      setAuthStatus(status);
      if (
        status.authenticated &&
        (status.user?.role === 'admin' || status.user?.role === 'parent')
      ) {
        await loadAdminOverview();
      }
      return status;
    } catch (err) {
      setAuthError((err as Error).message || 'Unable to verify authentication session.');
      return null;
    } finally {
      setAuthChecking(false);
    }
  }, [loadAdminOverview]);

  // Verify legacy ?invite= query string on arrival if present
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteQuery = params.get('invite');
    if (inviteQuery) {
      verifyFamilyInvite(inviteQuery)
        .then(() => {
          notify('Welcome! Private family invitation accepted.', 'success');
          window.history.replaceState({}, '', '/calendar');
          setRoute('calendar');
          return loadPublic();
        })
        .catch((err) => {
          notify((err as Error).message, 'error');
          void loadPublic();
        });
    } else {
      void loadPublic();
    }
    void checkAuthAndInit();
  }, [checkAuthAndInit, loadPublic, notify]);

  // Subscribe to Supabase auth token refreshes, sign-outs, and password recovery links
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void ensureSupabaseClient().then((sb) => {
      if (!active || !sb) return;
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          navigate('reset-password');
          return;
        }
        if (event === 'TOKEN_REFRESHED' && session?.access_token) {
          void syncSupabaseSessionCookie(session.access_token, true)
            .then(() => fetchAuthStatus())
            .then((status) => {
              if (active) {
                setAuthStatus(status);
                setAuthError(status.authError || null);
              }
            })
            .catch(() => {});
        } else if (event === 'SIGNED_OUT') {
          setAdminToken(null);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [navigate]);

  // Loop-free authentication & role redirects
  useEffect(() => {
    if (authChecking || authError) return;

    if ((route === 'login' || route === 'signup') && authStatus?.authenticated && authStatus.user) {
      if (authStatus.user.role === 'admin' || authStatus.user.role === 'parent') {
        const targetTab = intendedAdminTab || 'overview';
        setAdminTab(targetTab);
        setRoute('admin');
        const targetPath = buildPathForRoute('admin', targetTab);
        if (window.location.pathname !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
      } else {
        setRoute('calendar');
        if (window.location.pathname !== '/calendar') {
          window.history.replaceState({}, '', '/calendar');
        }
      }
      return;
    }

    if (route === 'admin' && (!authStatus?.authenticated || !authStatus.user)) {
      setIntendedAdminTab(adminTab);
      setRoute('login');
      if (window.location.pathname !== '/login') {
        window.history.replaceState({}, '', '/login');
      }
    }
  }, [adminTab, authChecking, authError, authStatus, intendedAdminTab, route]);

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
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null
    );
    setAdminStats(null);
    setAdminDays([]);
    notify('Signed out.', 'info');
    await loadPublic();
    navigate('login');
  };

  const handlePostAuthRedirect = async (authenticatedUser?: UserProfile) => {
    const freshStatus = await checkAuthAndInit();
    await loadPublic();
    const role = freshStatus?.user?.role || authenticatedUser?.role;
    if (role === 'admin' || role === 'parent') {
      navigate('admin', intendedAdminTab || 'overview');
    } else {
      navigate('calendar');
    }
  };

  const handleAdminDeleteDay = async (day: CalendarDayAdmin) => {
    const ok = await confirm({
      title: `Reset Day ${day.day_number}?`,
      description:
        'This deletes the uploaded photograph and clears the daily message for this door.',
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
  // Invitation Landing Route (/invite/:token)
  // ---------------------------------------------------------------------------
  if (route === 'invite') {
    return (
      <InvitationLandingPage
        token={inviteToken || ''}
        onAccepted={async () => {
          await checkAuthAndInit();
          await loadPublic();
          navigate('calendar');
        }}
        onNavigateLogin={() => navigate('login')}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Authentication Routes (/login, /forgot-password, /reset-password, /signup)
  // ---------------------------------------------------------------------------
  if (
    route === 'login' ||
    route === 'forgot-password' ||
    route === 'reset-password'
  ) {
    if (authChecking && route === 'login') {
      return (
        <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center px-4">
          <p className="font-serif-display text-2xl text-[#7B7065]">
            Checking session...
          </p>
        </div>
      );
    }
    const authMode: AuthPageMode =
      route === 'forgot-password'
        ? 'forgot'
        : route === 'reset-password'
        ? 'reset'
        : 'login';
    return (
      <LoginPage
        mode={authMode}
        needsSetup={Boolean(authStatus?.needsSetup)}
        supabaseConfigured={Boolean(authStatus?.supabaseConfigured)}
        onAuthenticated={handlePostAuthRedirect}
        onNavigateSignUp={() => navigate('signup')}
        onNavigateMode={(nextMode) => {
          if (nextMode === 'forgot') navigate('forgot-password');
          else if (nextMode === 'reset') navigate('reset-password');
          else navigate('login');
        }}
        onBackHome={() => navigate('home')}
      />
    );
  }

  if (route === 'signup') {
    const pendingQueryInvite =
      new URLSearchParams(window.location.search).get('invite') || undefined;
    return (
      <SignUpPage
        inviteToken={pendingQueryInvite}
        onRegistered={async ({ user, requiresEmailVerification }) => {
          if (!requiresEmailVerification) {
            await handlePostAuthRedirect(user);
          }
        }}
        onNavigateLogin={() => navigate('login')}
        onBackHome={() => navigate('home')}
      />
    );
  }

  // ---------------------------------------------------------------------------
  // Admin Dashboard Routes (/admin/*)
  // ---------------------------------------------------------------------------
  if (route === 'admin') {
    if (authChecking) {
      return (
        <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center">
          <p className="font-serif-display text-2xl text-[#7B7065]">
            Loading Parent Studio...
          </p>
        </div>
      );
    }

    if (authError) {
      return (
        <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center px-4">
          <div className="max-w-md w-full bg-white border border-[#E8DED0] rounded-3xl p-8 text-center shadow-[0_18px_45px_-22px_rgba(81,72,63,0.18)]">
            <h1 className="font-serif-display text-3xl text-[#51483F]">
              Unable to Verify Session
            </h1>
            <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">{authError}</p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={() => void checkAuthAndInit()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
              >
                Retry Verification
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  navigate('login');
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-[#51483F] text-sm font-medium hover:bg-[#F3EDE2] transition-colors"
              >
                Go to Sign In
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (!authStatus?.authenticated || !authStatus.user) {
      return (
        <LoginPage
          mode="login"
          needsSetup={Boolean(authStatus?.needsSetup)}
          supabaseConfigured={Boolean(authStatus?.supabaseConfigured)}
          onAuthenticated={handlePostAuthRedirect}
          onNavigateSignUp={() => navigate('signup')}
          onNavigateMode={(nextMode) => {
            if (nextMode === 'forgot') navigate('forgot-password');
            else if (nextMode === 'reset') navigate('reset-password');
            else navigate('login');
          }}
          onBackHome={() => navigate('home')}
        />
      );
    }

    // Strict RBAC check: family_member cannot enter Admin Dashboard
    if (authStatus.user.role !== 'admin' && authStatus.user.role !== 'parent') {
      return (
        <AccessDeniedPage
          variant="admin"
          isAuthenticated
          onNavigateLogin={() => navigate('login')}
          onBackToCalendar={() => navigate('calendar')}
        />
      );
    }

    const isAdmin = authStatus.user.role === 'admin';
    const effectiveTab: AdminTab =
      !isAdmin &&
      adminTab !== 'overview' &&
      adminTab !== 'calendar' &&
      adminTab !== 'gallery' &&
      adminTab !== 'account'
        ? 'overview'
        : adminTab;

    return (
      <div className="min-h-screen bg-[#FAF8F3] flex flex-col lg:flex-row">
        <AdminSidebar
          activeTab={effectiveTab}
          user={authStatus.user}
          mobileOpen={adminMobileOpen}
          onCloseMobile={() => setAdminMobileOpen(false)}
          onSelectTab={selectAdminTab}
          onOpenShareModal={() => setShareModalOpen(true)}
          onViewCalendar={() => {
            void loadPublic();
            navigate('calendar');
          }}
          onLogout={handleLogout}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile Admin Header */}
          <div className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E8DED0] px-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAdminMobileOpen(true)}
              aria-label="Open admin navigation"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#51483F]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-serif-display text-xl text-[#51483F] truncate">
              Parent Studio
            </span>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                aria-label="Share My Advent Calendar"
                className="min-h-[40px] px-3 rounded-xl bg-[#C4A477] text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('calendar')}
                className="text-xs font-medium text-[#A98B68] min-h-[44px] px-2"
              >
                Calendar
              </button>
            )}
          </div>

          <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-7xl w-full mx-auto">
            {editingDay && isAdmin ? (
              <DailyContentEditor
                day={editingDay}
                onBack={() => setEditingDay(null)}
                onSaved={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : effectiveTab === 'overview' && adminStats && adminSettings ? (
              <AdminDashboard
                stats={adminStats}
                settings={adminSettings}
                days={adminDays}
                recentActivity={adminActivity}
                serverToday={adminServerToday}
                userRole={authStatus.user.role}
                onNavigateTab={selectAdminTab}
                onEditDay={(day) => {
                  if (isAdmin) setEditingDay(day);
                }}
                onOpenShareModal={() => setShareModalOpen(true)}
                onPreviewCalendar={() => {
                  void loadPublic();
                  navigate('calendar');
                }}
              />
            ) : effectiveTab === 'calendar' ? (
              <CalendarManager
                days={adminDays}
                onEditDay={(day) => {
                  if (isAdmin) setEditingDay(day);
                  else notify('Parent view-only access cannot edit days.', 'info');
                }}
                onDeleteDay={async (day) => {
                  if (!isAdmin) {
                    notify('Only administrators can reset days.', 'error');
                    return;
                  }
                  await handleAdminDeleteDay(day);
                }}
              />
            ) : effectiveTab === 'photos' && isAdmin ? (
              <PhotoUploader
                days={adminDays}
                onUploaded={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : effectiveTab === 'gallery' ? (
              <AdminGalleryView
                days={adminDays}
                onEditDay={(day) => {
                  if (isAdmin) setEditingDay(day);
                }}
                onDeletePhoto={async (day) => {
                  if (!isAdmin) {
                    notify('Only administrators can delete photos.', 'error');
                    return;
                  }
                  await handleAdminDeletePhoto(day);
                }}
                onGoToUpload={() => selectAdminTab(isAdmin ? 'photos' : 'calendar')}
              />
            ) : effectiveTab === 'messages' && isAdmin ? (
              <MessagesManager
                days={adminDays}
                onDayUpdated={async () => {
                  await loadAdminOverview();
                  await loadPublic();
                }}
              />
            ) : effectiveTab === 'invitations' && isAdmin && adminSettings ? (
              <FamilyInvitationsManager
                calendarTitle={adminSettings.calendar_title}
                babyName={adminSettings.baby_name}
                onChanged={() => void loadAdminOverview()}
              />
            ) : effectiveTab === 'family' && isAdmin ? (
              <FamilyMembersManager
                onChanged={() => void loadAdminOverview()}
                onGoToInvitations={() => selectAdminTab('invitations')}
              />
            ) : effectiveTab === 'settings' && isAdmin && adminSettings ? (
              <SettingsPanel
                settings={adminSettings}
                onSettingsSaved={async (updated) => {
                  setAdminSettings(updated);
                  await loadAdminOverview();
                  await loadPublic();
                }}
                onOpenInvitations={() => selectAdminTab('invitations')}
                onOpenAccountSettings={() => selectAdminTab('account')}
              />
            ) : effectiveTab === 'account' ? (
              <AccountSettingsPanel
                user={authStatus.user}
                onUserUpdated={(updatedUser) => {
                  setAuthStatus((prev) =>
                    prev ? { ...prev, user: updatedUser } : prev
                  );
                }}
                onLogout={handleLogout}
              />
            ) : adminError && !adminStats ? (
              <div className="max-w-lg mx-auto my-12 bg-white border border-[#E8DED0] rounded-3xl p-8 text-center">
                <h2 className="font-serif-display text-2xl text-[#51483F]">
                  Unable to Load Workspace
                </h2>
                <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">{adminError}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void loadAdminOverview()}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
                  >
                    Retry Loading
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('calendar')}
                    className="min-h-[44px] px-5 py-2 rounded-xl border border-[#E8DED0] text-sm font-medium text-[#51483F] hover:bg-[#FAF8F3] transition-colors"
                  >
                    Open Calendar
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-[#7B7065]">
                Loading workspace...
              </div>
            )}
          </main>
        </div>

        <ShareCalendarModal
          open={shareModalOpen}
          calendarTitle={adminSettings?.calendar_title || '24 Little Moments'}
          babyName={adminSettings?.baby_name || ''}
          onClose={() => setShareModalOpen(false)}
          onInvitationCreated={() => void loadAdminOverview()}
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Protected Private Advent Calendar (/ , /calendar , /memories)
  // ---------------------------------------------------------------------------
  const calendarMeta = publicData?.calendar;
  const showSnow = Boolean(calendarMeta?.snow_enabled ?? true);

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#51483F] flex flex-col relative">
      <Snowfall enabled={showSnow} />

      <Header
        title={calendarMeta?.calendar_title || '24 Little Moments'}
        activeRoute={route}
        onNavigate={(next) => navigate(next)}
        musicEnabled={Boolean(calendarMeta?.music_enabled ?? true)}
        isMusicPlaying={isMusicPlaying}
        onToggleMusic={handleToggleMusic}
        isAuthenticated={Boolean(authStatus?.authenticated)}
        userRole={authStatus?.user?.role || null}
        onLogout={handleLogout}
      />

      <main className="flex-1 relative z-20">
        {publicError ? (
          <div className="max-w-lg mx-auto my-16 px-4 text-center">
            <div className="bg-white border border-[#E8DED0] rounded-3xl p-8">
              <h1 className="font-serif-display text-3xl text-[#51483F]">
                Unable to Load Calendar
              </h1>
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
          route === 'calendar' || route === 'memories' ? (
            <AccessDeniedPage
              variant="calendar"
              reason={publicData.access_reason}
              isAuthenticated={Boolean(authStatus?.authenticated)}
              onNavigateLogin={() => navigate('login')}
              onNavigateSignUp={() => navigate('signup')}
            />
          ) : (
            <FamilyAccessGate
              calendarTitle={calendarMeta?.calendar_title || '24 Little Moments'}
              babyName={calendarMeta?.baby_name || ''}
              accessMode={publicData.access_mode}
              publicEnabled={publicData.public_calendar_enabled}
              accessReason={publicData.access_reason}
              onUnlockPassword={async (pw) => {
                await unlockWithFamilyPassword(pw);
                await loadPublic();
              }}
              onGoToLogin={() => navigate('login')}
              onGoToSignUp={() => navigate('signup')}
            />
          )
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
              onOpenToday={() =>
                todayAvailableDay && handleSelectPublicDay(todayAvailableDay)
              }
              onExploreCalendar={() => {
                document
                  .getElementById('advent-grid')
                  ?.scrollIntoView({ behavior: 'smooth' });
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
            {calendarMeta?.calendar_title || '24 Little Moments'} · Baby&apos;s First
            Christmas {calendarMeta?.calendar_year || 2026}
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
            {authStatus?.authenticated &&
            (authStatus.user?.role === 'admin' ||
              authStatus.user?.role === 'parent') ? (
              <button
                type="button"
                onClick={() => navigate('admin')}
                className="hover:text-[#51483F] transition-colors"
              >
                Parent Studio
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('login')}
                className="hover:text-[#51483F] transition-colors"
              >
                Sign In
              </button>
            )}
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
    <OverlayHistoryProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </OverlayHistoryProvider>
  );
}
