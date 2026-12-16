import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../services/api.ts';

interface AuditLogRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

interface UserDirectoryRow {
  id: number;
  email: string;
  fullName: string;
  designation: string;
  roleCode: string;
  roleName: string;
  departmentId: number | null;
  departmentCode: string | null;
}

export function AuditAndSettingsPage() {
  const { session, refreshSession } = useAuth();
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [users, setUsers] = useState<UserDirectoryRow[]>([]);
  const [roles, setRoles] = useState<Array<{ code: string; name: string }>>([]);
  const [instName, setInstName] = useState(session?.institution?.name ?? '');
  const [instPolicy, setInstPolicy] = useState(session?.institution?.academicPolicyNotes ?? '');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const isPrincipal = session?.user.roleCode === 'PRINCIPAL';
  const canViewUsers = ['PRINCIPAL', 'ACADEMIC_DEAN'].includes(session?.user.roleCode ?? '');

  useEffect(() => {
    apiFetch<{ logs: AuditLogRow[] }>('/api/audit-logs').then((d) => setLogs(d.logs));
    if (canViewUsers) {
      apiFetch<{ users: UserDirectoryRow[]; roles: Array<{ code: string; name: string }> }>('/api/users').then((d) => {
        setUsers(d.users);
        setRoles(d.roles);
      });
    }
  }, [canViewUsers]);

  const saveInstitution = async () => {
    await apiFetch('/api/institution', {
      method: 'PUT',
      body: JSON.stringify({ name: instName, academicPolicyNotes: instPolicy }),
    });
    await refreshSession();
    setSavedBanner('Institution settings updated.');
  };

  const changeUserRole = async (userId: number, roleCode: string, departmentId: number | null) => {
    await apiFetch(`/api/users/${userId}/role`, {
      method: 'POST',
      body: JSON.stringify({ roleCode, departmentId }),
    });
    const d = await apiFetch<{ users: UserDirectoryRow[]; roles: Array<{ code: string; name: string }> }>('/api/users');
    setUsers(d.users);
    setSavedBanner('User role updated.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#142B4A]">
          Institutional Audit Logs & Governance Settings
        </h1>
        <p className="text-xs text-[#667085] mt-0.5">
          Immutable security and approval activity ledger with role-based access administration.
        </p>
      </div>

      {savedBanner && (
        <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#ABEFC6] text-xs text-[#027A48]">
          {savedBanner}
        </div>
      )}

      {isPrincipal && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#142B4A]" />
            <h2 className="text-sm font-semibold text-[#142B4A]">
              Institution Governance Configuration (Principal Authority)
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-[#202A36] mb-1">Institution Name</label>
              <input
                value={instName}
                onChange={(e) => setInstName(e.target.value)}
                className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md"
              />
            </div>
            <div>
              <label className="block font-medium text-[#202A36] mb-1">Academic Scheduling Policy</label>
              <input
                value={instPolicy}
                onChange={(e) => setInstPolicy(e.target.value)}
                className="w-full px-3 py-2 border border-[#D0D5DD] rounded-md"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void saveInstitution()}
            className="px-4 py-2 text-xs font-semibold bg-[#142B4A] text-white rounded-md hover:bg-[#1E3D66]"
          >
            Save Institutional Settings
          </button>
        </div>
      )}

      {canViewUsers && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E4E7EC]">
            <h2 className="text-sm font-semibold text-[#142B4A]">
              User Access & Role Assignments
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Assigned Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7EC]">
                {users.map((usr) => (
                  <tr key={usr.id}>
                    <td className="px-4 py-2.5 font-medium text-[#202A36]">{usr.fullName}</td>
                    <td className="px-4 py-2.5 font-mono text-[#667085]">{usr.email}</td>
                    <td className="px-4 py-2.5">{usr.departmentCode || 'Institute-Wide'}</td>
                    <td className="px-4 py-2.5">
                      {isPrincipal ? (
                        <select
                          aria-label={`Role for ${usr.fullName}`}
                          value={usr.roleCode}
                          onChange={(e) => void changeUserRole(usr.id, e.target.value, usr.departmentId)}
                          className="px-2 py-1 border border-[#D0D5DD] rounded bg-white text-xs"
                        >
                          {roles.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span>{usr.roleName}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E7EC]">
          <h2 className="text-sm font-semibold text-[#142B4A]">
            Immutable Institutional Audit Trail
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F9FAFB] border-b border-[#E4E7EC] text-[11px] font-semibold text-[#667085] uppercase">
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7EC]">
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-[#667085] whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-[#202A36]">{log.actorEmail}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px]">{log.actorRole}</td>
                  <td className="px-4 py-2.5 font-semibold text-[#142B4A]">{log.action}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#355C7D]">
                    {log.entityType} #{log.entityId}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
