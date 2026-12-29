import { MigrationController } from './migration.controller';
import { MigrationService } from './migration.service';
import { MigrationModule } from './migration.module';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Test } from '@nestjs/testing';

describe('MigrationController workbook upload', () => {
  it('passes the uploaded workbook and authenticated actor to the existing dry-run service', async () => {
    const result = { batchId: 'batch-1', report: { sourceFile: 'members.xlsx' } };
    const migrationService = { startDryRunFromUpload: jest.fn().mockResolvedValue(result) } as unknown as MigrationService;
    const controller = new MigrationController(migrationService);
    const file = { originalname: 'members.xlsx', buffer: Buffer.from('PK\u0003\u0004synthetic'), size: 14 };
    const user = { userId: 'admin-1' } as any;

    await expect(controller.uploadWorkbook(file, user)).resolves.toEqual(result);
    expect(migrationService.startDryRunFromUpload).toHaveBeenCalledWith(file, 'admin-1');
  });

  it('accepts multipart browser uploads through the guarded Nest route', async () => {
    const serviceResult = { batchId: 'batch-http', report: { sourceFile: 'members.xlsx' } };
    const migrationService = { startDryRunFromUpload: jest.fn().mockResolvedValue(serviceResult) };
    const moduleRef = await Test.createTestingModule({ imports: [MigrationModule] })
      .overrideGuard(JwtAuthGuard).useValue({ canActivate: (context: any) => {
        context.switchToHttp().getRequest().user = { userId: 'admin-1', permissions: ['migration:manage'] };
        return true;
      } })
      .overrideGuard(PermissionsGuard).useValue({ canActivate: () => true })
      .overrideProvider(MigrationService).useValue(migrationService)
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const address = app.getHttpServer().address() as { port: number };
      const form = new FormData();
      form.append('file', new Blob([Buffer.from('PK\u0003\u0004synthetic workbook')]), 'members.xlsx');
      const response = await fetch(`http://127.0.0.1:${address.port}/migration/batches/upload`, { method: 'POST', body: form });

      expect(response.status).toBe(201);
      await expect(response.json()).resolves.toEqual(serviceResult);
      expect(migrationService.startDryRunFromUpload).toHaveBeenCalledWith(
        expect.objectContaining({ originalname: 'members.xlsx', size: expect.any(Number), buffer: expect.any(Buffer) }),
        'admin-1',
      );
    } finally {
      await app.close();
    }
  });

  it('returns 413 for multipart files larger than the configured upload limit', async () => {
    const migrationService = { startDryRunFromUpload: jest.fn() };
    const moduleRef = await Test.createTestingModule({ imports: [MigrationModule] })
      .overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard).useValue({ canActivate: () => true })
      .overrideProvider(MigrationService).useValue(migrationService)
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const address = app.getHttpServer().address() as { port: number };
      const form = new FormData();
      form.append('file', new Blob([Buffer.alloc(10 * 1024 * 1024 + 1)]), 'large.xlsx');
      const response = await fetch(`http://127.0.0.1:${address.port}/migration/batches/upload`, { method: 'POST', body: form });

      expect(response.status).toBe(413);
      expect(migrationService.startDryRunFromUpload).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
