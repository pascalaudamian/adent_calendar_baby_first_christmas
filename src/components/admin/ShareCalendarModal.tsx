import { useState } from 'react';
import { Copy, Check, Mail, MessageCircle, Sparkles, X } from 'lucide-react';
import { createFamilyInvitation } from '../../lib/api';
import { useOverlayBack } from '../../lib/overlayHistory';
import type { FamilyInvitationRecord } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface ShareCalendarModalProps {
  open: boolean;
  calendarTitle: string;
  babyName: string;
  onClose: () => void;
  onInvitationCreated?: (invitation: FamilyInvitationRecord) => void;
}

export function ShareCalendarModal({
  open,
  calendarTitle,
  babyName,
  onClose,
  onInvitationCreated,
}: ShareCalendarModalProps) {
  const { notify } = useToast();
  useOverlayBack('share-calendar-modal', open, onClose);
  const [invitedName, setInvitedName] = useState('');
  const [invitedEmail, setInvitedEmail] = useState('');
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [generatedUrl, setGeneratedUrl] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const titleDisplay = babyName
    ? `${calendarTitle} – ${babyName}'s First Christmas`
    : `${calendarTitle} – Baby's First Christmas`;

  const shareText = generatedUrl
    ? `You're invited to discover ${titleDisplay}! A little surprise and a beautiful memory are waiting for you every day. Open your personal invitation here: ${generatedUrl}`
    : '';

  const handleGenerate = async () => {
    setCreating(true);
    setCopied(false);
    try {
      const res = await createFamilyInvitation({
        invited_name: invitedName.trim() || 'Family & Friends',
        invited_email: invitedEmail.trim(),
        expires_in_days: expiresInDays > 0 ? expiresInDays : null,
        max_uses: 10,
      });
      const url = `${window.location.origin}/invite/${encodeURIComponent(res.rawToken)}`;
      setGeneratedUrl(url);
      onInvitationCreated?.(res.invitation);
      notify('Personal invitation link generated.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedUrl) return;
    await navigator.clipboard?.writeText(generatedUrl);
    setCopied(true);
    notify('Invitation link copied to clipboard.', 'success');
    window.setTimeout(() => setCopied(false), 2500);
  };

  const whatsappHref = generatedUrl
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : '#';

  const emailSubject = encodeURIComponent(`You're Invited: ${titleDisplay}`);
  const emailBody = encodeURIComponent(shareText);
  const emailHref = generatedUrl
    ? `mailto:${encodeURIComponent(invitedEmail.trim())}?subject=${emailSubject}&body=${emailBody}`
    : '#';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1B1714]/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-[#E8DED0] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#A98B68]">Private Family Access</p>
            <h2 className="mt-1 font-serif-display text-3xl font-medium text-[#51483F]">
              Share My Advent Calendar
            </h2>
            <p className="mt-1 text-xs text-[#7B7065] leading-relaxed">
              Generate a unique personal invitation link. Only people with an active link can unwrap your calendar.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sharing dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl text-[#7B7065] hover:text-[#51483F] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1">
              Recipient Name (Optional)
            </label>
            <input
              type="text"
              value={invitedName}
              onChange={(e) => setInvitedName(e.target.value)}
              placeholder="e.g. Grandma & Grandpa"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#51483F] mb-1">
              Recipient Email (Optional)
            </label>
            <input
              type="email"
              value={invitedEmail}
              onChange={(e) => setInvitedEmail(e.target.value)}
              placeholder="grandma@family.com"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1">
            <label className="block text-xs font-medium text-[#51483F] mb-1">
              Link Expiration
            </label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-base sm:text-sm text-[#51483F]"
            >
              <option value={7}>Expires in 7 days</option>
              <option value={30}>Expires in 30 days</option>
              <option value={90}>Expires in 90 days</option>
              <option value={0}>No expiration</option>
            </select>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={handleGenerate}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-sm font-medium flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            <span>{creating ? 'Generating...' : 'Generate New Invitation'}</span>
          </button>
        </div>

        {generatedUrl && (
          <div className="rounded-2xl bg-[#FAF8F3] border border-[#C4A477]/60 p-4 space-y-3">
            <div>
              <p className="text-xs font-medium text-[#A98B68]">Personal Invitation URL</p>
              <p className="mt-1 text-xs text-[#51483F] break-all select-all">{generatedUrl}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-[#A98B68]" />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>

              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-700" />
                <span>WhatsApp</span>
              </a>

              <a
                href={emailHref}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-white border border-[#E8DED0] hover:border-[#C4A477] text-xs font-medium text-[#51483F] flex items-center justify-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5 text-[#A98B68]" />
                <span>Email</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
