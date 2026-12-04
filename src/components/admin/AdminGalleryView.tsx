import { useState } from 'react';
import { Trash2, Edit3, Images, Maximize2, X } from 'lucide-react';
import type { CalendarDayAdmin } from '../../types/calendar';
import { ResponsivePicture } from '../ResponsivePicture';
import { useOverlayBack } from '../../lib/overlayHistory';

interface AdminGalleryViewProps {
  days: CalendarDayAdmin[];
  onEditDay: (day: CalendarDayAdmin) => void;
  onDeletePhoto: (day: CalendarDayAdmin) => Promise<void>;
  onGoToUpload: () => void;
}

export function AdminGalleryView({
  days,
  onEditDay,
  onDeletePhoto,
  onGoToUpload,
}: AdminGalleryViewProps) {
  const [lightboxDay, setLightboxDay] = useState<CalendarDayAdmin | null>(null);
  useOverlayBack('admin-gallery-lightbox', Boolean(lightboxDay), () => setLightboxDay(null));

  const photos = days.filter((d) =>
    Boolean(d.storage_path && (d.thumbnail_url || d.photo_url || d.variants))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E8DED0]">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Uploaded Photo Vault
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            All {photos.length} stored photographs across Draft, Scheduled, and Published doors.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToUpload}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors self-start sm:self-auto"
        >
          Upload More
        </button>
      </div>

      {photos.length === 0 ? (
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-10 text-center max-w-lg mx-auto">
          <Images className="w-8 h-8 text-[#C4A477] mx-auto mb-3" />
          <h2 className="font-serif-display text-2xl text-[#51483F]">No photographs uploaded yet</h2>
          <p className="mt-1.5 text-sm text-[#7B7065]">
            Upload your baby&apos;s photographs and assign them to any of the 24 days of December.
          </p>
          <button
            type="button"
            onClick={onGoToUpload}
            className="mt-5 min-h-[44px] px-5 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
          >
            Go to Upload Photos
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {photos.map((day) => (
            <div
              key={day.day_number}
              className="bg-white border border-[#E8DED0] rounded-2xl p-3.5 flex flex-col justify-between"
            >
              <div>
                <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-[#FAF8F3] group">
                  <ResponsivePicture
                    variants={day.variants}
                    photoUrl={day.photo_url}
                    thumbnailUrl={day.thumbnail_url}
                    context="grid"
                    loading="lazy"
                    alt={day.photo_title || `Day ${day.day_number}`}
                    className="block w-full h-full"
                    imgClassName="w-full h-full object-cover"
                  />
                  {(day.photo_url || day.variants) && (
                    <button
                      type="button"
                      onClick={() => setLightboxDay(day)}
                      aria-label={`Preview Day ${day.day_number} photograph`}
                      className="absolute top-2.5 right-2.5 min-h-[38px] min-w-[38px] rounded-lg bg-white/90 text-[#51483F] flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow-xs"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="mt-3 px-1">
                  <div className="flex items-center justify-between text-xs text-[#7B7065]">
                    <span className="font-medium text-[#A98B68]">
                      Day {String(day.day_number).padStart(2, '0')} · {day.scheduled_date}
                    </span>
                    <span className="capitalize">{day.status}</span>
                  </div>
                  <p className="mt-1 font-serif-display text-xl text-[#51483F] truncate">
                    {day.photo_title || 'Untitled memory'}
                  </p>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#E8DED0] flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onEditDay(day)}
                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center justify-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#A98B68]" />
                  <span>Edit / Replace</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePhoto(day)}
                  aria-label={`Delete photo from Day ${day.day_number}`}
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-[#7B7065] hover:text-rose-700 flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {lightboxDay && (
        <div
          className="fixed inset-0 z-50 bg-[#1B1714]/92 flex items-center justify-center p-4 pb-safe"
          onClick={() => setLightboxDay(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Day ${lightboxDay.day_number} full size preview`}
        >
          <button
            type="button"
            onClick={() => setLightboxDay(null)}
            aria-label="Close full size preview"
            className="absolute top-4 right-4 min-h-[48px] min-w-[48px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <div onClick={(e) => e.stopPropagation()} className="max-h-[88dvh] max-w-[94vw]">
            <ResponsivePicture
              variants={lightboxDay.variants}
              photoUrl={lightboxDay.photo_url}
              thumbnailUrl={lightboxDay.thumbnail_url}
              context="fullscreen"
              alt={lightboxDay.photo_title || `Day ${lightboxDay.day_number} full size preview`}
              imgClassName="max-h-[88dvh] max-w-[94vw] w-auto h-auto object-contain rounded-xl shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
