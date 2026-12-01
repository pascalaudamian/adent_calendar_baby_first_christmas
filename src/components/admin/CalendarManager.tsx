import { useState } from 'react';
import { Edit3, Trash2, Image as ImageIcon } from 'lucide-react';
import type { CalendarDayAdmin, DayStatus } from '../../types/calendar';

interface CalendarManagerProps {
  days: CalendarDayAdmin[];
  onEditDay: (day: CalendarDayAdmin) => void;
  onDeleteDay: (day: CalendarDayAdmin) => Promise<void>;
}

const STATUS_FILTERS: Array<{ id: 'all' | DayStatus; label: string }> = [
  { id: 'all', label: 'All 24' },
  { id: 'published', label: 'Published' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'draft', label: 'Draft' },
  { id: 'empty', label: 'Empty' },
];

function statusLabelColor(status: DayStatus): string {
  if (status === 'published') return 'text-emerald-700';
  if (status === 'scheduled') return 'text-[#A98B68]';
  if (status === 'draft') return 'text-amber-700';
  return 'text-[#7B7065]';
}

export function CalendarManager({ days, onEditDay, onDeleteDay }: CalendarManagerProps) {
  const [filter, setFilter] = useState<'all' | DayStatus>('all');
  const [deletingDay, setDeletingDay] = useState<number | null>(null);

  const filtered = filter === 'all' ? days : days.filter((d) => d.status === filter);

  const handleDelete = async (day: CalendarDayAdmin) => {
    setDeletingDay(day.day_number);
    try {
      await onDeleteDay(day);
    } finally {
      setDeletingDay(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#E8DED0]">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Manage Calendar
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Select any December door to upload a photo, write a note, or schedule publication.
          </p>
        </div>

        {/* Segmented status filter */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E8DED0]/45 rounded-xl self-start">
          {STATUS_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-[#51483F] shadow-xs'
                  : 'text-[#7B7065] hover:text-[#51483F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-10 text-center">
          <p className="font-serif-display text-2xl text-[#51483F]">No days match this filter</p>
          <p className="mt-1 text-sm text-[#7B7065]">
            Switch back to All 24 to view every door in your calendar.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {filtered.map((day) => {
            const hasContent = Boolean(day.storage_path || day.message.trim());
            return (
              <div
                key={day.day_number}
                className="bg-white border border-[#E8DED0] rounded-2xl p-3 sm:p-4 flex flex-col justify-between gap-3 sm:gap-4 hover:border-[#C4A477] transition-colors"
              >
                <div>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="font-serif-display text-xl sm:text-2xl font-medium text-[#51483F] tabular-nums">
                      Day {String(day.day_number).padStart(2, '0')}
                    </span>
                    <span className={`text-[11px] sm:text-xs font-medium capitalize ${statusLabelColor(day.status)}`}>
                      {day.status}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-[#7B7065] tabular-nums mt-0.5">
                    {day.scheduled_date}
                  </p>

                  {/* Thumbnail */}
                  <div className="mt-2.5 sm:mt-3 aspect-[4/3] rounded-xl overflow-hidden bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center">
                    {day.thumbnail_url || day.photo_url ? (
                      <img
                        src={day.thumbnail_url || day.photo_url || ''}
                        alt={day.photo_title || `Day ${day.day_number}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center text-[#7B7065]/60 p-2 text-center">
                        <ImageIcon className="w-5 h-5 mb-1" />
                        <span className="text-[11px]">No photo</span>
                      </div>
                    )}
                  </div>

                  {/* Message preview */}
                  <p className="mt-2.5 sm:mt-3 text-xs text-[#7B7065] line-clamp-2 min-h-[2rem]">
                    {day.message.trim() || day.photo_title.trim() || 'No message added yet.'}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5 sm:gap-2 pt-2 border-t border-[#E8DED0]">
                  <button
                    type="button"
                    onClick={() => onEditDay(day)}
                    className="flex-1 min-h-[42px] px-2.5 sm:px-3 py-2 rounded-xl bg-[#FAF8F3] hover:bg-[#E8DED0]/50 border border-[#E8DED0] text-xs font-medium text-[#51483F] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#A98B68]" />
                    <span>Edit</span>
                  </button>

                  {hasContent && (
                    <button
                      type="button"
                      disabled={deletingDay === day.day_number}
                      onClick={() => handleDelete(day)}
                      aria-label={`Delete content for Day ${day.day_number}`}
                      className="min-h-[42px] min-w-[42px] px-2 py-2 rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-[#7B7065] hover:text-rose-700 flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
