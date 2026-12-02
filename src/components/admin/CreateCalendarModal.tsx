import React, { useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import type { CalendarSettings, CalendarThemeConfig, ThemeId } from '../../types/calendar';
import { createCalendar } from '../../lib/api';
import { useToast } from '../ToastContext';
import { ThemeGalleryGrid } from './ThemeGalleryGrid';

interface CreateCalendarModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (result: { calendar: CalendarSettings; theme: CalendarThemeConfig }) => void;
}

export function CreateCalendarModal({
  open,
  onClose,
  onCreated,
}: CreateCalendarModalProps) {
  const { notify } = useToast();
  const [calendarTitle, setCalendarTitle] = useState('');
  const [babyName, setBabyName] = useState('');
  const [calendarYear, setCalendarYear] = useState(2026);
  const [startDate, setStartDate] = useState('2026-12-01');
  const [totalDays, setTotalDays] = useState(24);
  const [timezone, setTimezone] = useState('Europe/Bucharest');
  const [selectedThemeId, setSelectedThemeId] = useState<ThemeId>('elegant-christmas');
  const [creating, setCreating] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calendarTitle.trim()) {
      notify('Please enter a title for your new Advent Calendar.', 'error');
      return;
    }

    setCreating(true);
    try {
      const res = await createCalendar({
        calendar_title: calendarTitle.trim(),
        baby_name: babyName.trim(),
        calendar_year: Number(calendarYear),
        start_date: startDate,
        total_days: Number(totalDays),
        timezone,
        theme_id: selectedThemeId,
      });
      notify(`Created "${res.calendar.calendar_title}".`, 'success');
      setCalendarTitle('');
      setBabyName('');
      onCreated(res);
      onClose();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white border border-[#E8DED0] rounded-3xl shadow-2xl overflow-hidden my-6 flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-[#E8DED0] flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="text-xs font-medium text-[#A98B68]">Multi-Calendar Studio</p>
            <h2 className="mt-0.5 font-serif-display text-3xl font-medium text-[#51483F]">
              Create New Advent Calendar
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl text-[#7B7065] hover:text-[#51483F] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Calendar Title *
              </label>
              <input
                type="text"
                value={calendarTitle}
                onChange={(e) => setCalendarTitle(e.target.value)}
                placeholder="e.g. Leo's Winter Memories"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Child / Family Name (Optional)
              </label>
              <input
                type="text"
                value={babyName}
                onChange={(e) => setBabyName(e.target.value)}
                placeholder="e.g. Leo"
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
                value={calendarYear}
                onChange={(e) => setCalendarYear(Number(e.target.value))}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Start Date &amp; Days
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-xs text-[#51483F]"
                />
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={totalDays}
                  onChange={(e) => setTotalDays(Number(e.target.value))}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-xs text-[#51483F] tabular-nums"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#51483F] mb-1.5">
                Timezone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
              >
                <option value="Europe/Bucharest">Europe/Bucharest</option>
                <option value="Europe/London">Europe/London</option>
                <option value="Europe/Paris">Europe/Paris</option>
                <option value="Europe/Berlin">Europe/Berlin</option>
                <option value="America/New_York">America/New_York</option>
                <option value="America/Los_Angeles">America/Los_Angeles</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="font-serif-display text-2xl text-[#51483F]">
                Choose Initial Calendar Theme
              </h3>
              <p className="text-xs text-[#7B7065]">
                Every calendar keeps its own theme, background, and styling independently.
              </p>
            </div>
            <ThemeGalleryGrid
              selectedThemeId={selectedThemeId}
              onSelectTheme={setSelectedThemeId}
              compact
            />
          </div>

          <div className="pt-4 border-t border-[#E8DED0] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E8DED0] text-sm font-medium text-[#7B7065] hover:text-[#51483F]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium flex items-center gap-2 disabled:opacity-60"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>{creating ? 'Creating Calendar...' : 'Create Calendar'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
