import {
  LayoutDashboard,
  CalendarDays,
  Upload,
  Images,
  MessageSquareHeart,
  MailPlus,
  Users,
  Settings,
  UserCog,
  LogOut,
  ExternalLink,
  Share2,
  Palette,
  Plus,
  X,
} from 'lucide-react';
import type { CalendarSummary, UserProfile } from '../../types/calendar';

export type AdminTab =
  | 'overview'
  | 'calendar'
  | 'photos'
  | 'messages'
  | 'design'
  | 'invitations'
  | 'family'
  | 'gallery'
  | 'settings'
  | 'account';

interface AdminSidebarProps {
  activeTab: AdminTab;
  user: UserProfile;
  mobileOpen: boolean;
  calendars: CalendarSummary[];
  selectedCalendarId: string;
  canCustomizeTheme: boolean;
  canCreateCalendar: boolean;
  onSelectCalendar: (calendarId: string) => void;
  onOpenCreateCalendar: () => void;
  onCloseMobile: () => void;
  onSelectTab: (tab: AdminTab) => void;
  onOpenShareModal: () => void;
  onViewCalendar: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
  minAccess: 'all' | 'editor' | 'theme' | 'admin';
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, minAccess: 'all' },
  { id: 'calendar', label: 'My Calendar', icon: CalendarDays, minAccess: 'all' },
  { id: 'photos', label: 'Manage Photos', icon: Upload, minAccess: 'editor' },
  { id: 'messages', label: 'Daily Messages', icon: MessageSquareHeart, minAccess: 'editor' },
  { id: 'design', label: 'Design & Themes', icon: Palette, minAccess: 'theme' },
  { id: 'invitations', label: 'Family Invitations', icon: MailPlus, minAccess: 'admin' },
  { id: 'family', label: 'Family Members', icon: Users, minAccess: 'admin' },
  { id: 'gallery', label: 'Memory Wall', icon: Images, minAccess: 'all' },
  { id: 'settings', label: 'Calendar Settings', icon: Settings, minAccess: 'admin' },
  { id: 'account', label: 'Account Settings', icon: UserCog, minAccess: 'all' },
];

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'AD').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AdminSidebar({
  activeTab,
  user,
  mobileOpen,
  calendars,
  selectedCalendarId,
  canCustomizeTheme,
  canCreateCalendar,
  onSelectCalendar,
  onOpenCreateCalendar,
  onCloseMobile,
  onSelectTab,
  onOpenShareModal,
  onViewCalendar,
  onLogout,
}: AdminSidebarProps) {
  const activeSummary = calendars.find((c) => c.id === selectedCalendarId);
  const isCalendarAdmin = user.role === 'admin' || Boolean(activeSummary?.is_owner);
  const canEditContent = isCalendarAdmin || user.role === 'editor' || Boolean(activeSummary?.can_edit_content);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.minAccess === 'all') return true;
    if (item.minAccess === 'editor') return canEditContent;
    if (item.minAccess === 'theme') return canCustomizeTheme || isCalendarAdmin;
    return isCalendarAdmin;
  });

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#E8DED0] w-68">
      {/* Brand + Mobile close */}
      <div className="px-5 py-5 border-b border-[#E8DED0] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-serif-display text-xl font-medium text-[#51483F] leading-tight truncate">
            24 Little Moments
          </p>
          <p className="mt-0.5 text-xs text-[#A98B68]">Parent Studio</p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#7B7065] hover:text-[#51483F]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Multi-Calendar Switcher */}
      <div className="px-3.5 py-3 border-b border-[#E8DED0] bg-[#FAF8F3]/40 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#7B7065] uppercase tracking-wider">
            Active Calendar
          </span>
          {canCreateCalendar && (
            <button
              type="button"
              onClick={() => {
                onOpenCreateCalendar();
                onCloseMobile();
              }}
              className="text-[11px] font-medium text-[#A98B68] hover:text-[#51483F] flex items-center gap-0.5"
            >
              <Plus className="w-3 h-3" />
              <span>New</span>
            </button>
          )}
        </div>
        <select
          aria-label="Select Advent Calendar"
          value={selectedCalendarId}
          onChange={(e) => {
            onSelectCalendar(e.target.value);
            onCloseMobile();
          }}
          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#E8DED0] text-xs font-medium text-[#51483F]"
        >
          {calendars.length === 0 ? (
            <option value={selectedCalendarId}>Primary Calendar</option>
          ) : (
            calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.calendar_title} ({c.calendar_year})
              </option>
            ))
          )}
        </select>
      </div>

      {/* Profile Summary Card */}
      <div className="px-4 py-3.5 border-b border-[#E8DED0] bg-[#FAF8F3]/60">
        <button
          type="button"
          onClick={() => {
            onSelectTab('account');
            onCloseMobile();
          }}
          className="w-full flex items-center gap-3 text-left group"
        >
          <div className="w-9 h-9 rounded-full bg-[#E8DED0] text-[#51483F] font-serif-display text-sm font-medium flex items-center justify-center shrink-0 border border-[#C4A477]/40">
            {getInitials(user.full_name, user.email)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-[#51483F] truncate group-hover:text-[#A98B68] transition-colors">
              {user.full_name || 'Administrator'}
            </p>
            <p className="text-xs text-[#7B7065] truncate">{user.email}</p>
            <p className="text-[11px] text-[#A98B68] capitalize mt-0.5">
              {user.role.replace('_', ' ')} · Account Settings
            </p>
          </div>
        </button>
      </div>

      {/* Share Primary CTA (Admins / Owners) */}
      {isCalendarAdmin && (
        <div className="px-3.5 pt-3.5">
          <button
            type="button"
            onClick={() => {
              onOpenShareModal();
              onCloseMobile();
            }}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share My Advent Calendar</span>
          </button>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#FAF8F3] text-[#51483F] border border-[#E8DED0]'
                  : 'text-[#7B7065] hover:text-[#51483F] hover:bg-[#FAF8F3]/60 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#A98B68]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Actions */}
      <div className="p-3.5 border-t border-[#E8DED0] space-y-1">
        <button
          type="button"
          onClick={() => {
            onViewCalendar();
            onCloseMobile();
          }}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium text-[#A98B68] hover:bg-[#FAF8F3] flex items-center gap-3 transition-colors whitespace-nowrap"
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>Preview Calendar</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium text-[#7B7065] hover:text-rose-700 hover:bg-rose-50/70 flex items-center gap-3 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          onClick={onCloseMobile}
        >
          <div className="fixed inset-0 bg-[#51483F]/40 backdrop-blur-xs" />
          <div className="relative z-10 h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
