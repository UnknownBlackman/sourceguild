import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
// review: Properly add this to gitignore
async function main() {
  console.info('Seeding database...');

  // Create demo organization
  const org = await prisma.organization.upsert({
    where: { slug: 'demo-org' },
    update: {},
    create: {
      id: 'demo-org-id',
      name: 'Demo Organization',
      slug: 'demo-org',
      description: 'A demo organization for testing bounties',
      website: 'https://demo.sourceguild.com',
      githubOrg: 'demo-org',
    },
  });

  console.info('Created organization:', org.name);

  // Create demo repository
  const repo = await prisma.repository.upsert({
    where: { githubId: 999999 },
    update: {},
    create: {
      id: 'demo-repo-id',
      organizationId: org.id,
      githubId: 999999,
      name: 'demo-repo',
      fullName: 'demo-org/demo-repo',
      description: 'A demo repository for testing bounties',
      url: 'https://github.com/demo-org/demo-repo',
      language: 'TypeScript',
      stars: 0,
      forks: 0,
      isActive: true,
    },
  });

  console.info('Created repository:', repo.fullName);
  console.info('✅ Seeding complete!');
}

main()
  .catch((e) => {
    console.error('Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
