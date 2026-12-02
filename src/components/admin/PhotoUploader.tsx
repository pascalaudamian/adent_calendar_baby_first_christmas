import React, { useRef, useState } from 'react';
import { Upload, X, CheckCircle2, AlertCircle, Image as ImageIcon } from 'lucide-react';
import type { CalendarDayAdmin, DayStatus } from '../../types/calendar';
import { uploadAdminDayPhoto } from '../../lib/api';
import { useToast } from '../ToastContext';

interface QueuedUpload {
  id: string;
  file: File;
  previewUrl: string;
  previewError?: boolean;
  dayNumber: number;
  photoTitle: string;
  caption: string;
  message: string;
  progress: number;
  state: 'queued' | 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

interface PhotoUploaderProps {
  days: CalendarDayAdmin[];
  onUploaded: () => Promise<void>;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/gif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/tiff',
  'image/tif',
]);
const ACCEPTED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.heic',
  '.heif',
  '.gif',
  '.bmp',
  '.tif',
  '.tiff',
]);
const INPUT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif,image/bmp,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.gif,.bmp,.tif,.tiff';

function isAcceptedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime && ACCEPTED_MIME_TYPES.has(mime)) return true;
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = file.name.slice(dotIdx).toLowerCase();
    if (ACCEPTED_EXTENSIONS.has(ext)) return true;
  }
  return false;
}

function getFileExtensionLabel(file: File): string {
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx !== -1) {
    return file.name.slice(dotIdx + 1).toUpperCase();
  }
  return 'IMAGE';
}

export function PhotoUploader({ days, onUploaded }: PhotoUploaderProps) {
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [targetStatus, setTargetStatus] = useState<DayStatus>('scheduled');
  const [dragActive, setDragActive] = useState(false);
  const [isUploadingAll, setIsUploadingAll] = useState(false);

  const enqueueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const emptyDayNumbers = days
      .filter((d) => !d.storage_path)
      .map((d) => d.day_number);

    const usedInQueue = new Set(queue.map((q) => q.dayNumber));
    const availablePool = [
      ...emptyDayNumbers.filter((n) => !usedInQueue.has(n)),
      ...days.map((d) => d.day_number).filter((n) => !usedInQueue.has(n)),
    ];

    const added: QueuedUpload[] = [];
    let rejectedCount = 0;

    Array.from(fileList).forEach((file) => {
      if (!isAcceptedImageFile(file) || file.size > MAX_UPLOAD_BYTES) {
        rejectedCount++;
        return;
      }
      const nextDay =
        availablePool.find((n) => !added.some((a) => a.dayNumber === n)) ||
        ((queue.length + added.length) % days.length) + 1;

      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        previewError: false,
        dayNumber: nextDay,
        photoTitle: '',
        caption: '',
        message: '',
        progress: 0,
        state: 'queued',
      });
    });

    if (rejectedCount > 0) {
      notify(
        `${rejectedCount} file(s) skipped. Supported formats up to 20 MB: JPG, PNG, WEBP, HEIC, AVIF, GIF, BMP, TIFF.`,
        'error'
      );
    }

    if (added.length > 0) {
      setQueue((prev) => [...prev, ...added]);
    }
  };

  const updateItem = (id: string, patch: Partial<QueuedUpload>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleUploadAll = async () => {
    const pending = queue.filter((q) => q.state === 'queued' || q.state === 'error');
    if (pending.length === 0) return;

    setIsUploadingAll(true);
    let successCount = 0;

    for (const item of pending) {
      updateItem(item.id, { state: 'uploading', progress: 5, errorMessage: undefined });
      try {
        await uploadAdminDayPhoto(
          item.dayNumber,
          item.file,
          {
            photo_title: item.photoTitle || undefined,
            caption: item.caption || undefined,
            message: item.message || undefined,
            status: targetStatus,
            allowDuplicate: true,
          },
          (pct) => updateItem(item.id, { progress: pct })
        );
        updateItem(item.id, { state: 'done', progress: 100 });
        successCount++;
      } catch (err) {
        updateItem(item.id, {
          state: 'error',
          errorMessage: (err as Error).message,
        });
      }
    }

    await onUploaded();
    setIsUploadingAll(false);

    if (successCount > 0) {
      notify(`Uploaded and generated responsive variants for ${successCount} photograph(s).`, 'success');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E8DED0]">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Upload Photos
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Upload one or multiple baby photographs, preserve originals, and generate responsive mobile/tablet/desktop variants automatically.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="bulk-target-status" className="text-xs font-medium text-[#7B7065]">
            Assign as:
          </label>
          <select
            id="bulk-target-status"
            value={targetStatus}
            onChange={(e) => setTargetStatus(e.target.value as DayStatus)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-[#E8DED0] text-xs font-medium text-[#51483F]"
          >
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="published">Published</option>
          </select>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          enqueueFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`cursor-pointer rounded-3xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors ${
          dragActive
            ? 'border-[#C4A477] bg-[#C4A477]/10'
            : 'border-[#E8DED0] bg-white hover:border-[#C4A477]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={INPUT_ACCEPT}
          onChange={(e) => {
            enqueueFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <div className="w-12 h-12 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center mx-auto text-[#C4A477]">
          <Upload className="w-5 h-5" />
        </div>
        <h2 className="mt-4 font-serif-display text-2xl text-[#51483F]">
          Drop photographs here or browse device
        </h2>
        <p className="mt-1.5 text-sm text-[#7B7065]">
          Supports JPG, PNG, WEBP, HEIC/HEIF, AVIF, GIF, BMP, and TIFF up to 20 MB per photo.
        </p>
      </div>

      {/* Bulk Mapping Queue */}
      {queue.length > 0 && (
        <div className="bg-white border border-[#E8DED0] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E8DED0] flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-[#51483F] tabular-nums">
              {queue.length} photo(s) mapped for upload
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={isUploadingAll}
                onClick={() => {
                  queue.forEach((q) => URL.revokeObjectURL(q.previewUrl));
                  setQueue([]);
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#E8DED0] text-xs font-medium text-[#7B7065] hover:text-[#51483F] disabled:opacity-50"
              >
                Clear Queue
              </button>
              <button
                type="button"
                disabled={
                  isUploadingAll ||
                  queue.every((q) => q.state === 'done')
                }
                onClick={handleUploadAll}
                className="min-h-[40px] px-5 py-1.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-xs font-medium transition-colors disabled:opacity-50"
              >
                {isUploadingAll ? 'Uploading...' : 'Confirm & Upload All'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#E8DED0]">
            {queue.map((item, idx) => (
              <div key={item.id} className="p-4 sm:p-5 flex flex-col md:flex-row gap-4">
                <div className="w-full md:w-32 aspect-[4/3] rounded-xl overflow-hidden bg-[#FAF8F3] border border-[#E8DED0] shrink-0 flex items-center justify-center">
                  {item.previewError ? (
                    <div className="p-2 text-center">
                      <ImageIcon className="w-5 h-5 text-[#A98B68] mx-auto mb-1" />
                      <span className="inline-block px-2 py-0.5 rounded-full bg-white border border-[#E8DED0] text-[10px] font-semibold tracking-wider text-[#51483F]">
                        {getFileExtensionLabel(item.file)}
                      </span>
                      <p className="mt-1 text-[10px] text-[#7B7065]">
                        Ready to convert
                      </p>
                    </div>
                  ) : (
                    <img
                      src={item.previewUrl}
                      alt={`Queued photo ${idx + 1}`}
                      onError={() => updateItem(item.id, { previewError: true })}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start">
                  <div>
                    <label className="block text-[11px] font-medium text-[#7B7065] mb-1">
                      Photo {idx + 1} → Calendar Day
                    </label>
                    <select
                      value={item.dayNumber}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { dayNumber: Number(e.target.value) })}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-xs font-medium text-[#51483F]"
                    >
                      {days.map((d) => (
                        <option key={d.day_number} value={d.day_number}>
                          Day {d.day_number} ({d.scheduled_date})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#7B7065] mb-1">
                      Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={item.photoTitle}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { photoTitle: e.target.value })}
                      placeholder="Cozy morning"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-xs text-[#51483F]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#7B7065] mb-1">
                      Message (Optional)
                    </label>
                    <input
                      type="text"
                      value={item.message}
                      disabled={item.state === 'uploading' || item.state === 'done'}
                      onChange={(e) => updateItem(item.id, { message: e.target.value })}
                      placeholder="We love you..."
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-xs text-[#51483F]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:pt-5">
                    {item.state === 'done' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Uploaded
                      </span>
                    ) : item.state === 'error' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-rose-700">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span className="truncate max-w-[160px]">{item.errorMessage}</span>
                      </span>
                    ) : item.state === 'uploading' ? (
                      <div className="flex-1">
                        <div className="h-1.5 rounded-full bg-[#FAF8F3] overflow-hidden">
                          <div
                            className="h-full bg-[#C4A477] transition-all"
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-[#7B7065] mt-1 tabular-nums">
                          {item.progress}%
                        </p>
                      </div>
                    ) : (
                      <span className="text-xs text-[#7B7065]">
                        {(item.file.size / 1024 / 1024).toFixed(1)} MB
                      </span>
                    )}

                    {item.state !== 'uploading' && (
                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        aria-label="Remove from upload queue"
                        className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-[#7B7065] hover:text-rose-700"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
