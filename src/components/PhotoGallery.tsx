import { useState } from 'react';
import { ArrowUpDown, Image as ImageIcon } from 'lucide-react';
import type { PublicCalendarDay } from '../types/calendar';
import { ResponsivePicture } from './ResponsivePicture';

interface PhotoGalleryProps {
  days: PublicCalendarDay[];
  babyName?: string;
  loading: boolean;
  onOpenMemory: (day: PublicCalendarDay) => void;
  onBackToCalendar: () => void;
}

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function PhotoGallery({
  days,
  babyName,
  loading,
  onOpenMemory,
  onBackToCalendar,
}: PhotoGalleryProps) {
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const unlockedMemories = days
    .filter((d) => d.is_available && (d.photo_url || d.thumbnail_url || d.variants))
    .sort((a, b) =>
      sortOrder === 'asc'
        ? a.scheduled_date.localeCompare(b.scheduled_date)
        : b.scheduled_date.localeCompare(a.scheduled_date)
    );

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E8DED0]">
        <div>
          <p className="text-xs sm:text-sm text-[#A98B68] font-medium">
            {babyName ? `${babyName}'s Keepsake Wall` : 'Memory Wall'}
          </p>
          <h1 className="mt-1 font-serif-display text-4xl sm:text-5xl font-medium text-[#51483F]">
            Our Little Memories
          </h1>
          <p className="mt-2 text-sm text-[#7B7065] max-w-xl">
            Every photograph unlocked so far this December, preserved in chronological order.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((s) => (s === 'asc' ? 'desc' : 'asc'))}
          className="self-start sm:self-auto min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowUpDown className="w-3.5 h-3.5 text-[#A98B68]" />
          <span>{sortOrder === 'asc' ? 'Oldest to Newest' : 'Newest First'}</span>
        </button>
      </div>

      {loading ? (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className="aspect-[4/4.6] rounded-2xl bg-[#E8DED0]/40 animate-pulse"
            />
          ))}
        </div>
      ) : unlockedMemories.length === 0 ? (
        <div className="mt-12 bg-white border border-[#E8DED0] rounded-3xl p-8 sm:p-14 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center mx-auto text-[#C4A477]">
            <ImageIcon className="w-5 h-5" />
          </div>
          <h2 className="mt-4 font-serif-display text-2xl sm:text-3xl text-[#51483F]">
            The first memory is waiting
          </h2>
          <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">
            As each December morning arrives and its door is unwrapped, photographs and notes will appear here automatically.
          </p>
          <button
            type="button"
            onClick={onBackToCalendar}
            className="mt-6 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
          >
            Return to Calendar
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {unlockedMemories.map((memory) => (
            <article
              key={memory.day_number}
              onClick={() => onOpenMemory(memory)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenMemory(memory);
                }
              }}
              tabIndex={0}
              role="button"
              className="group cursor-pointer bg-white p-3.5 sm:p-4 pb-6 rounded-2xl border border-[#E8DED0] hover:border-[#C4A477] shadow-[0_8px_24px_-14px_rgba(81,72,63,0.18)] hover:-translate-y-1 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4A477]"
            >
              <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#F4EFE6]">
                <ResponsivePicture
                  variants={memory.variants}
                  photoUrl={memory.photo_url}
                  thumbnailUrl={memory.thumbnail_url}
                  context="grid"
                  loading="lazy"
                  alt={memory.photo_title || `Day ${memory.day_number} memory`}
                  className="block w-full h-full"
                  imgClassName="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              </div>

              <div className="mt-4 px-1">
                <div className="flex items-center gap-2 text-xs text-[#A98B68]">
                  <span>Day {String(memory.day_number).padStart(2, '0')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateLabel(memory.scheduled_date)}</span>
                </div>
                <h3 className="mt-1 font-handwritten text-2xl text-[#51483F] leading-snug">
                  {memory.photo_title || `Memory ${memory.day_number}`}
                </h3>
                {memory.message && (
                  <p className="mt-1.5 text-sm text-[#7B7065] line-clamp-2 leading-relaxed">
                    {memory.message}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
