import jwt from 'jsonwebtoken';
import { unauthenticated } from '../lib/errors.js';

export const TOKEN_TTL = '8h';

export function signToken(user, secret) {
  return jwt.sign(
    { sub: user.id, role: user.role, designation: user.designation ?? null },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: TOKEN_TTL,
    },
  );
}

// Never expose password hashes outside the service layer.
export function toPublicUser(u) {
  return {
    id: u.id,
    employeeId: u.employeeId,
    firstName: u.firstName,
    lastName: u.lastName,
    name: [u.firstName, u.lastName].filter(Boolean).join(' '),
    mobile: u.mobile,
    email: u.email,
    role: u.role,
    designation: u.designation ?? null,
    reportingManagerId: u.reportingManagerId ?? null,
    isActive: u.isActive,
  };
}

// Verifies the bearer token AND loads the user, so deactivation applies immediately.
export function authenticate({ db, secret }) {
  const middleware = async (req, _res, next) => {
    try {
      const header = req.headers.authorization ?? '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) throw unauthenticated();
      let claims;
      try {
        claims = jwt.verify(token, secret, { algorithms: ['HS256'] });
      } catch {
        throw unauthenticated('Invalid or expired token');
      }
      const user = await db.user.findUnique({ where: { id: claims.sub } });
      if (!user || !user.isActive) throw unauthenticated('Invalid or expired token');
      req.user = toPublicUser(user);
      next();
    } catch (err) {
      next(err);
    }
  };
  middleware.isAuthenticate = true; // lets the route-guard test recognise it
  return middleware;
}
