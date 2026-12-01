import React, { useState } from 'react';
import { Lock, ArrowRight } from 'lucide-react';
import type { AccessMode } from '../types/calendar';

const ORNAMENT_IMAGE = '/src/assets/images/ornament_ribbon_detail_1796115385220.jpg';

interface FamilyAccessGateProps {
  calendarTitle: string;
  babyName: string;
  accessMode: AccessMode;
  publicEnabled: boolean;
  accessReason?: string;
  onUnlockPassword: (password: string) => Promise<void>;
  onGoToLogin: () => void;
  onGoToSignUp: () => void;
}

export function FamilyAccessGate({
  calendarTitle,
  babyName,
  accessMode,
  publicEnabled,
  accessReason,
  onUnlockPassword,
  onGoToLogin,
  onGoToSignUp,
}: FamilyAccessGateProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter your family passphrase.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onUnlockPassword(password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-3xl w-full bg-white border border-[#E8DED0] rounded-3xl overflow-hidden shadow-[0_24px_60px_-28px_rgba(81,72,63,0.22)] grid grid-cols-1 md:grid-cols-12">
        <div className="md:col-span-5 bg-[#F4EFE6] relative min-h-[200px]">
          {!imgError ? (
            <img
              src={ORNAMENT_IMAGE}
              alt="Gold star Christmas ornament with silk ribbon"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6">
              <Lock className="w-8 h-8 text-[#C4A477]" />
            </div>
          )}
        </div>

        <div className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide text-[#A98B68]">
            Private Family Keepsake
          </p>
          <h1 className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            {calendarTitle || '24 Little Moments'}
          </h1>
          {babyName && (
            <p className="mt-1 font-handwritten text-2xl text-[#A98B68]">
              {babyName}&apos;s First Christmas
            </p>
          )}

          {!publicEnabled ? (
            <p className="mt-4 text-sm text-[#7B7065] leading-relaxed">
              This private advent calendar is currently paused by the parents while new memories are being prepared.
            </p>
          ) : accessMode === 'invite' ? (
            <div className="mt-4 space-y-4">
              <p className="text-sm text-[#7B7065] leading-relaxed">
                {accessReason === 'revoked'
                  ? 'Your previous invitation session is no longer active. Please open a valid invitation link from the parents or sign in.'
                  : 'This calendar is private and shared by invitation link only. Open the personal link sent by the parents, or sign in with your family account.'}
              </p>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="button"
                  onClick={onGoToLogin}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onGoToSignUp}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-sm font-medium text-[#51483F] transition-colors"
                >
                  Create Family Account
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <p className="text-sm text-[#7B7065] leading-relaxed">
                Enter the family passphrase to unwrap today&apos;s photograph and message.
              </p>

              <div>
                <label htmlFor="family-passphrase" className="block text-xs font-medium text-[#51483F] mb-1.5">
                  Family Passphrase
                </label>
                <input
                  id="family-passphrase"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter passphrase"
                  autoComplete="current-password"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                />
              </div>

              {error && (
                <p className="text-xs text-rose-700" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <span>{submitting ? 'Unlocking...' : 'Open Family Calendar'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-[#E8DED0] flex items-center justify-between text-xs text-[#7B7065]">
            <span>Private · Never indexed</span>
            <button
              type="button"
              onClick={onGoToLogin}
              className="text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
            >
              Account Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
