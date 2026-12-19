import { AppError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { verifyPassword } from '../../lib/password.js';
import { signToken, toPublicUser } from '../../middleware/auth.js';

const invalid = () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

export async function login(db, { secret }, { email, password }) {
  const user = await db.user.findUnique({ where: { email } });
  const passwordOk = await verifyPassword(password, user?.passwordHash); // dummy hash if no user

  if (!user || !passwordOk) {
    await audit(db, {
      actorId: null,
      action: 'LOGIN_FAILED',
      entityType: 'USER',
      entityId: user?.id ?? email,
      after: { email, reason: 'invalid_credentials' },
    });
    throw invalid();
  }
  if (!user.isActive) {
    await audit(db, {
      actorId: null,
      action: 'LOGIN_FAILED',
      entityType: 'USER',
      entityId: user.id,
      after: { email, reason: 'inactive' },
    });
    throw new AppError(403, 'USER_INACTIVE', 'This account is deactivated');
  }

  await audit(db, {
    actorId: user.id,
    action: 'LOGIN_SUCCESS',
    entityType: 'USER',
    entityId: user.id,
    after: { email },
  });
  return { token: signToken(user, secret), user: toPublicUser(user) };
}
