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
  X,
} from 'lucide-react';
import { useOverlayBack } from '../../lib/overlayHistory';
import type { UserProfile } from '../../types/calendar';

export type AdminTab =
  | 'overview'
  | 'calendar'
  | 'photos'
  | 'messages'
  | 'invitations'
  | 'family'
  | 'gallery'
  | 'settings'
  | 'account';

interface AdminSidebarProps {
  activeTab: AdminTab;
  user: UserProfile;
  mobileOpen: boolean;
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
  adminOnly?: boolean;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'calendar', label: 'My Calendar', icon: CalendarDays },
  { id: 'photos', label: 'Manage Photos', icon: Upload, adminOnly: true },
  { id: 'messages', label: 'Daily Messages', icon: MessageSquareHeart, adminOnly: true },
  { id: 'invitations', label: 'Family Invitations', icon: MailPlus, adminOnly: true },
  { id: 'family', label: 'Family Members', icon: Users, adminOnly: true },
  { id: 'gallery', label: 'Memory Wall', icon: Images },
  { id: 'settings', label: 'Calendar Settings', icon: Settings, adminOnly: true },
  { id: 'account', label: 'Account Settings', icon: UserCog },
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
  onCloseMobile,
  onSelectTab,
  onOpenShareModal,
  onViewCalendar,
  onLogout,
}: AdminSidebarProps) {
  useOverlayBack('admin-mobile-drawer', mobileOpen, onCloseMobile);

  const isAdmin = user.role === 'admin';
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);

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

      {/* Profile Summary Card */}
      <div className="px-4 py-4 border-b border-[#E8DED0] bg-[#FAF8F3]/60">
        <button
          type="button"
          onClick={() => {
            onSelectTab('account');
            onCloseMobile();
          }}
          className="w-full flex items-center gap-3 text-left group"
        >
          <div className="w-10 h-10 rounded-full bg-[#E8DED0] text-[#51483F] font-serif-display text-base font-medium flex items-center justify-center shrink-0 border border-[#C4A477]/40">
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

      {/* Share Primary CTA (Admins) */}
      {isAdmin && (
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
