import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X, Image as ImageIcon } from 'lucide-react';
import type { PublicCalendarDay } from '../types/calendar';

interface PhotoModalProps {
  day: PublicCalendarDay | null;
  availableDays: PublicCalendarDay[];
  babyName?: string;
  onClose: () => void;
  onNavigateDay: (day: PublicCalendarDay) => void;
}

function formatLongDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function PhotoModal({
  day,
  availableDays,
  babyName,
  onClose,
  onNavigateDay,
}: PhotoModalProps) {
  const [isUnwrapping, setIsUnwrapping] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (!day) return;
    setImgLoaded(false);
    setImgError(false);
    setIsUnwrapping(true);
    const t = window.setTimeout(() => setIsUnwrapping(false), 650);
    return () => window.clearTimeout(t);
  }, [day?.day_number]);

  useEffect(() => {
    if (!day) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreen) {
          setFullscreen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowLeft') {
        const idx = availableDays.findIndex((d) => d.day_number === day.day_number);
        if (idx > 0) onNavigateDay(availableDays[idx - 1]);
      } else if (e.key === 'ArrowRight') {
        const idx = availableDays.findIndex((d) => d.day_number === day.day_number);
        if (idx >= 0 && idx < availableDays.length - 1) onNavigateDay(availableDays[idx + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [day, fullscreen, availableDays, onClose, onNavigateDay]);

  if (!day) return null;

  const currentIdx = availableDays.findIndex((d) => d.day_number === day.day_number);
  const prevDay = currentIdx > 0 ? availableDays[currentIdx - 1] : null;
  const nextDay =
    currentIdx >= 0 && currentIdx < availableDays.length - 1 ? availableDays[currentIdx + 1] : null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#51483F]/65 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={`Day ${day.day_number} Memory`}
      >
        {/* Fullscreen Lightbox View */}
        {fullscreen && day.photo_url ? (
          <div
            className="fixed inset-0 z-60 bg-[#1B1714]/95 flex flex-col items-center justify-center p-4"
            onClick={(e) => {
              e.stopPropagation();
              setFullscreen(false);
            }}
          >
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label="Exit fullscreen photo"
              className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
            >
              <Minimize2 className="w-5 h-5" />
            </button>
            <img
              src={day.photo_url}
              alt={day.photo_title || `Day ${day.day_number} baby memory`}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[86vh] max-w-[94vw] object-contain rounded-lg shadow-2xl"
            />
            {(day.photo_title || day.caption) && (
              <p className="mt-4 font-handwritten text-2xl text-white/90 text-center">
                {day.photo_title || day.caption}
              </p>
            )}
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl bg-[#FAF8F3] border border-[#E8DED0] rounded-3xl shadow-2xl overflow-hidden my-auto"
          >
            {/* Door Unwrapping Animation Overlay */}
            <AnimatePresence>
              {isUnwrapping && (
                <motion.div
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#FAF8F3]"
                >
                  <motion.div
                    initial={{ scale: 0.85, rotateY: 0 }}
                    animate={{ scale: 1.05, rotateY: -75, opacity: 0 }}
                    transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                    className="w-40 h-52 rounded-2xl bg-white border border-[#C4A477] shadow-lg flex flex-col items-center justify-center"
                  >
                    <span className="font-serif-display text-5xl text-[#C4A477]">
                      {String(day.day_number).padStart(2, '0')}
                    </span>
                    <span className="mt-2 font-handwritten text-xl text-[#A98B68]">
                      Opening...
                    </span>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Top Modal Bar */}
            <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-[#E8DED0] bg-white/70">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-[#7B7065]">
                <span className="font-medium text-[#A98B68]">
                  Day {String(day.day_number).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatLongDate(day.scheduled_date)}</span>
              </div>

              <div className="flex items-center gap-1.5">
                {day.photo_url && !imgError && (
                  <button
                    type="button"
                    onClick={() => setFullscreen(true)}
                    aria-label="View photo in fullscreen"
                    className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#51483F] hover:bg-[#E8DED0]/50 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close memory modal"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#51483F] hover:bg-[#E8DED0]/50 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Polaroid Presentation Body */}
            <div className="p-5 sm:p-8">
              <div className="bg-white p-3.5 sm:p-5 pb-6 sm:pb-8 rounded-2xl border border-[#E8DED0] shadow-[0_14px_34px_-16px_rgba(81,72,63,0.22)]">
                <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#F4EFE6]">
                  {day.photo_url && !imgError ? (
                    <>
                      {!imgLoaded && (
                        <div className="absolute inset-0 bg-[#E8DED0]/40 animate-pulse" />
                      )}
                      <img
                        src={day.photo_url}
                        alt={day.photo_title || `Day ${day.day_number} photograph`}
                        referrerPolicy="no-referrer"
                        onLoad={() => setImgLoaded(true)}
                        onError={() => setImgError(true)}
                        onClick={() => setFullscreen(true)}
                        className={`w-full h-full object-cover cursor-zoom-in transition-opacity duration-300 ${
                          imgLoaded ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-[#7B7065] p-6 text-center">
                      <ImageIcon className="w-8 h-8 text-[#C4A477] mb-2" />
                      <p className="text-sm">Photograph unavailable</p>
                    </div>
                  )}
                </div>

                {/* Handwritten Polaroid Footnote */}
                <div className="mt-4 sm:mt-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 px-1">
                  <p className="font-handwritten text-2xl sm:text-3xl text-[#51483F]">
                    {day.photo_title || `Moment ${day.day_number}`}
                  </p>
                  <p className="font-handwritten text-lg text-[#A98B68]">
                    {day.caption || (babyName ? `${babyName}'s 1st Christmas` : 'December keepsake')}
                  </p>
                </div>
              </div>

              {/* Personalized Message */}
              {day.message && (
                <div className="mt-6 text-center max-w-lg mx-auto">
                  <p className="font-serif-display text-xl sm:text-2xl italic text-[#51483F] leading-relaxed">
                    &ldquo;{day.message}&rdquo;
                  </p>
                </div>
              )}

              {/* Previous / Next Navigation */}
              <div className="mt-7 pt-5 border-t border-[#E8DED0] flex items-center justify-between gap-4">
                <button
                  type="button"
                  disabled={!prevDay}
                  onClick={() => prevDay && onNavigateDay(prevDay)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 border border-[#E8DED0] bg-white text-[#51483F] hover:border-[#C4A477] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{prevDay ? `Day ${prevDay.day_number}` : 'Previous'}</span>
                </button>

                <span className="text-xs text-[#7B7065] tabular-nums">
                  {currentIdx >= 0 ? `${currentIdx + 1} of ${availableDays.length} unlocked` : ''}
                </span>

                <button
                  type="button"
                  disabled={!nextDay}
                  onClick={() => nextDay && onNavigateDay(nextDay)}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-2 border border-[#E8DED0] bg-white text-[#51483F] hover:border-[#C4A477] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                >
                  <span>{nextDay ? `Day ${nextDay.day_number}` : 'Next'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
