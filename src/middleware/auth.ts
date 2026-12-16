import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  departments,
  faculty,
  roles,
  students,
  userRoleAssignments,
  users,
} from '../db/schema.ts';
import type { RoleCode } from '../domain/types.ts';

const DEMO_SIGNING_KEY =
  process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex');

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  designation: string;
  roleCode: RoleCode;
  roleName: string;
  hierarchyLevel: number;
  departmentId: number | null;
  departmentCode: string | null;
  departmentName: string | null;
  facultyId: number | null;
  studentId: number | null;
  studentSectionId: number | null;
  isDemo: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function signDemoToken(uid: string, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid,
      email,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', DEMO_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return `st_demo.${payload}.${sig}`;
}

export function verifyDemoToken(token: string): { uid: string; email: string } | null {
  if (!token.startsWith('st_demo.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', DEMO_SIGNING_KEY)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: string;
      email: string;
      exp: number;
    };
    if (!decoded.uid || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}

async function resolveUserContext(
  uid: string,
  email: string,
  displayName?: string,
): Promise<AuthenticatedUser | null> {
  const existingUsers = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  let userRow = existingUsers[0];

  if (!userRow && email) {
    const byEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (byEmail[0]) {
      const updated = await db
        .update(users)
        .set({ uid })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      userRow = updated[0];
    }
  }

  if (!userRow) {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: displayName || email.split('@')[0] || 'Institutional User',
        designation: 'Institutional Administrator',
        isDemo: false,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    userRow = inserted[0];

    const principalRole = await db
      .select()
      .from(roles)
      .where(eq(roles.code, 'PRINCIPAL'))
      .limit(1);
    if (principalRole[0]) {
      await db
        .insert(userRoleAssignments)
        .values({
          userId: userRow.id,
          roleId: principalRole[0].id,
          departmentId: null,
          isPrimary: true,
        })
        .onConflictDoNothing();
    }
  }

  if (!userRow.isActive) {
    return null;
  }

  const assignments = await db
    .select({
      roleCode: roles.code,
      roleName: roles.name,
      hierarchyLevel: roles.hierarchyLevel,
      departmentId: userRoleAssignments.departmentId,
      departmentCode: departments.code,
      departmentName: departments.name,
    })
    .from(userRoleAssignments)
    .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
    .leftJoin(departments, eq(userRoleAssignments.departmentId, departments.id))
    .where(eq(userRoleAssignments.userId, userRow.id));

  const primary = assignments[0] ?? {
    roleCode: 'STUDENT',
    roleName: 'Student',
    hierarchyLevel: 7,
    departmentId: null,
    departmentCode: null,
    departmentName: null,
  };

  const fac = await db
    .select()
    .from(faculty)
    .where(eq(faculty.userId, userRow.id))
    .limit(1);
  const stu = await db
    .select()
    .from(students)
    .where(eq(students.userId, userRow.id))
    .limit(1);

  return {
    id: userRow.id,
    uid: userRow.uid,
    email: userRow.email,
    fullName: userRow.fullName,
    designation: userRow.designation,
    roleCode: primary.roleCode as RoleCode,
    roleName: primary.roleName,
    hierarchyLevel: primary.hierarchyLevel,
    departmentId: primary.departmentId ?? fac[0]?.departmentId ?? stu[0]?.departmentId ?? null,
    departmentCode: primary.departmentCode ?? null,
    departmentName: primary.departmentName ?? null,
    facultyId: fac[0]?.id ?? null,
    studentId: stu[0]?.id ?? null,
    studentSectionId: stu[0]?.sectionId ?? null,
    isDemo: userRow.isDemo,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Empty token.' });
    return;
  }

  try {
    const demoClaims = verifyDemoToken(token);
    if (demoClaims) {
      const user = await resolveUserContext(demoClaims.uid, demoClaims.email);
      if (!user || !user.isDemo) {
        res.status(401).json({ error: 'Invalid or deactivated institutional session.' });
        return;
      }
      req.authUser = user;
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const user = await resolveUserContext(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : undefined,
    );
    if (!user) {
      res.status(403).json({ error: 'Account is deactivated.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Authentication verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};

export function requireRoles(...allowed: RoleCode[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowed.includes(req.authUser.roleCode)) {
      res.status(403).json({
        error: `Forbidden: ${req.authUser.roleName} does not have permission for this operation.`,
      });
      return;
    }
    next();
  };
}
