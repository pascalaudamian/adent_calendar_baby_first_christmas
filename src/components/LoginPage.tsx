import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck, KeyRound } from 'lucide-react';
import { loginAdmin, setupInitialAdmin, syncSupabaseSessionCookie } from '../lib/api';
import { ensureSupabaseClient } from '../lib/supabase';
import type { UserProfile } from '../types/calendar';
import { useToast } from './ToastContext';

export type AuthPageMode = 'login' | 'forgot' | 'reset';

interface LoginPageProps {
  mode?: AuthPageMode;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  onAuthenticated: (user?: UserProfile) => Promise<void> | void;
  onNavigateSignUp: () => void;
  onNavigateMode: (mode: AuthPageMode) => void;
  onBackHome: () => void;
}

export function LoginPage({
  mode: initialMode = 'login',
  needsSetup,
  supabaseConfigured,
  onAuthenticated,
  onNavigateSignUp,
  onNavigateMode,
  onBackHome,
}: LoginPageProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<AuthPageMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setResetSent(false);
  }, [initialMode]);

  const switchMode = (next: AuthPageMode) => {
    setMode(next);
    setError(null);
    setResetSent(false);
    onNavigateMode(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'forgot') {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setError('Please enter a valid email address.');
        return;
      }
      setLoading(true);
      try {
        const sb = await ensureSupabaseClient();
        if (!sb) {
          throw new Error(
            'Password reset emails require Supabase Auth configuration. Signed-in users can update their password in Account Settings.'
          );
        }
        const { error: resetErr } = await sb.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (resetErr) throw resetErr;
        setResetSent(true);
        notify('Password reset instructions sent to your email.', 'success');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        const sb = await ensureSupabaseClient();
        if (!sb) {
          throw new Error('Password recovery requires Supabase Auth configuration.');
        }
        const { error: updErr } = await sb.auth.updateUser({ password });
        if (updErr) throw updErr;
        notify('Your password has been updated. Please sign in.', 'success');
        switchMode('login');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!password || password.length < (needsSetup ? 8 : 1)) {
      setError(
        needsSetup
          ? 'Please choose a password with at least 8 characters.'
          : 'Please enter your password.'
      );
      return;
    }

    if (needsSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const sb = await ensureSupabaseClient();

      if (needsSetup) {
        const res = await setupInitialAdmin(trimmedEmail, password, fullName);
        if (sb) {
          await sb.auth.signInWithPassword({ email: trimmedEmail, password }).catch(() => null);
        }
        notify('Administrator studio account created.', 'success');
        await onAuthenticated(res.user);
        return;
      }

      if (supabaseConfigured && sb) {
        const { data, error: sbErr } = await sb.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (!sbErr && data.session?.access_token) {
          const synced = await syncSupabaseSessionCookie(data.session.access_token, rememberMe);
          notify('Signed in successfully.', 'success');
          await onAuthenticated(synced.user);
          return;
        }
        if (sbErr && !sbErr.message.toLowerCase().includes('invalid login')) {
          throw sbErr;
        }
      }

      const res = await loginAdmin(trimmedEmail, password, rememberMe);
      notify('Signed in successfully.', 'success');
      await onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F3] flex flex-col justify-center items-center px-4 py-10 relative overflow-hidden">
      {/* Subtle decorative corner flourishes */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-56 bg-gradient-to-b from-[#E8DED0]/35 to-transparent"
      />

      <div className="w-full max-w-md relative z-10">
        <button
          type="button"
          onClick={onBackHome}
          className="mb-6 inline-flex items-center gap-2 text-sm text-[#7B7065] hover:text-[#51483F] transition-colors min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to 24 Little Moments</span>
        </button>

        <div className="bg-white border border-[#E8DED0] rounded-3xl p-7 sm:p-9 shadow-[0_18px_45px_-22px_rgba(81,72,63,0.18)]">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div className="w-11 h-11 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center text-[#C4A477]">
              {needsSetup ? (
                <ShieldCheck className="w-5 h-5" />
              ) : mode === 'forgot' || mode === 'reset' ? (
                <KeyRound className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <span className="font-serif-display text-lg text-[#A98B68]">
              24 Little Moments
            </span>
          </div>

          <h1 className="font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            {needsSetup
              ? 'Create Admin Account'
              : mode === 'forgot'
              ? 'Reset Password'
              : mode === 'reset'
              ? 'Choose New Password'
              : 'Welcome Back'}
          </h1>
          <p className="mt-1.5 text-sm text-[#7B7065] leading-relaxed">
            {needsSetup
              ? 'Claim this Advent Calendar by setting your private administrator account.'
              : mode === 'forgot'
              ? 'Enter your email address and we will send password reset instructions.'
              : mode === 'reset'
              ? 'Enter a new secure password for your account.'
              : 'Your little memories are waiting.'}
          </p>

          {resetSent ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] p-4 text-sm text-[#51483F] leading-relaxed">
                Check your inbox for a link to reset your password. Once complete, return here to sign in.
              </div>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors"
              >
                Return to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {needsSetup && (
                <div>
                  <label htmlFor="admin-full-name" className="block text-xs font-medium text-[#51483F] mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="admin-full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Elena Popescu"
                    autoComplete="name"
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                  />
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-[#51483F] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@family.com"
                    autoComplete="email"
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                  />
                </div>
              )}

              {(mode === 'login' || mode === 'reset') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="login-password" className="block text-xs font-medium text-[#51483F]">
                      {mode === 'reset' ? 'New Password' : 'Password'}
                    </label>
                    {mode === 'login' && !needsSetup && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={needsSetup || mode === 'reset' ? 'Minimum 8 characters' : 'Enter your password'}
                      autoComplete={needsSetup || mode === 'reset' ? 'new-password' : 'current-password'}
                      className="w-full min-h-[44px] pl-4 pr-11 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center text-[#7B7065] hover:text-[#51483F]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {(needsSetup || mode === 'reset') && (
                <div>
                  <label
                    htmlFor="login-confirm-password"
                    className="block text-xs font-medium text-[#51483F] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="login-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                  />
                </div>
              )}

              {mode === 'login' && !needsSetup && (
                <label className="flex items-center gap-2.5 text-xs text-[#7B7065] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 accent-[#C4A477] rounded"
                  />
                  <span>Remember me on this device</span>
                </label>
              )}

              {error && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Please wait...'
                  : needsSetup
                  ? 'Claim Admin Studio'
                  : mode === 'forgot'
                  ? 'Send Reset Link'
                  : mode === 'reset'
                  ? 'Save New Password'
                  : 'Sign In'}
              </button>
            </form>
          )}

          {!needsSetup && (
            <div className="mt-6 pt-5 border-t border-[#E8DED0] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7B7065]">
              {mode === 'login' ? (
                <>
                  <span>New family member?</span>
                  <button
                    type="button"
                    onClick={onNavigateSignUp}
                    className="text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
                  >
                    Create Your Family Account
                  </button>
                </>
              ) : (
                <>
                  <span>Remembered your password?</span>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
                  >
                    Back to Sign In
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
