import { AppError, validationError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { hashPassword } from '../../lib/password.js';
import { toPublicUser } from '../../middleware/auth.js';
import { designationProblem } from './schema.js';

// Maps a Prisma unique-constraint error to 409 DUPLICATE naming the field.
function mapUniqueError(err) {
  if (err?.code !== 'P2002') return err;
  const target = []
    .concat(err.meta?.target ?? [])
    .join(',')
    .toLowerCase();
  const field = target.includes('employee')
    ? 'employeeId'
    : target.includes('email')
      ? 'email'
      : 'value';
  return new AppError(409, 'DUPLICATE', `${field} is already in use`, [
    { path: field, message: 'Already in use' },
  ]);
}

async function assertValidManager(db, managerId, selfId = null) {
  if (!managerId) return;
  const fail = (message) =>
    validationError('Invalid reporting manager', [{ path: 'reportingManagerId', message }]);
  if (managerId === selfId) throw fail('A user cannot report to themselves');
  const manager = await db.user.findUnique({ where: { id: managerId } });
  if (!manager) throw fail('Reporting manager not found');
  if (!manager.isActive) throw fail('Reporting manager is not active');
}

export async function listUsers(db, { role, status, search, page, pageSize }) {
  const where = {};
  if (role) where.role = role;
  if (status) where.isActive = status === 'active';
  if (search) {
    where.OR = ['firstName', 'lastName', 'employeeId', 'email'].map((f) => ({
      [f]: { contains: search, mode: 'insensitive' },
    }));
  }
  const [items, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.user.count({ where }),
  ]);
  return { items: items.map(toPublicUser), total, page, pageSize };
}

export async function createUser(db, actor, input) {
  await assertValidManager(db, input.reportingManagerId);
  const passwordHash = await hashPassword(input.password);
  const { password: _password, ...rest } = input; // eslint-disable-line no-unused-vars
  try {
    return await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...rest,
          designation: rest.designation ?? null,
          reportingManagerId: rest.reportingManagerId ?? null,
          passwordHash,
        },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'USER_CREATED',
        entityType: 'USER',
        entityId: user.id,
        after: toPublicUser(user),
      });
      return toPublicUser(user);
    });
  } catch (err) {
    throw mapUniqueError(err);
  }
}

export async function updateUser(db, actor, id, input) {
  const existing = await db.user.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'User not found');

  if (input.isActive === false && id === actor.id) {
    throw new AppError(409, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account');
  }

  const merged = {
    role: input.role ?? existing.role,
    designation: 'designation' in input ? input.designation : existing.designation,
  };
  const problem = designationProblem(merged.role, merged.designation);
  if (problem) throw validationError('Invalid input', [{ path: 'designation', message: problem }]);
  if (input.reportingManagerId) await assertValidManager(db, input.reportingManagerId, id);

  const { password, ...fields } = input;
  const data = { ...fields };
  if (password) data.passwordHash = await hashPassword(password);

  try {
    return await db.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id }, data });
      let action = 'USER_UPDATED';
      if (input.isActive !== undefined && input.isActive !== existing.isActive) {
        action = input.isActive ? 'USER_REACTIVATED' : 'USER_DEACTIVATED';
      }
      await audit(tx, {
        actorId: actor.id,
        action,
        entityType: 'USER',
        entityId: id,
        before: toPublicUser(existing),
        after: { ...toPublicUser(updated), passwordChanged: Boolean(password) },
      });
      return toPublicUser(updated);
    });
  } catch (err) {
    throw mapUniqueError(err);
  }
}
