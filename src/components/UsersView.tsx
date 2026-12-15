import { useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, KeyRound, Shield, UserCheck, UserPlus, UserX, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import { formatDateTimeReadable } from '../lib/format.ts';
import type { PortalUser, UserRole } from '../types/portal.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface UsersViewProps {
  users: PortalUser[];
  currentUserEmail: string;
  onUserChanged: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export function UsersView({
  users,
  currentUserEmail,
  onUserChanged,
  onSuccess,
  onError,
}: UsersViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('IT SUPPORT');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [resetTarget, setResetTarget] = useState<PortalUser | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [statusTarget, setStatusTarget] = useState<PortalUser | null>(null);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        status: 'ACTIVE',
        password: password || undefined,
      });
      setName('');
      setEmail('');
      setRole('IT SUPPORT');
      setPassword('');
      setShowCreate(false);
      onSuccess('Authorized user created in Google Sheets.');
      onUserChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (user: PortalUser, nextRole: UserRole) => {
    setBusy(true);
    try {
      await api.updateUser(user.id, { role: nextRole });
      onSuccess(`Updated role for ${user.email} to ${nextRole}.`);
      onUserChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update role.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveUser = async (user: PortalUser) => {
    setBusy(true);
    try {
      await api.updateUser(user.id, { status: 'ACTIVE' });
      onSuccess(`Approved access for ${user.name} (${user.email}) as ${user.role}.`);
      onUserChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to approve user.');
    } finally {
      setBusy(false);
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'PENDING');
  const sortedUsers = [...users].sort((a, b) => {
    const order = { PENDING: 0, ACTIVE: 1, INACTIVE: 2 };
    return order[a.status] - order[b.status];
  });

  const handleConfirmToggleStatus = async () => {
    if (!statusTarget) return;
    setBusy(true);
    try {
      const nextStatus =
        statusTarget.status === 'ACTIVE' || statusTarget.status === 'PENDING'
          ? 'INACTIVE'
          : 'ACTIVE';
      await api.updateUser(statusTarget.id, { status: nextStatus });
      onSuccess(
        statusTarget.status === 'PENDING'
          ? `Rejected access request for ${statusTarget.email}.`
          : `${statusTarget.email} is now ${nextStatus === 'ACTIVE' ? 'active' : 'deactivated'}.`
      );
      setStatusTarget(null);
      onUserChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    try {
      await api.updateUser(resetTarget.id, { newPassword });
      onSuccess(`Password reset successfully for ${resetTarget.email}.`);
      setResetTarget(null);
      setNewPassword('');
      onUserChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            User Management
          </h2>
          <p className="mt-1 text-sm text-white/75">
            Approve new staff requests, assign roles, reset passwords, and manage portal access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-[#0C4319]/90 hover:bg-[#145D25] border border-[#DFC48C]/50 text-white shadow-lg transition-colors whitespace-nowrap"
        >
          <UserPlus className="h-4 w-4 text-[#DFC48C]" />
          Add Authorized User
        </button>
      </div>

      {pendingUsers.length > 0 && (
        <div className="rounded-2xl bg-amber-50/95 border border-amber-300 px-5 py-4 flex items-start gap-3 shadow-sm">
          <Clock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-950">
            <span className="font-bold">
              {pendingUsers.length}{' '}
              {pendingUsers.length === 1 ? 'user request is' : 'user requests are'} awaiting Admin
              approval.
            </span>{' '}
            Choose the assigned role below and click <strong>Approve</strong> to grant portal access,
            or <strong>Reject</strong> to decline.
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="forest-glass-light rounded-2xl overflow-hidden">
        <div className="overflow-x-auto forest-scroll">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#0C4319] text-white text-sm">
              <tr>
                <th className="px-4 py-3.5 font-semibold border-b-2 border-[#9E8356]">Name</th>
                <th className="px-4 py-3.5 font-semibold border-b-2 border-[#9E8356]">Email</th>
                <th className="px-4 py-3.5 font-semibold border-b-2 border-[#9E8356]">Role</th>
                <th className="px-4 py-3.5 font-semibold border-b-2 border-[#9E8356]">Status</th>
                <th className="px-4 py-3.5 font-semibold border-b-2 border-[#9E8356]">Last Login</th>
                <th className="px-4 py-3.5 font-semibold text-right border-b-2 border-[#9E8356]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0C4319]/8 text-[#082F12]">
              {sortedUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-[#082F12]/60">
                    No authorized users registered yet.
                  </td>
                </tr>
              ) : (
                sortedUsers.map((u) => {
                  const isSelf = u.email.toLowerCase() === currentUserEmail.toLowerCase();
                  return (
                    <tr
                      key={u.id}
                      className={`transition-colors ${
                        u.status === 'PENDING'
                          ? 'bg-amber-50/55 hover:bg-amber-50'
                          : 'hover:bg-[#EDF2EC]/50'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-semibold">
                          {u.name}
                          {isSelf && (
                            <span className="ml-2 text-xs font-normal text-[#9E8356]">(You)</span>
                          )}
                        </div>
                        {u.username && (
                          <div className="text-xs font-mono text-[#082F12]/55">@{u.username}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-sm whitespace-nowrap">{u.email}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <select
                          value={u.role}
                          disabled={busy || isSelf}
                          onChange={(e) =>
                            handleRoleChange(
                              u,
                              e.target.value === 'ADMIN' ? 'ADMIN' : 'IT SUPPORT'
                            )
                          }
                          aria-label={`Role for ${u.email}`}
                          className="h-9 px-2.5 rounded-lg border border-[#0C4319]/20 bg-white text-sm font-semibold text-[#082F12] disabled:opacity-60"
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="IT SUPPORT">IT SUPPORT</option>
                        </select>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm font-semibold">
                        {u.status === 'PENDING' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                            <Clock className="h-3.5 w-3.5" />
                            Pending Approval
                          </span>
                        ) : u.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#EDF2EC] text-[#0C4319] border border-[#0C4319]/20">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200">
                            Deactivated
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-sm text-[#082F12]/70 whitespace-nowrap tabular-nums">
                        {u.lastLogin ? formatDateTimeReadable(u.lastLogin) : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-2">
                          {u.status === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApproveUser(u)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0C4319] hover:bg-[#082F12] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#DFC48C]" />
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setStatusTarget(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium disabled:opacity-60"
                              >
                                <UserX className="h-3.5 w-3.5" />
                                Reject
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(u);
                                  setNewPassword('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#0C4319]/20 text-xs font-medium hover:bg-[#EDF2EC]"
                              >
                                <KeyRound className="h-3.5 w-3.5 text-[#9E8356]" />
                                Reset Password
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => setStatusTarget(u)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                                    u.status === 'ACTIVE'
                                      ? 'border-red-200 text-red-700 hover:bg-red-50'
                                      : 'border-[#0C4319]/20 text-[#0C4319] hover:bg-[#EDF2EC]'
                                  }`}
                                >
                                  {u.status === 'ACTIVE' ? (
                                    <>
                                      <UserX className="h-3.5 w-3.5" />
                                      Deactivate
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="h-3.5 w-3.5" />
                                      Activate
                                    </>
                                  )}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082F12]/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#0C4319]/15 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#0C4319] text-white">
              <div className="flex items-center gap-2 font-display font-bold">
                <Shield className="h-4 w-4 text-[#9E8356]" />
                Add Authorized User
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 rounded-lg text-white/75 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Farah Nadia"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Corporate / Google Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="farah@metriogroup.com"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Assigned Role
                </label>
                <select
                  value={role}
                  onChange={(e) =>
                    setRole(e.target.value === 'ADMIN' ? 'ADMIN' : 'IT SUPPORT')
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                >
                  <option value="IT SUPPORT">IT SUPPORT</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  Initial Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-sm font-medium rounded-xl border border-[#0C4319]/20 bg-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#0C4319] hover:bg-[#082F12] text-white disabled:opacity-60"
                >
                  {busy ? 'Saving...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082F12]/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#0C4319]/15 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#0C4319] text-white">
              <h3 className="font-display font-bold">Reset User Password</h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 rounded-lg text-white/75 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-6 space-y-4">
              <p className="text-sm text-[#082F12]/75">
                Set a new password for <span className="font-semibold">{resetTarget.email}</span>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#082F12]/80 mb-1.5">
                  New Password (minimum 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new temporary password"
                  className="w-full h-10 px-3 rounded-xl border border-[#0C4319]/20 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-sm font-medium rounded-xl border border-[#0C4319]/20"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#0C4319] text-white"
                >
                  {busy ? 'Resetting...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Activate / Deactivate / Reject Confirmation */}
      <ConfirmModal
        open={Boolean(statusTarget)}
        title={
          statusTarget?.status === 'PENDING'
            ? 'Reject Access Request'
            : statusTarget?.status === 'ACTIVE'
            ? 'Deactivate User Account'
            : 'Activate User Account'
        }
        description={
          statusTarget
            ? statusTarget.status === 'PENDING'
              ? `Reject access request for "${statusTarget.email}"? They will not be able to sign in unless activated later.`
              : statusTarget.status === 'ACTIVE'
              ? `Deactivate "${statusTarget.email}"? They will immediately lose access to the Metrio Group portal.`
              : `Activate "${statusTarget.email}" so they can sign in again?`
            : ''
        }
        confirmLabel={
          statusTarget?.status === 'PENDING'
            ? 'Reject Request'
            : statusTarget?.status === 'ACTIVE'
            ? 'Deactivate Account'
            : 'Activate Account'
        }
        tone={statusTarget?.status === 'ACTIVE' || statusTarget?.status === 'PENDING' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={handleConfirmToggleStatus}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
