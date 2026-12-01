import { Lock, ShieldAlert, ArrowRight } from 'lucide-react';

interface AccessDeniedPageProps {
  variant: 'calendar' | 'admin';
  reason?: string;
  isAuthenticated?: boolean;
  onNavigateLogin: () => void;
  onNavigateSignUp?: () => void;
  onBackToCalendar?: () => void;
}

export function AccessDeniedPage({
  variant,
  reason,
  isAuthenticated,
  onNavigateLogin,
  onNavigateSignUp,
  onBackToCalendar,
}: AccessDeniedPageProps) {
  const isAdminDenied = variant === 'admin';

  return (
    <div className="min-h-[82vh] bg-[#FAF8F3] flex items-center justify-center px-4 py-12">
      <div className="max-w-lg w-full bg-white border border-[#E8DED0] rounded-3xl p-8 sm:p-10 text-center shadow-[0_20px_50px_-26px_rgba(81,72,63,0.2)]">
        <div className="w-12 h-12 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center text-[#C4A477] mx-auto mb-5">
          {isAdminDenied ? <ShieldAlert className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>

        <p className="text-xs font-medium text-[#A98B68]">
          {isAdminDenied ? 'Restricted Studio Area' : 'Private Family Keepsake'}
        </p>

        <h1 className="mt-1.5 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
          {isAdminDenied ? 'Administrator Access Required' : 'Private Calendar'}
        </h1>

        <p className="mt-3 text-sm text-[#7B7065] leading-relaxed">
          {isAdminDenied
            ? 'Your current account has family member permissions and cannot open the Parent Studio management dashboard.'
            : reason === 'revoked'
            ? 'Your previous invitation session is no longer active. Please request a new invitation link from the parents.'
            : '24 Little Moments is shared privately by invitation only. Please open your personal invitation link or sign in with an authorized family account.'}
        </p>

        <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
          {isAdminDenied && onBackToCalendar ? (
            <button
              type="button"
              onClick={onBackToCalendar}
              className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
            >
              <span>Go to Advent Calendar</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onNavigateLogin}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
              >
                {isAuthenticated ? 'Switch Account' : 'Sign In'}
              </button>
              {onNavigateSignUp && !isAuthenticated && (
                <button
                  type="button"
                  onClick={onNavigateSignUp}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-sm font-medium text-[#51483F] transition-colors"
                >
                  Create Family Account
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
