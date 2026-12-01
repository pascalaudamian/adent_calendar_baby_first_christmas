import React, { useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { loginAdmin, setAdminToken, setupInitialAdmin } from '../lib/api';
import { getSupabaseClient } from '../lib/supabase';
import { useToast } from './ToastContext';

interface LoginPageProps {
  needsSetup: boolean;
  supabaseConfigured: boolean;
  onAuthenticated: () => void;
  onBackToCalendar: () => void;
}

export function LoginPage({
  needsSetup,
  supabaseConfigured,
  onAuthenticated,
  onBackToCalendar,
}: LoginPageProps) {
  const { notify } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      const sb = getSupabaseClient();
      if (!sb) {
        setError(
          'Password reset emails require Supabase Auth configuration. Once signed in, you can change your password inside Parent Studio Settings.'
        );
        return;
      }
      setLoading(true);
      try {
        const { error: resetErr } = await sb.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/admin`,
        });
        if (resetErr) throw resetErr;
        notify('Password reset instructions sent to your email.', 'success');
        setMode('login');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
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
      if (needsSetup) {
        await setupInitialAdmin(trimmedEmail, password);
        notify('Parent Studio administrator account created.', 'success');
        onAuthenticated();
        return;
      }

      if (supabaseConfigured) {
        const sb = getSupabaseClient();
        if (sb) {
          const { data, error: sbErr } = await sb.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
          if (!sbErr && data.session?.access_token) {
            setAdminToken(data.session.access_token);
            notify('Signed in to Parent Studio.', 'success');
            onAuthenticated();
            return;
          }
          if (sbErr) throw sbErr;
        }
      }

      await loginAdmin(trimmedEmail, password);
      notify('Signed in to Parent Studio.', 'success');
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F3] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md">
        <button
          type="button"
          onClick={onBackToCalendar}
          className="mb-6 inline-flex items-center gap-2 text-sm text-[#7B7065] hover:text-[#51483F] transition-colors min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Advent Calendar</span>
        </button>

        <div className="bg-white border border-[#E8DED0] rounded-3xl p-7 sm:p-9 shadow-[0_18px_45px_-22px_rgba(81,72,63,0.2)]">
          <div className="w-11 h-11 rounded-2xl bg-[#FAF8F3] border border-[#E8DED0] flex items-center justify-center text-[#C4A477] mb-5">
            {needsSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>

          <p className="text-xs font-medium text-[#A98B68]">
            {needsSetup ? 'First-Time Setup' : 'Private Parent Studio'}
          </p>
          <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            {needsSetup
              ? 'Create Admin Account'
              : mode === 'reset'
              ? 'Reset Password'
              : 'Welcome Back'}
          </h1>
          <p className="mt-2 text-sm text-[#7B7065] leading-relaxed">
            {needsSetup
              ? 'Claim this calendar by setting your private administrator email and password. Public registration is disabled.'
              : mode === 'reset'
              ? 'Enter your administrator email address to receive password reset instructions.'
              : 'Sign in to upload baby photos, write daily messages, and configure your family calendar.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-medium text-[#51483F] mb-1.5">
                Email Address
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="parent@family.com"
                autoComplete="email"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
              />
            </div>

            {mode === 'login' && (
              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-[#51483F] mb-1.5"
                >
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'Minimum 8 characters' : 'Enter your password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                />
              </div>
            )}

            {needsSetup && mode === 'login' && (
              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-xs font-medium text-[#51483F] mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-confirm-password"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F] focus:outline-none focus:border-[#C4A477]"
                />
              </div>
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
                : mode === 'reset'
                ? 'Send Reset Link'
                : 'Sign In'}
            </button>
          </form>

          {!needsSetup && (
            <div className="mt-5 pt-4 border-t border-[#E8DED0] flex items-center justify-between text-xs text-[#7B7065]">
              <span>Protected route · No public sign-up</span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode((m) => (m === 'login' ? 'reset' : 'login'));
                }}
                className="text-[#A98B68] hover:text-[#51483F] font-medium transition-colors"
              >
                {mode === 'login' ? 'Forgot password?' : 'Back to sign in'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
