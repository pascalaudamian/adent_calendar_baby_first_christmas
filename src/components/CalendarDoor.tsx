import { Lock, Check } from 'lucide-react';
import type { PublicCalendarDay } from '../types/calendar';

interface CalendarDoorProps {
  day: PublicCalendarDay;
  isOpenedLocally: boolean;
  onSelect: (day: PublicCalendarDay) => void;
}

function DoorMotif({ dayNumber, active }: { dayNumber: number; active: boolean }) {
  const variant = dayNumber % 4;
  const strokeClass = active ? 'text-[#C4A477]' : 'text-[#A98B68]/45';

  if (variant === 0) {
    // Four-point Christmas star
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className={strokeClass} aria-hidden="true">
        <path
          d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (variant === 1) {
    // Minimalist ornament bauble
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className={strokeClass} aria-hidden="true">
        <circle cx="12" cy="14" r="6.5" stroke="currentColor" strokeWidth="1.4" />
        <path d="M10 7.5H14M12 3V7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (variant === 2) {
    // Delicate snowflake crystal
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className={strokeClass} aria-hidden="true">
        <path
          d="M12 3V21M4.2 7.5L19.8 16.5M19.8 7.5L4.2 16.5"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  // Ribbon bow
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className={strokeClass} aria-hidden="true">
      <path
        d="M12 12C9 8.5 5 8 5 11C5 14 9 13.5 12 12ZM12 12C15 8.5 19 8 19 11C19 14 15 13.5 12 12ZM12 12L9 19M12 12L15 19"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[monthIdx] || 'Dec'} ${day}`;
}

export function CalendarDoor({ day, isOpenedLocally, onSelect }: CalendarDoorProps) {
  const isLockedFuture = !day.is_unlocked;
  const isToday = day.is_today;
  const isAvailable = day.is_available;

  // Subtle ribbon line accent on alternate doors
  const hasVerticalRibbon = day.day_number % 2 === 1;

  return (
    <button
      type="button"
      onClick={() => onSelect(day)}
      aria-disabled={isLockedFuture}
      aria-label={
        isLockedFuture
          ? `Day ${day.day_number}, opens on ${formatShortDate(day.scheduled_date)}`
          : isAvailable
          ? `Open Day ${day.day_number} memory`
          : `Day ${day.day_number}, waiting for today's surprise`
      }
      className={`group relative flex flex-col justify-between p-3 sm:p-4 rounded-2xl min-h-[108px] sm:min-h-[148px] text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4A477] ${
        isLockedFuture
          ? 'bg-[#E8DED0]/40 border border-[#E8DED0] text-[#7B7065]/75 cursor-not-allowed'
          : isToday && isAvailable
          ? 'bg-white border border-[#C4A477] today-door-glow hover:-translate-y-1 active:scale-[0.97] cursor-pointer'
          : isAvailable
          ? 'bg-white border border-[#E8DED0] hover:border-[#C4A477] hover:-translate-y-1 hover:shadow-[0_12px_28px_-14px_rgba(81,72,63,0.22)] active:scale-[0.97] cursor-pointer'
          : 'bg-[#FAF8F3] border border-dashed border-[#C4A477]/50 hover:border-[#C4A477] active:scale-[0.97] cursor-pointer'
      }`}
    >
      {/* Delicate champagne ribbon hairline */}
      {!isLockedFuture && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute opacity-35 ${
            hasVerticalRibbon
              ? 'inset-y-0 left-1/2 w-px bg-gradient-to-b from-transparent via-[#C4A477]/45 to-transparent'
              : 'inset-x-0 top-1/2 h-px bg-gradient-to-r from-transparent via-[#C4A477]/45 to-transparent'
          }`}
        />
      )}

      {/* Top row: Motif + Lock/Opened status */}
      <div className="relative z-10 flex items-center justify-between w-full">
        <DoorMotif dayNumber={day.day_number} active={!isLockedFuture} />

        {isLockedFuture ? (
          <Lock className="w-3.5 h-3.5 text-[#A98B68]/60 shrink-0" />
        ) : isOpenedLocally && isAvailable ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A98B68]">
            <Check className="w-3 h-3" />
            <span className="hidden sm:inline">Opened</span>
          </span>
        ) : isToday ? (
          <span className="text-[11px] font-medium text-[#A98B68]">Today</span>
        ) : null}
      </div>

      {/* Center / Bottom: Oversized Editorial Number & Date */}
      <div className="relative z-10 mt-2.5 sm:mt-3 flex items-end justify-between gap-1.5 sm:gap-2">
        <div>
          <span
            className={`font-serif-display text-[1.75rem] sm:text-4xl font-medium leading-none tabular-nums ${
              isLockedFuture
                ? 'text-[#7B7065]/65'
                : 'text-[#51483F] group-hover:text-[#A98B68] transition-colors'
            }`}
          >
            {String(day.day_number).padStart(2, '0')}
          </span>
          <p className="mt-1 text-[11px] text-[#7B7065] whitespace-nowrap">
            {formatShortDate(day.scheduled_date)}
          </p>
        </div>

        {/* Tiny thumbnail peek if opened previously and thumbnail exists */}
        {!isLockedFuture &&
          isAvailable &&
          isOpenedLocally &&
          (day.variants?.thumb_320?.fallback_url || day.thumbnail_url) && (
            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg overflow-hidden border border-[#E8DED0] shrink-0 bg-[#FAF8F3]">
              <img
                src={
                  day.variants?.thumb_320?.webp_url ||
                  day.variants?.thumb_320?.fallback_url ||
                  day.thumbnail_url ||
                  ''
                }
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          )}
      </div>
    </button>
  );
}
