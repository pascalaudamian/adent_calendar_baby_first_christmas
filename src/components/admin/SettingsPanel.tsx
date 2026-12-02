import React, { useEffect, useState } from 'react';
import { Eye, Check, MailPlus, UserCog, ArrowRight, Palette } from 'lucide-react';
import type { AccessMode, CalendarSettings } from '../../types/calendar';
import { updateAdminSettings } from '../../lib/api';
import { useToast } from '../ToastContext';

interface SettingsPanelProps {
  calendarId: string;
  settings: CalendarSettings;
  onSettingsSaved: (updated: CalendarSettings) => void;
  onOpenDesignThemes?: () => void;
  onOpenInvitations?: () => void;
  onOpenAccountSettings?: () => void;
}

const TIMEZONE_OPTIONS = [
  'Europe/Bucharest',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

function buildFormState(settings: CalendarSettings) {
  return {
    baby_name: settings.baby_name || '',
    calendar_title: settings.calendar_title || '24 Little Moments',
    calendar_year: settings.calendar_year || 2026,
    start_date: settings.start_date || '2026-12-01',
    end_date: settings.end_date || '2026-12-24',
    timezone: settings.timezone || 'Europe/Bucharest',
    total_days: settings.total_days || 24,
    hero_title: settings.hero_title || 'A Little Surprise Every Day',
    hero_subtitle:
      settings.hero_subtitle || '24 days. 24 little memories. One beautiful story.',
    countdown_visible: settings.countdown_visible,
    music_enabled: settings.music_enabled,
    snow_enabled: settings.snow_enabled,
    public_calendar_enabled: settings.public_calendar_enabled,
    access_mode: settings.access_mode as AccessMode,
    new_family_password: '',
  };
}

export function SettingsPanel({
  calendarId,
  settings,
  onSettingsSaved,
  onOpenDesignThemes,
  onOpenInvitations,
  onOpenAccountSettings,
}: SettingsPanelProps) {
  const { notify } = useToast();

  const [form, setForm] = useState(() => buildFormState(settings));
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(buildFormState(settings));
  }, [calendarId, settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      form.access_mode === 'password' &&
      !settings.has_family_password &&
      !form.new_family_password.trim()
    ) {
      notify('Please set a family passphrase before enabling password protection.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await updateAdminSettings(
        {
          baby_name: form.baby_name,
          calendar_title: form.calendar_title,
          calendar_year: Number(form.calendar_year),
          start_date: form.start_date,
          end_date: form.end_date,
          timezone: form.timezone,
          total_days: Number(form.total_days),
          hero_title: form.hero_title,
          hero_subtitle: form.hero_subtitle,
          countdown_visible: form.countdown_visible,
          music_enabled: form.music_enabled,
          snow_enabled: form.snow_enabled,
          public_calendar_enabled: form.public_calendar_enabled,
          access_mode: form.access_mode,
          new_family_password: form.new_family_password.trim() || undefined,
        },
        calendarId
      );
      setForm((prev) => ({ ...prev, new_family_password: '' }));
      onSettingsSaved(res.settings);
      notify('Calendar settings saved.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E8DED0]">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Calendar Settings & Privacy
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Personalize your baby&apos;s calendar, schedule timezone, and family privacy controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onOpenDesignThemes && (
            <button
              type="button"
              onClick={onOpenDesignThemes}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-xs font-medium flex items-center gap-2"
            >
              <Palette className="w-4 h-4" />
              <span>Design &amp; Themes</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-2"
          >
            <Eye className="w-4 h-4 text-[#A98B68]" />
            <span>{showPreview ? 'Hide Live Preview' : 'Preview Changes'}</span>
          </button>
        </div>
      </div>

      {/* Live Preview Panel before saving */}
      {showPreview && (
        <div className="bg-[#FAF8F3] border border-[#C4A477]/60 rounded-3xl p-6 sm:p-8">
          <p className="text-xs font-medium text-[#A98B68]">
            Hero Preview · December {form.calendar_year} · {form.timezone}
          </p>
          {form.baby_name && (
            <p className="mt-2 font-handwritten text-2xl text-[#A98B68]">
              For {form.baby_name}
            </p>
          )}
          <h2 className="mt-1 font-serif-display text-3xl sm:text-4xl text-[#51483F]">
            {form.hero_title}
          </h2>
          <p className="mt-2 text-sm text-[#7B7065]">{form.hero_subtitle}</p>
          <div className="mt-4 flex flex-wrap gap-3 text-xs text-[#7B7065]">
            <span>Countdown: {form.countdown_visible ? 'Visible' : 'Hidden'}</span>
            <span>·</span>
            <span>Music: {form.music_enabled ? 'Available' : 'Disabled'}</span>
            <span>·</span>
            <span>Snowfall: {form.snow_enabled ? 'On' : 'Off'}</span>
            <span>·</span>
            <span>Access: {form.access_mode}</span>
          </div>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* General & Identity */}
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-4">
          <h2 className="font-serif-display text-2xl text-[#51483F]">
            Calendar Identity & Schedule
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Baby&apos;s Name (Optional)
              </label>
              <input
                type="text"
                value={form.baby_name}
                onChange={(e) => setForm({ ...form, baby_name: e.target.value })}
                placeholder="e.g. Clara"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Calendar Title
              </label>
              <input
                type="text"
                value={form.calendar_title}
                onChange={(e) => setForm({ ...form, calendar_title: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Calendar Year
              </label>
              <input
                type="number"
                min={2020}
                max={2100}
                value={form.calendar_year}
                onChange={(e) => setForm({ ...form, calendar_year: Number(e.target.value) })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Timezone
              </label>
              <select
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Start Date
              </label>
              <input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                End Date
              </label>
              <input
                type="date"
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Number of Calendar Days
              </label>
              <input
                type="number"
                min={1}
                max={31}
                value={form.total_days}
                onChange={(e) => setForm({ ...form, total_days: Number(e.target.value) })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Hero Title
              </label>
              <input
                type="text"
                value={form.hero_title}
                onChange={(e) => setForm({ ...form, hero_title: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Hero Subtitle
              </label>
              <input
                type="text"
                value={form.hero_subtitle}
                onChange={(e) => setForm({ ...form, hero_subtitle: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>
          </div>
        </div>

        {/* Experience Toggles */}
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-4">
          <h2 className="font-serif-display text-2xl text-[#51483F]">
            Atmosphere & Visibility
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {[
              { key: 'countdown_visible', label: 'Show Christmas Countdown Timer' },
              { key: 'music_enabled', label: 'Enable Holiday Lullaby Toggle' },
              { key: 'snow_enabled', label: 'Enable Falling Snow Animation' },
              { key: 'public_calendar_enabled', label: 'Calendar Live for Visitors' },
            ].map((toggle) => (
              <label
                key={toggle.key}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] cursor-pointer min-h-[48px]"
              >
                <span className="text-base sm:text-sm text-[#51483F]">{toggle.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form[toggle.key as keyof typeof form])}
                  onChange={(e) =>
                    setForm({ ...form, [toggle.key]: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#C4A477]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Family Access & Privacy */}
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-serif-display text-2xl text-[#51483F]">
              Family Access & Privacy Mode
            </h2>
            <p className="text-xs text-[#7B7065] mt-1">
              Future photographs remain strictly inaccessible in all modes until their scheduled date arrives.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                id: 'invite' as AccessMode,
                title: 'Private Invitation Link (Recommended)',
                desc: 'Only guests with an active invitation link or approved family account can view the calendar.',
              },
              {
                id: 'password' as AccessMode,
                title: 'Family Passphrase + Invitations',
                desc: 'Guests may enter via a shared family passphrase or personal invitation link.',
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setForm({ ...form, access_mode: opt.id })}
                className={`p-4 rounded-xl border text-left transition-colors ${
                  form.access_mode === opt.id || (opt.id === 'invite' && form.access_mode === 'public')
                    ? 'bg-[#FAF8F3] border-[#C4A477]'
                    : 'bg-white border-[#E8DED0] hover:border-[#C4A477]/60'
                }`}
              >
                <p className="text-sm font-medium text-[#51483F]">{opt.title}</p>
                <p className="mt-1 text-xs text-[#7B7065] leading-snug">{opt.desc}</p>
              </button>
            ))}
          </div>

          {form.access_mode === 'password' && (
            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                {settings.has_family_password
                  ? 'Update Family Passphrase (leave blank to keep existing)'
                  : 'Set Family Passphrase'}
              </label>
              <input
                type="password"
                value={form.new_family_password}
                onChange={(e) => setForm({ ...form, new_family_password: e.target.value })}
                placeholder="Enter shared family passphrase"
                className="w-full max-w-md min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </form>

      {/* Dedicated Workspace Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[#A98B68]">
              <MailPlus className="w-4 h-4" />
              <span className="text-xs font-medium">Private Sharing</span>
            </div>
            <h2 className="mt-1 font-serif-display text-2xl text-[#51483F]">
              Family Invitations
            </h2>
            <p className="mt-1 text-xs text-[#7B7065] leading-relaxed">
              Generate personal invitation links, share via WhatsApp or Email, set expirations, and revoke access anytime.
            </p>
          </div>
          {onOpenInvitations && (
            <button
              type="button"
              onClick={onOpenInvitations}
              className="self-start min-h-[40px] px-4 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-2"
            >
              <span>Manage Invitations</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#A98B68]" />
            </button>
          )}
        </div>

        <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[#A98B68]">
              <UserCog className="w-4 h-4" />
              <span className="text-xs font-medium">Security & Profile</span>
            </div>
            <h2 className="mt-1 font-serif-display text-2xl text-[#51483F]">
              Account Settings
            </h2>
            <p className="mt-1 text-xs text-[#7B7065] leading-relaxed">
              Update your name, email address, or administrator password and inspect your active session status.
            </p>
          </div>
          {onOpenAccountSettings && (
            <button
              type="button"
              onClick={onOpenAccountSettings}
              className="self-start min-h-[40px] px-4 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-2"
            >
              <span>Open Account Settings</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#A98B68]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
