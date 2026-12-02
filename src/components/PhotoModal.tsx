import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X, Image as ImageIcon } from 'lucide-react';
import type { PublicCalendarDay } from '../types/calendar';
import { ResponsivePicture } from './ResponsivePicture';
import { preloadImageCandidate } from '../lib/responsiveImage';
import { useOverlayBack } from '../lib/overlayHistory';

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

  const touchStartRef = useRef<{ x: number; y: number; multi: boolean } | null>(null);
  const wasOpenRef = useRef(false);

  // Priority 1 Mobile Back Navigation Stack:
  // Fullscreen closes before Modal; Modal closes before Page Back navigation.
  useOverlayBack('photo-modal', Boolean(day), onClose);
  useOverlayBack('photo-fullscreen', Boolean(day && fullscreen), () => setFullscreen(false));

  useEffect(() => {
    if (!day) {
      wasOpenRef.current = false;
      setFullscreen(false);
      return;
    }
    setImgLoaded(false);
    setImgError(false);

    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setIsUnwrapping(true);
      const t = window.setTimeout(() => setIsUnwrapping(false), 540);
      return () => window.clearTimeout(t);
    }

    setIsUnwrapping(false);
  }, [day?.day_number]);

  const currentIdx = day ? availableDays.findIndex((d) => d.day_number === day.day_number) : -1;
  const prevDay = currentIdx > 0 ? availableDays[currentIdx - 1] : null;
  const nextDay =
    currentIdx >= 0 && currentIdx < availableDays.length - 1 ? availableDays[currentIdx + 1] : null;

  // Preload only immediate adjacent days cleanly for instant prev/next swiping
  useEffect(() => {
    if (!day) return;
    if (prevDay?.photo_url || prevDay?.variants) {
      preloadImageCandidate(prevDay.variants, prevDay.photo_url, prevDay.thumbnail_url, 'modal');
    }
    if (nextDay?.photo_url || nextDay?.variants) {
      preloadImageCandidate(nextDay.variants, nextDay.photo_url, nextDay.thumbnail_url, 'modal');
    }
  }, [day, prevDay, nextDay]);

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
        if (prevDay) onNavigateDay(prevDay);
      } else if (e.key === 'ArrowRight') {
        if (nextDay) onNavigateDay(nextDay);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [day, fullscreen, prevDay, nextDay, onClose, onNavigateDay]);

  if (!day) return null;

  const hasPhoto = Boolean(day.photo_url || day.thumbnail_url || day.variants);
  const lightweightPreview =
    day.variants?.thumb_320?.webp_url ||
    day.variants?.thumb_320?.fallback_url ||
    day.thumbnail_url ||
    null;

  const naturalAspectStyle: React.CSSProperties | undefined =
    day.image_width && day.image_height
      ? {
          aspectRatio: `${day.image_width} / ${day.image_height}`,
        }
      : undefined;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      touchStartRef.current = { x: 0, y: 0, multi: true };
      return;
    }
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      multi: false,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.multi || e.changedTouches.length !== 1) return;

    const endX = e.changedTouches[0].clientX;
    const endY = e.changedTouches[0].clientY;
    const dx = endX - start.x;
    const dy = endY - start.y;

    // Distinguish intentional horizontal swipe from vertical scroll
    if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    if (dx > 0 && prevDay) {
      onNavigateDay(prevDay);
    } else if (dx < 0 && nextDay) {
      onNavigateDay(nextDay);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#51483F]/65 backdrop-blur-sm p-0 sm:p-6"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={`Day ${day.day_number} Memory`}
      >
        {/* Fullscreen Lightbox View */}
        {fullscreen && hasPhoto ? (
          <div
            className="fixed inset-0 z-[60] h-[100dvh] w-screen bg-[#1B1714]/95 flex flex-col items-center justify-center p-4 pb-safe"
            onClick={(e) => {
              e.stopPropagation();
              setFullscreen(false);
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFullscreen(false);
              }}
              aria-label="Exit fullscreen photo"
              className="absolute top-4 right-4 z-10 min-h-[48px] min-w-[48px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
            >
              <Minimize2 className="w-5 h-5" />
            </button>

            <div
              className="relative flex items-center justify-center max-h-[82dvh] max-w-[96vw]"
              onClick={(e) => e.stopPropagation()}
            >
              <ResponsivePicture
                key={`fs-${day.day_number}`}
                variants={day.variants}
                photoUrl={day.photo_url}
                thumbnailUrl={day.thumbnail_url}
                context="fullscreen"
                alt={day.photo_title || `Day ${day.day_number} baby memory`}
                imgClassName="max-h-[82dvh] max-w-[96vw] w-auto h-auto object-contain rounded-lg shadow-2xl"
              />
            </div>

            {(day.photo_title || day.caption) && (
              <p className="mt-4 font-handwritten text-2xl text-white/90 text-center px-4">
                {day.photo_title || day.caption}
              </p>
            )}
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="relative w-full max-w-3xl max-h-[94dvh] sm:max-h-[90dvh] flex flex-col bg-[#FAF8F3] border-t sm:border border-[#E8DED0] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
          >
            {/* Mobile Sheet Grab Indicator */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white/75 shrink-0">
              <span className="w-10 h-1 rounded-full bg-[#E8DED0]" aria-hidden="true" />
            </div>

            {/* Door Unwrapping Animation Overlay */}
            <AnimatePresence>
              {isUnwrapping && (
                <motion.div
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.32 }}
                  className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#FAF8F3]"
                >
                  <motion.div
                    initial={{ scale: 0.85, rotateY: 0 }}
                    animate={{ scale: 1.05, rotateY: -75, opacity: 0 }}
                    transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                    className="w-36 h-48 sm:w-40 sm:h-52 rounded-2xl bg-white border border-[#C4A477] shadow-lg flex flex-col items-center justify-center"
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

            {/* Sticky Modal Header */}
            <div className="flex items-center justify-between px-4 sm:px-7 py-3 sm:py-4 border-b border-[#E8DED0] bg-white/75 shrink-0">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-[#7B7065]">
                <span className="font-medium text-[#A98B68]">
                  Day {String(day.day_number).padStart(2, '0')}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatLongDate(day.scheduled_date)}</span>
              </div>

              <div className="flex items-center gap-1">
                {hasPhoto && !imgError && (
                  <button
                    type="button"
                    onClick={() => setFullscreen(true)}
                    aria-label="View photo in fullscreen"
                    className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#51483F] hover:bg-[#E8DED0]/50 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close memory modal"
                  className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#51483F] hover:bg-[#E8DED0]/50 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Polaroid & Message Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-7">
              <div className="bg-white p-3 sm:p-5 pb-5 sm:pb-7 rounded-2xl border border-[#E8DED0] shadow-[0_14px_34px_-16px_rgba(81,72,63,0.22)]">
                {/* Adaptive Frame: preserves exact natural aspect ratio without cropping portrait or landscape */}
                <div
                  style={naturalAspectStyle}
                  className="relative w-full max-h-[54dvh] sm:max-h-[58dvh] min-h-[220px] rounded-xl overflow-hidden bg-[#F4EFE6] flex items-center justify-center mx-auto"
                >
                  {hasPhoto && !imgError ? (
                    <>
                      {/* Immediate lightweight preview while high-res adaptive variant loads */}
                      {lightweightPreview && !imgLoaded && (
                        <img
                          src={lightweightPreview}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-contain blur-md scale-[1.02] opacity-85"
                        />
                      )}
                      {!imgLoaded && (
                        <div className="absolute inset-0 bg-[#E8DED0]/25 animate-pulse pointer-events-none" />
                      )}
                      <ResponsivePicture
                        key={`modal-${day.day_number}`}
                        variants={day.variants}
                        photoUrl={day.photo_url}
                        thumbnailUrl={day.thumbnail_url}
                        context="modal"
                        alt={day.photo_title || `Day ${day.day_number} photograph`}
                        onLoad={() => setImgLoaded(true)}
                        onError={() => setImgError(true)}
                        onClick={() => setFullscreen(true)}
                        className="relative z-10 w-full h-full flex items-center justify-center"
                        imgClassName={`max-h-[54dvh] sm:max-h-[58dvh] w-auto h-auto max-w-full object-contain cursor-zoom-in transition-opacity duration-300 ${
                          imgLoaded ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </>
                  ) : (
                    <div className="w-full h-full min-h-[220px] flex flex-col items-center justify-center text-[#7B7065] p-6 text-center">
                      <ImageIcon className="w-8 h-8 text-[#C4A477] mb-2" />
                      <p className="text-sm">Photograph unavailable</p>
                    </div>
                  )}
                </div>

                {/* Handwritten Polaroid Footnote */}
                <div className="mt-3.5 sm:mt-5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-0.5 sm:gap-2 px-1">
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
                <div className="mt-5 sm:mt-6 text-center max-w-lg mx-auto px-1">
                  <p className="font-serif-display text-xl sm:text-2xl italic text-[#51483F] leading-relaxed">
                    &ldquo;{day.message}&rdquo;
                  </p>
                </div>
              )}
            </div>

            {/* Sticky Thumb-Zone Footer Navigation */}
            <div className="px-4 sm:px-8 py-3.5 border-t border-[#E8DED0] bg-[#FAF8F3] flex items-center justify-between gap-3 shrink-0 pb-safe sm:pb-4">
              <button
                type="button"
                disabled={!prevDay}
                onClick={() => prevDay && onNavigateDay(prevDay)}
                className="min-h-[46px] px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-1.5 border border-[#E8DED0] bg-white text-[#51483F] hover:border-[#C4A477] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{prevDay ? `Day ${prevDay.day_number}` : 'Prev'}</span>
              </button>

              <span className="text-xs text-[#7B7065] tabular-nums text-center">
                {currentIdx >= 0 ? `${currentIdx + 1} / ${availableDays.length}` : ''}
              </span>

              <button
                type="button"
                disabled={!nextDay}
                onClick={() => nextDay && onNavigateDay(nextDay)}
                className="min-h-[46px] px-4 py-2 rounded-xl text-sm font-medium flex items-center gap-1.5 border border-[#E8DED0] bg-white text-[#51483F] hover:border-[#C4A477] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
              >
                <span>{nextDay ? `Day ${nextDay.day_number}` : 'Next'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
