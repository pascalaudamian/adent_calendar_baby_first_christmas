import { useEffect, useState } from 'react';
import { Ban, Trash2, Users } from 'lucide-react';
import {
  fetchCalendarMembers,
  removeCalendarMember,
  revokeCalendarMember,
  updateCalendarMemberPermissions,
} from '../../lib/api';
import type { CalendarMemberRecord } from '../../types/calendar';
import { useToast } from '../ToastContext';

interface FamilyMembersManagerProps {
  calendarId: string;
  onChanged?: () => void;
  onGoToInvitations: () => void;
}

export function FamilyMembersManager({
  calendarId,
  onChanged,
  onGoToInvitations,
}: FamilyMembersManagerProps) {
  const { notify, confirm } = useToast();
  const [members, setMembers] = useState<CalendarMemberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'active' | 'revoked'>('all');

  const loadMembers = async () => {
    setLoading(true);
    try {
      const res = await fetchCalendarMembers(calendarId);
      setMembers(res.members);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
  }, [calendarId]);

  const handleRevoke = async (member: CalendarMemberRecord) => {
    const ok = await confirm({
      title: `Revoke access for ${member.member_name || 'this guest'}?`,
      description: 'They will immediately lose access to the private calendar and Memory Wall, even if they already accepted an invitation.',
      confirmLabel: 'Revoke Access',
      destructive: true,
    });
    if (!ok) return;

    try {
      await revokeCalendarMember(member.id, calendarId);
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? { ...m, access_status: 'revoked', revoked_at: new Date().toISOString() }
            : m
        )
      );
      onChanged?.();
      notify('Family member access revoked immediately.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRemove = async (member: CalendarMemberRecord) => {
    const ok = await confirm({
      title: `Remove ${member.member_name || 'member'}?`,
      description: 'This permanently deletes their access record and revokes their linked invitation.',
      confirmLabel: 'Remove Member',
      destructive: true,
    });
    if (!ok) return;

    try {
      await removeCalendarMember(member.id, calendarId);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      onChanged?.();
      notify('Family member removed.', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleRoleChange = async (
    member: CalendarMemberRecord,
    nextRole: 'parent' | 'editor' | 'family_member'
  ) => {
    try {
      await updateCalendarMemberPermissions(
        member.id,
        {
          role: nextRole,
          can_customize_theme:
            nextRole === 'family_member' ? false : Boolean(member.can_customize_theme),
        },
        calendarId
      );
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? {
                ...m,
                role: nextRole,
                can_customize_theme:
                  nextRole === 'family_member' ? false : Boolean(m.can_customize_theme),
              }
            : m
        )
      );
      notify(`Updated role to ${nextRole.replace('_', ' ')}.`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleToggleCustomizeTheme = async (
    member: CalendarMemberRecord,
    canCustomize: boolean
  ) => {
    try {
      await updateCalendarMemberPermissions(
        member.id,
        { can_customize_theme: canCustomize },
        calendarId
      );
      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id ? { ...m, can_customize_theme: canCustomize } : m
        )
      );
      notify(
        canCustomize
          ? `Granted theme customization permission to ${member.member_name || 'member'}.`
          : `Restricted theme customization for ${member.member_name || 'member'}.`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const filtered =
    filter === 'all' ? members : members.filter((m) => m.access_status === filter);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E8DED0]">
        <div>
          <p className="text-xs font-medium text-[#A98B68]">Role &amp; Theme Permissions</p>
          <h1 className="mt-1 font-serif-display text-3xl sm:text-4xl font-medium text-[#51483F]">
            Family Members
          </h1>
          <p className="mt-1 text-sm text-[#7B7065]">
            Assign Editor or Parent roles, control Design &amp; Themes customization access, and revoke sessions anytime.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToInvitations}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#C4A477] hover:bg-[#A98B68] text-white text-xs font-medium self-start sm:self-auto"
        >
          Generate New Invitation
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#E8DED0]/45 rounded-xl w-fit">
        {(['all', 'active', 'revoked'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg capitalize transition-colors ${
              filter === tab
                ? 'bg-white text-[#51483F] shadow-xs'
                : 'text-[#7B7065] hover:text-[#51483F]'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-8 text-center text-sm text-[#7B7065]">
          Loading family members...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E8DED0] rounded-2xl p-10 text-center">
          <Users className="w-8 h-8 text-[#C4A477] mx-auto mb-2" />
          <p className="font-serif-display text-2xl text-[#51483F]">No family members yet</p>
          <p className="mt-1 text-sm text-[#7B7065]">
            When relatives open and accept an invitation link, they will appear here with their access status.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E8DED0] rounded-2xl divide-y divide-[#E8DED0]">
          {filtered.map((member) => (
            <div
              key={member.id}
              className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-[#51483F]">
                    {member.member_name || 'Family Guest'}
                  </p>
                  <span aria-hidden="true" className="text-[#E8DED0]">·</span>
                  <span
                    className={`text-xs font-medium capitalize ${
                      member.access_status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {member.access_status}
                  </span>
                </div>
                <p className="text-xs text-[#7B7065] tabular-nums">
                  {member.member_email ? `${member.member_email} · ` : 'Invitation Guest · '}
                  Joined {member.created_at.slice(0, 10)}
                  {member.last_access_at
                    ? ` · Last access ${member.last_access_at.slice(0, 16).replace('T', ' ')}`
                    : ''}
                  {member.invitation_prefix ? ` · Invite ${member.invitation_prefix}…` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {member.user_id && member.role !== 'admin' && (
                  <>
                    <select
                      aria-label={`Role for ${member.member_name || 'member'}`}
                      value={member.role}
                      onChange={(e) =>
                        handleRoleChange(
                          member,
                          e.target.value as 'parent' | 'editor' | 'family_member'
                        )
                      }
                      className="min-h-[38px] px-3 py-1 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-xs font-medium text-[#51483F]"
                    >
                      <option value="family_member">Family Member (Viewer)</option>
                      <option value="editor">Editor</option>
                      <option value="parent">Parent</option>
                    </select>

                    {member.role !== 'family_member' && (
                      <label className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FAF8F3] border border-[#E8DED0] text-xs text-[#51483F] flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(member.can_customize_theme)}
                          onChange={(e) =>
                            handleToggleCustomizeTheme(member, e.target.checked)
                          }
                          className="w-3.5 h-3.5 accent-[#C4A477]"
                        />
                        <span>Can Customize Theme</span>
                      </label>
                    )}
                  </>
                )}

                {member.access_status === 'active' && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(member)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-xs font-medium text-[#7B7065] hover:text-rose-700 flex items-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Revoke Access</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleRemove(member)}
                  aria-label={`Remove ${member.member_name || 'member'}`}
                  className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-xl border border-[#E8DED0] hover:border-rose-300 hover:bg-rose-50 text-[#7B7065] hover:text-rose-700 flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
