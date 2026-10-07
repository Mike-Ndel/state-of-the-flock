import { PrismaClient, Role } from "@prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL ?? "admin@firstlove.local";
  const password = process.env.SUPER_ADMIN_PASSWORD ?? "ChangeMe_Admin1!";
  const name = process.env.SUPER_ADMIN_NAME ?? "Admin";

  const organization = await prisma.organization.upsert({
    where: { id: "org_first_love" },
    update: { name: "First Love Church" },
    create: {
      id: "org_first_love",
      name: "First Love Church",
    },
  });

  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.user.upsert({
    where: { email },
    update: {
      name,
      role: Role.SUPER_ADMIN,
      active: true,
      organizationId: organization.id,
    },
    create: {
      name,
      email,
      passwordHash,
      role: Role.SUPER_ADMIN,
      organizationId: organization.id,
      active: true,
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
