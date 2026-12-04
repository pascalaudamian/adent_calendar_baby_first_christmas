import React, { useEffect, useState } from 'react';
import {
  Link2,
  Copy,
  Check,
  Mail,
  MessageCircle,
  Ban,
  RefreshCw,
} from 'lucide-react';
import {
  createFamilyInvitation,
  fetchFamilyInvitations,
  resendFamilyInvitation,
  revokeFamilyInvitation,
} from '../../lib/api';
import type { FamilyInvitationRecord, InvitationStatus } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface FamilyInvitationsManagerProps {
  calendarId: string;
  calendarTitle: string;
  babyName: string;
  onChanged?: () => void;
}

function statusTextClass(status: InvitationStatus): string {
  if (status === 'accepted') return 'text-emerald-700';
  if (status === 'pending') return 'text-[#A98B68]';
  if (status === 'expired') return 'text-amber-700';
  return 'text-rose-700';
}

export function FamilyInvitationsManager({
  calendarId,
  calendarTitle,
  babyName,
  onChanged,
}: FamilyInvitationsManagerProps) {
  const { notify, confirm } = useToast();
  const [invitations, setInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [invitedName, setInvitedName] = useState('');
  const [invitedEmail, setInvitedEmail] = useState('');
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [maxUses, setMaxUses] = useState<number>(10);
  const [creating, setCreating] = useState(false);

  const [latestUrl, setLatestUrl] = useState<string | null>(null);
  const [latestRecipient, setLatestRecipient] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState<'all' | InvitationStatus>('all');

  const loadInvitations = async () => {
    setLoading(true);
    try {
      const res = await fetchFamilyInvitations(calendarId);
      setInvitations(res.invitations);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInvitations();
  }, [calendarId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCopied(false);
    try {
      const res = await createFamilyInvitation(
        {
          invited_name: invitedName.trim() || 'Family & Friends',
          invited_email: invitedEmail.trim(),
          expires_in_days: expiresInDays > 0 ? expiresInDays : null,
          max_uses: maxUses,
        },
        calendarId
      );
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestUrl(url);
      setLatestRecipient(res.invitation.invited_name);
      setInvitations((prev) => [res.invitation, ...prev]);
      setInvitedName('');
      setInvitedEmail('');
      onChanged?.();
      notify('Private invitation link generated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleResend = async (inv: FamilyInvitationRecord) => {
    try {
      const res = await resendFamilyInvitation(inv.id, calendarId);
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setLatestUrl(url);
      setLatestRecipient(res.invitation.invited_name);
      setInvitations((prev) => prev.map((x) => (x.id === inv.id ? res.invitation : x)));
      onChanged?.();
      notify(`Fresh invitation link generated for ${inv.invited_name}.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRevoke = async (inv: FamilyInvitationRecord) => {
    const ok = await confirm({
      title: `Revoke invitation for "${inv.invited_name}"?`,
      description: 'This immediately blocks this invitation link and invalidates active guest sessions tied to it.',
      confirmLabel: 'Revoke Immediately',
      destructive: true,
    });
    if (!ok) return;

    try {
      await revokeFamilyInvitation(inv.id, calendarId);
      setInvitations((prev) =>
        prev.map((x) =>
          x.id === inv.id ? { ...x, status: 'revoked', revoked_at: new Date().toISOString() } : x
        )
      );
      onChanged?.();
      notify('Invitation link revoked immediately.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const titleDisplay = babyName
    ? `${calendarTitle} – ${babyName}'s First Christmas`
    : `${calendarTitle} – Baby's First Christmas`;

  const shareText = latestUrl
    ? `You're invited to discover ${titleDisplay}! A little surprise and a beautiful memory are waiting for you every day. Open your personal invitation here: ${latestUrl}`
    : '';

  const filtered =
    filter === 'all' ? invitations : invitations.filter((i) => i.status === filter);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="pb-5 border-b border-[#E8DED0]">
        <p className="text-xs font-medium text-[#A98B68]">Private Access Control</p>
        <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
          Invite Your Family
        </h1>
        <p className="mt-1 text-sm text-[#7B7065]">
          Generate cryptographically secure invitation links, set expiration windows, and revoke access anytime.
        </p>
      </div>

      {/* Create Invitation Form */}
      <form
        onSubmit={handleGenerate}
        className="bg-white border border-[#E8DED0] rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Recipient Name (Optional)
            </label>
            <input
              type="text"
              value={invitedName}
              onChange={(e) => setInvitedName(e.target.value)}
              placeholder="e.g. Aunt Clara"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Recipient Email (Optional)
            </label>
            <input
              type="email"
              value={invitedEmail}
              onChange={(e) => setInvitedEmail(e.target.value)}
              placeholder="clara@family.com"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Expiration
            </label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={0}>No expiration</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1.5">
              Max Uses
            </label>
            <select
              value={maxUses}
              onChange={(e) => setMaxUses(Number(e.target.value))}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            >
              <option value={1}>1 device / use</option>
              <option value={10}>Up to 10 uses</option>
              <option value={25}>Up to 25 uses</option>
              <option value={100}>Up to 100 uses</option>
              <option value="unlimited">Unlimited</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            <Link2 className="w-4 h-4" />
            <span>{creating ? 'Generating...' : 'Generate Invitation Link'}</span>
          </button>
        </div>
      </form>

      {/* Latest Created URL Banner */}
      {latestUrl && (
        <div className="bg-[#FAF8F3] border border-[#C4A477] rounded-2xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#A98B68]">
              Ready to share for {latestRecipient || 'Family'} (plaintext URL shown once for security)
            </p>
          </div>
          <p className="text-xs text-[#51483F] break-all select-all bg-white border border-[#E8DED0] rounded-xl px-3.5 py-2.5">
            {latestUrl}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(latestUrl);
                setCopied(true);
                notify('Invitation link copied.', 'success');
              }}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-[#A98B68]" />}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
              <span>Share via WhatsApp</span>
            </a>
            <a
              href={`mailto:?subject=${encodeURIComponent(`You're Invited: ${titleDisplay}`)}&body=${encodeURIComponent(shareText)}`}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5 text-[#A98B68]" />
              <span>Share via Email</span>
            </a>
          </div>
        </div>
      )}

      {/* Invitations History Table */}
      <div className="bg-white border border-[#E8DED0] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E8DED0] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif-display text-2xl text-[#51483F]">
            Invitation History
          </h2>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FAF8F3] border border-[#E8DED0] rounded-xl">
            {(['all', 'pending', 'accepted', 'expired', 'revoked'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1 min-h-[34px] text-xs font-medium rounded-lg capitalize transition-colors ${
                  filter === st
                    ? 'bg-white text-[#51483F] shadow-xs'
                    : 'text-[#7B7065] hover:text-[#51483F]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#7B7065]">Loading invitations...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#7B7065]">
            No invitations match this filter yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E8DED0]">
            {filtered.map((inv) => (
              <div
                key={inv.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[#51483F]">
                      {inv.invited_name || 'Family Guest'}
                    </p>
                    <span aria-hidden="true" className="text-[#E8DED0]">·</span>
                    <span className={`text-xs font-medium capitalize ${statusTextClass(inv.status)}`}>
                      {inv.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#7B7065] tabular-nums">
                    {inv.invited_email ? `${inv.invited_email} · ` : ''}
                    Token {inv.token_prefix}… · Uses {inv.use_count}/{inv.max_uses} · Created{' '}
                    {inv.created_at.slice(0, 10)}
                    {inv.expires_at ? ` · Expires ${inv.expires_at.slice(0, 10)}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleResend(inv)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#A98B68]" />
                    <span>New Link</span>
                  </button>
                  {inv.status !== 'revoked' && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(inv)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-xs font-medium text-[#7B7065] hover:text-rose-700 flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
