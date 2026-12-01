import { Upload, CalendarDays, Settings, ArrowRight } from 'lucide-react';
import type { CalendarDayAdmin, CalendarSettings, DashboardStats } from '../../types/calendar';
import type { AdminTab } from './AdminSidebar';

interface AdminDashboardProps {
  stats: DashboardStats;
  settings: CalendarSettings;
  days: CalendarDayAdmin[];
  serverToday: string;
  onNavigateTab: (tab: AdminTab) => void;
  onEditDay: (day: CalendarDayAdmin) => void;
}

export function AdminDashboard({
  stats,
  settings,
  days,
  serverToday,
  onNavigateTab,
  onEditDay,
}: AdminDashboardProps) {
  const metrics = [
    { label: 'Total Calendar Days', value: stats.totalDays },
    { label: 'Uploaded Photographs', value: stats.uploadedPhotos },
    { label: 'Published Days', value: stats.publishedDays },
    { label: 'Scheduled Days', value: stats.scheduledDays },
    { label: 'Empty Days', value: stats.emptyDays },
  ];

  const todayDay = days.find((d) => d.scheduled_date === serverToday);
  const nextEmptyDay = days.find((d) => d.status === 'empty');

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E8DED0]">
        <div>
          <p className="text-xs font-medium text-[#A98B68]">
            {settings.calendar_title} · {settings.calendar_year}
          </p>
          <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Parent Studio Overview
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Server date: {serverToday} · Timezone: {settings.timezone} · Storage:{' '}
            {stats.storageBackend === 'supabase' ? 'Supabase Cloud' : 'Local Persistent Vault'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('upload')}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Photos</span>
        </button>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {metrics.map((m, idx) => (
          <div
            key={m.label}
            className={`bg-white border border-[#E8DED0] rounded-2xl p-4 sm:p-5 ${
              idx === metrics.length - 1 ? 'col-span-2 sm:col-span-1' : ''
            }`}
          >
            <p className="text-xs text-[#7B7065]">{m.label}</p>
            <p className="mt-2 font-serif-display text-3xl font-medium text-[#51483F] tabular-nums">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Completion Progress */}
      <div className="bg-white border border-[#E8DED0] rounded-2xl p-6">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div>
            <h2 className="font-serif-display text-2xl font-medium text-[#51483F]">
              Calendar Completion Progress
            </h2>
            <p className="text-xs text-[#7B7065] mt-0.5">
              Published and scheduled days ready for December
            </p>
          </div>
          <span className="font-serif-display text-3xl font-medium text-[#A98B68] tabular-nums">
            {stats.completionPercent}%
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#FAF8F3] border border-[#E8DED0] overflow-hidden">
          <div
            className="h-full bg-[#C4A477] transition-all duration-300"
            style={{ width: `${stats.completionPercent}%` }}
          />
        </div>
      </div>

      {/* Actionable Shortcuts */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => (todayDay ? onEditDay(todayDay) : onNavigateTab('calendar'))}
          className="bg-white border border-[#E8DED0] hover:border-[#C4A477] rounded-2xl p-5 text-left transition-colors group"
        >
          <div className="flex items-center justify-between text-xs text-[#A98B68]">
            <span>Today&apos;s Door</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </div>
          <p className="mt-2 font-serif-display text-2xl text-[#51483F]">
            {todayDay ? `Day ${todayDay.day_number}` : 'Manage Schedule'}
          </p>
          <p className="mt-1 text-xs text-[#7B7065]">
            {todayDay
              ? `Status: ${todayDay.status} · Click to edit photo & message`
              : 'Review all 24 December dates'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => (nextEmptyDay ? onEditDay(nextEmptyDay) : onNavigateTab('upload'))}
          className="bg-white border border-[#E8DED0] hover:border-[#C4A477] rounded-2xl p-5 text-left transition-colors group"
        >
          <div className="flex items-center justify-between text-xs text-[#A98B68]">
            <span>Next Up</span>
            <CalendarDays className="w-4 h-4" />
          </div>
          <p className="mt-2 font-serif-display text-2xl text-[#51483F]">
            {nextEmptyDay ? `Prepare Day ${nextEmptyDay.day_number}` : 'All 24 Days Started'}
          </p>
          <p className="mt-1 text-xs text-[#7B7065]">
            {nextEmptyDay
              ? `Scheduled for ${nextEmptyDay.scheduled_date}`
              : 'Every day has content or photos assigned'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('settings')}
          className="bg-white border border-[#E8DED0] hover:border-[#C4A477] rounded-2xl p-5 text-left transition-colors group"
        >
          <div className="flex items-center justify-between text-xs text-[#A98B68]">
            <span>Privacy & Access</span>
            <Settings className="w-4 h-4" />
          </div>
          <p className="mt-2 font-serif-display text-2xl text-[#51483F] capitalize">
            {settings.access_mode === 'public'
              ? 'Public Calendar'
              : settings.access_mode === 'password'
              ? 'Password Protected'
              : 'Invite Link Only'}
          </p>
          <p className="mt-1 text-xs text-[#7B7065]">
            Configure baby name, invites, and atmosphere
          </p>
        </button>
      </div>
    </div>
  );
}
