import { hashSha256 } from '../../lib/crypto.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { UserModel } from '../users/user.model.js';

// Server startup only. A stable account ID cannot be reclaimed by re-registering an email.
export async function bootstrapAdmin(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) return 'invalid account ID';
  if (await UserModel.exists({ role: 'SUPER_ADMIN', deletedAt: null }))
    return 'admin already exists';
  const user = await UserModel.findOneAndUpdate(
    { _id: id, role: 'CITIZEN', isEmailVerified: true, isActive: true, deletedAt: null },
    { $set: { role: 'SUPER_ADMIN', authorityId: null, state: null } },
  ).exec();
  if (!user) return 'account missing or ineligible';
  await recordAuditEvent({
    actorId: null,
    targetType: 'User',
    targetId: id,
    action: 'ADMIN_BOOTSTRAPPED',
    before: { role: 'CITIZEN' },
    after: { role: 'SUPER_ADMIN' },
    ipHash: hashSha256('server-startup'),
  });
  return 'admin created';
}
