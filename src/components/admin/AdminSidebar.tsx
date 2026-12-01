import {
  LayoutDashboard,
  CalendarDays,
  Upload,
  Images,
  MessageSquareHeart,
  Settings,
  LogOut,
  ExternalLink,
  X,
} from 'lucide-react';

export type AdminTab =
  | 'dashboard'
  | 'calendar'
  | 'upload'
  | 'gallery'
  | 'messages'
  | 'settings';

interface AdminSidebarProps {
  activeTab: AdminTab;
  userEmail: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectTab: (tab: AdminTab) => void;
  onViewPublic: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'calendar', label: 'Manage Calendar', icon: CalendarDays },
  { id: 'upload', label: 'Upload Photos', icon: Upload },
  { id: 'gallery', label: 'Photo Gallery', icon: Images },
  { id: 'messages', label: 'Messages', icon: MessageSquareHeart },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AdminSidebar({
  activeTab,
  userEmail,
  mobileOpen,
  onCloseMobile,
  onSelectTab,
  onViewPublic,
  onLogout,
}: AdminSidebarProps) {
  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#E8DED0] w-64">
      <div className="p-6 border-b border-[#E8DED0] flex items-center justify-between">
        <div>
          <p className="font-serif-display text-xl font-medium text-[#51483F] leading-tight">
            24 Little Moments
          </p>
          <p className="mt-0.5 text-xs text-[#7B7065] truncate max-w-[175px]">
            {userEmail || 'Parent Studio'}
          </p>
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

      <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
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
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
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

      <div className="p-3.5 border-t border-[#E8DED0] space-y-1">
        <button
          type="button"
          onClick={onViewPublic}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium text-[#A98B68] hover:bg-[#FAF8F3] flex items-center gap-3 transition-colors whitespace-nowrap"
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>View Public Calendar</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium text-[#7B7065] hover:text-rose-700 hover:bg-rose-50/70 flex items-center gap-3 transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {/* Mobile slide-over drawer */}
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
