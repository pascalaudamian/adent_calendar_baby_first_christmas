import React, { useEffect, useState } from 'react';
import { Check, KeyRound, ShieldCheck, LogOut } from 'lucide-react';
import {
  fetchAccountDetails,
  resetAdminPassword,
  updateAccountProfile,
} from '../../lib/api';
import type { UserProfile } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface AccountSettingsPanelProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

export function AccountSettingsPanel({
  user,
  onUserUpdated,
  onLogout,
}: AccountSettingsPanelProps) {
  const { notify } = useToast();
  const [fullName, setFullName] = useState(user.full_name || '');
  const [email, setEmail] = useState(user.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const [sessionInfo, setSessionInfo] = useState<{
    cookieProtected: boolean;
    csrfProtected: boolean;
    timezone: string;
  } | null>(null);

  useEffect(() => {
    setFullName(user.full_name || '');
    setEmail(user.email || '');
  }, [user.full_name, user.email]);

  useEffect(() => {
    fetchAccountDetails()
      .then((res) => {
        setSessionInfo(res.sessionInfo);
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await updateAccountProfile({
        full_name: fullName.trim(),
        email: email.trim(),
      });
      onUserUpdated(res.user);
      notify('Account profile updated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      notify('New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setUpdatingPw(true);
    try {
      await resetAdminPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify('Password updated successfully.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-5 border-b border-[#E8DED0] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#A98B68]">Profile &amp; Security</p>
          <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Account Settings
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Manage your personal details, password, role permissions, and active session.
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-xs font-medium text-[#7B7065] hover:text-rose-700 flex items-center gap-2 self-start sm:self-auto"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>

      {/* Role & Active Session Card */}
      <div className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#A98B68]" />
          <h2 className="font-serif-display text-2xl text-[#51483F]">
            Role &amp; Session Security
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-[#FAF8F3] border border-[#E8DED0] p-3.5">
            <p className="text-[#7B7065]">Assigned Role</p>
            <p className="mt-1 text-sm font-medium text-[#51483F] capitalize">
              {user.role.replace('_', ' ')}
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF8F3] border border-[#E8DED0] p-3.5">
            <p className="text-[#7B7065]">Session Transport</p>
            <p className="mt-1 text-sm font-medium text-[#51483F]">
              {sessionInfo?.cookieProtected ? 'HTTP-Only Secure Cookie' : 'Verified Session'}
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF8F3] border border-[#E8DED0] p-3.5">
            <p className="text-[#7B7065]">Calendar Timezone</p>
            <p className="mt-1 text-sm font-medium text-[#51483F]">
              {sessionInfo?.timezone || 'Europe/Bucharest'}
            </p>
          </div>
        </div>
      </div>

      {/* Profile Update Form */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-4"
      >
        <h2 className="font-serif-display text-2xl text-[#51483F]">Personal Details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Full Name
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Email Address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="min-h-[44px] px-5 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Check className="w-4 h-4" />
          <span>{savingProfile ? 'Saving...' : 'Save Account Details'}</span>
        </button>
      </form>

      {/* Password Update Form */}
      <form
        onSubmit={handleChangePassword}
        className="bg-white border border-[#E8DED0] rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#A98B68]" />
          <h2 className="font-serif-display text-2xl text-[#51483F]">Change Password</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            autoComplete="current-password"
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (8+ chars)"
            autoComplete="new-password"
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            autoComplete="new-password"
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
          />
        </div>

        <button
          type="submit"
          disabled={updatingPw || !currentPassword || !newPassword}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] disabled:opacity-50"
        >
          {updatingPw ? 'Updating Password...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}
