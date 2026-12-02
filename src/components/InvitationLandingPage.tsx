import { useEffect, useState } from 'react';
import { Gift, Sparkles, AlertCircle, ArrowRight } from 'lucide-react';
import { acceptInvitationToken, fetchInvitationPreview } from '../lib/api';
import type { InvitationPreviewResponse } from '../types/calendar';
import { useToast } from './ToastContext';

const ORNAMENT_IMAGE = '/src/assets/images/ornament_ribbon_detail_1796115385220.jpg';

interface InvitationLandingPageProps {
  token: string;
  onAccepted: (calendarId?: string) => Promise<void> | void;
  onNavigateLogin: () => void;
}

export function InvitationLandingPage({
  token,
  onAccepted,
  onNavigateLogin,
}: InvitationLandingPageProps) {
  const { notify } = useToast();
  const [preview, setPreview] = useState<InvitationPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchInvitationPreview(token)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) {
          setPreview({
            valid: false,
            reason: 'invalid',
            invited_name: '',
            calendar_title: '24 Little Moments',
            baby_name: '',
            calendar_year: 2026,
            expires_at: null,
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleAccept = async () => {
    setAccepting(true);
    try {
      const accepted = await acceptInvitationToken(token);
      notify('Invitation accepted. Welcome to the family calendar!', 'success');
      await onAccepted(accepted.calendarId);
    } catch (err) {
      notify((err as Error).message, 'error');
      const refreshed = await fetchInvitationPreview(token).catch(() => null);
      if (refreshed) setPreview(refreshed);
    } finally {
      setAccepting(false);
    }
  };

  const invalidReasonCopy: Record<InvitationPreviewResponse['reason'], string> = {
    valid: '',
    invalid: 'This private invitation link is not recognized. Please ask the parents for a fresh link.',
    expired: 'This invitation link has expired. Please ask the parents to resend a new invitation.',
    revoked: 'Access for this invitation link has been revoked by the calendar administrators.',
    exhausted: 'This invitation link has reached its maximum number of uses.',
  };

  return (
    <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center px-4 py-12">
      <div className="max-w-3xl w-full bg-white border border-[#E8DED0] rounded-3xl overflow-hidden shadow-[0_24px_60px_-28px_rgba(81,72,63,0.22)] grid grid-cols-1 md:grid-cols-12">
        <div className="md:col-span-5 bg-[#F4EFE6] relative min-h-[220px]">
          {!imgError ? (
            <img
              src={ORNAMENT_IMAGE}
              alt="Gold star Christmas ornament with silk ribbon"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8">
              <Gift className="w-10 h-10 text-[#C4A477]" />
            </div>
          )}
        </div>

        <div className="md:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <p className="text-xs font-medium tracking-wide text-[#A98B68]">
            24 Little Moments · December {preview?.calendar_year || 2026}
          </p>

          {loading ? (
            <div className="py-10 space-y-3">
              <div className="h-8 w-48 rounded-lg bg-[#FAF8F3] animate-pulse" />
              <div className="h-4 w-64 rounded-lg bg-[#FAF8F3] animate-pulse" />
            </div>
          ) : preview?.valid ? (
            <>
              <h1 className="mt-2 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
                You&apos;re Invited!
              </h1>
              <p className="mt-1.5 text-sm text-[#7B7065] leading-relaxed">
                A little Christmas magic is waiting for you.
              </p>

              <div className="mt-5 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] p-4 space-y-1">
                <p className="font-serif-display text-2xl text-[#51483F]">
                  {preview.calendar_title || '24 Little Moments'}
                </p>
                {preview.baby_name && (
                  <p className="font-handwritten text-2xl text-[#A98B68]">
                    {preview.baby_name}&apos;s First Christmas
                  </p>
                )}
                {preview.invited_name && (
                  <p className="pt-1 text-xs text-[#7B7065]">
                    Prepared especially for{' '}
                    <span className="font-medium text-[#51483F]">{preview.invited_name}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={accepting}
                onClick={handleAccept}
                className="mt-6 w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                <span>{accepting ? 'Opening Private Calendar...' : 'Accept Invitation'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-2 text-rose-700">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h1 className="font-serif-display text-3xl font-medium text-[#51483F]">
                  Invitation Unavailable
                </h1>
              </div>
              <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">
                {invalidReasonCopy[preview?.reason || 'invalid']}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onNavigateLogin}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
                >
                  Sign In Instead
                </button>
              </div>
            </>
          )}

          <div className="mt-6 pt-5 border-t border-[#E8DED0] flex items-center justify-between text-xs text-[#7B7065]">
            <span>Private family invitation</span>
            <button
              type="button"
              onClick={onNavigateLogin}
              className="text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
