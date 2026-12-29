const STF_CODE_PATTERN = /^STF-(\d{5})$/;

/** Shared transactional allocator used by Add Member and bulk migration. */
export async function generateNextStfCode(tx: any, avoidCode?: string | null): Promise<string> {
  const latest = await tx.person.findFirst({
    orderBy: { stfCode: 'desc' },
    where: { stfCode: { startsWith: 'STF-' } },
  });

  let nextNumber = 1;
  if (latest) {
    const match = latest.stfCode.match(STF_CODE_PATTERN);
    if (match) nextNumber = parseInt(match[1], 10) + 1;
  }

  let candidate = `STF-${String(nextNumber).padStart(5, '0')}`;
  while (avoidCode && candidate === avoidCode) {
    nextNumber++;
    candidate = `STF-${String(nextNumber).padStart(5, '0')}`;
  }
  return candidate;
}
