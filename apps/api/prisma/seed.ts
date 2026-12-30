/**
 * Milestone 1 seed data.
 *
 * Seeds ONLY what P0 needs to function:
 *  - The 4 P0 roles (SUPER_ADMIN, OVERSEER, GOVERNOR, LEADER)
 *  - Their permissions (per the Role/Permission matrix from the architecture doc)
 *  - One bootstrap Super Admin account (credentials must be rotated immediately)
 *
 * Deliberately does NOT seed:
 *  - MINISTRY_LEADER role (no Ministry module wired up yet — P2)
 *  - Any Area/Service/Governor/Bacenta/Person data (that's the Excel migration's
 *    job, gated behind explicit review — never seeded here)
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { getBootstrapAdminCredentials } from '../src/config/auth-config';

const prisma = new PrismaClient();

const PERMISSIONS = [
  // User provisioning — Super Admin only, enforced at guard level (see users.service.ts)
  'user:create',
  'user:deactivate',
  'user:reset-credentials',
  'user:view:all',
  // Organization structure — Super Admin only for writes
  'area:create',
  'area:manage',
  'area:view:all',
  'area:view:own',
  'service:manage',
  'governor:create',
  'governor:manage',
  'governor:view:all',
  'governor:view:own',
  'bacenta:create',
  'bacenta:manage',
  'bacenta:view:own',
  // People
  'person:create',
  'person:manage',
  'person:view:own_unit',
  'person:view:all',
  // Attendance
  'attendance:record',
  'attendance:submit',
  'attendance:review',
  'attendance:cancel',
  'attendance:view:own_unit',
  'attendance:view:own_area',
  'attendance:view:all',
  // Follow-up
  'followup:manage:own_unit',
  // Audit
  'audit:view:all',
  'audit:view:own_area',
  // Excel migration
  'migration:manage',
] as const;

const ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  SUPER_ADMIN: PERMISSIONS, // full access
  OVERSEER: [
    'area:view:own',
    'governor:view:own',
    'person:view:own_unit',
    'attendance:review',
    'attendance:view:own_area',
    'audit:view:own_area',
  ],
  GOVERNOR: [
    'governor:view:own',
    'bacenta:view:own',
    'person:view:own_unit',
    'person:create', // matches the mockup's "Add First Timer" Quick Action
    'attendance:record',
    'attendance:submit',
    'attendance:view:own_unit',
    'followup:manage:own_unit',
  ],
  LEADER: [
    'bacenta:view:own',
    'person:view:own_unit',
    'person:create',
    'attendance:record',
    'attendance:submit',
    'attendance:view:own_unit',
    'followup:manage:own_unit',
  ],
};

async function main() {
  // Validate before any database writes so production never partially seeds
  // roles or permissions when bootstrap credentials are missing or unsafe.
  const { email: bootstrapEmail, password: bootstrapPassword } = getBootstrapAdminCredentials();

  console.log('Seeding permissions...');
  for (const key of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key },
    });
  }

  console.log('Seeding P0 roles...');
  for (const roleName of Object.keys(ROLE_PERMISSIONS)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: { name: roleName },
    });

    const permissionKeys = ROLE_PERMISSIONS[roleName];
    for (const key of permissionKeys) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { key } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
    }
  }

  console.log('Seeding bootstrap Super Admin...');
  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SUPER_ADMIN' } });

  const existing = await prisma.user.findUnique({ where: { email: bootstrapEmail } });
  if (!existing) {
    const passwordHash = await bcrypt.hash(bootstrapPassword, 12);
    await prisma.user.create({
      data: {
        email: bootstrapEmail,
        passwordHash,
        roleId: superAdminRole.id,
        mustChangePassword: true,
        createdById: 'SYSTEM_BOOTSTRAP',
      },
    });
    console.log(`Bootstrap Super Admin created: ${bootstrapEmail}`);
  } else {
    console.log('Bootstrap Super Admin already exists — skipping.');
  }

  console.log('Seed complete. No Area/Service/Governor/Bacenta/Person data was created.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
