import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const prisma = { $queryRaw: jest.fn() };
  let controller: HealthController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new HealthController(prisma as any);
  });

  it('returns a lightweight liveness response without querying the database', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('returns ready when PostgreSQL responds to a lightweight query', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    await expect(controller.ready()).resolves.toEqual({ status: 'ok', database: 'ok' });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns a generic service-unavailable error when PostgreSQL is unreachable', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('private database connection details'));
    const error = await controller.ready().catch((caught) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect(error.getStatus()).toBe(503);
    expect(error.message).toBe('Service is not ready.');
    expect(error.message).not.toContain('private database connection details');
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
