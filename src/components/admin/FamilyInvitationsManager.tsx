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
  const [maxUses, setMaxUses] = useState<number | 'unlimited'>(10);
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
          max_uses: maxUses === 'unlimited' ? null : maxUses,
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