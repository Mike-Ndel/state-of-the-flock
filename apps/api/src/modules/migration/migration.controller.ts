import { BadRequestException, Body, CallHandler, Controller, ExecutionContext, Get, Injectable, NestInterceptor, Param, PayloadTooLargeException, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { catchError, defer, mergeMap, Observable } from 'rxjs';
import { MAX_MIGRATION_WORKBOOK_BYTES, MigrationService } from './migration.service';
import { StartDryRunDto } from './dto/start-dry-run.dto';
import { ResolveReviewItemDto } from './dto/resolve-review-item.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

const MultipartWorkbookInterceptor = FileInterceptor('file', {
  limits: { files: 1, fileSize: MAX_MIGRATION_WORKBOOK_BYTES },
});

@Injectable()
export class SafeWorkbookUploadInterceptor implements NestInterceptor {
  private readonly delegate = new MultipartWorkbookInterceptor();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return defer(() => Promise.resolve(this.delegate.intercept(context, next))).pipe(mergeMap((stream) => stream), catchError((error: unknown) => {
      if (error instanceof Error && error.name === 'MulterError') {
        const code = (error as Error & { code?: string }).code;
        if (code === 'LIMIT_FILE_SIZE') throw new PayloadTooLargeException('Workbook exceeds the 10 MiB upload limit.');
        throw new BadRequestException('Upload exactly one workbook file.');
      }
      throw error;
    }));
  }
}

interface UploadedWorkbook {
  originalname: string;
  buffer: Buffer;
  size: number;
}

@Controller('migration/batches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('migration:manage')
export class MigrationController {
  constructor(private readonly migrationService: MigrationService) {}

  @Get()
  listBatches() {
    return this.migrationService.listBatches();
  }

  @Post()
  startDryRun(@Body() dto: StartDryRunDto, @CurrentUser() user: AuthenticatedUser) {
    return this.migrationService.startDryRun(dto, user.userId);
  }

  @Post('upload')
  @UseInterceptors(SafeWorkbookUploadInterceptor)
  uploadWorkbook(@UploadedFile() file: UploadedWorkbook | undefined, @CurrentUser() user: AuthenticatedUser) {
    return this.migrationService.startDryRunFromUpload(file, user.userId);
  }

  @Get(':id')
  getBatch(@Param('id') id: string) {
    return this.migrationService.getBatch(id);
  }

  @Get(':id/items')
  listItems(
    @Param('id') id: string,
    @Query('status') status?: string,
    @Query('recordType') recordType?: string,
    @Query('resolution') resolution?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.migrationService.listItems(id, { status, recordType, resolution }, page, pageSize);
  }

  @Post(':id/items/:itemId/resolve')
  resolveItem(
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: ResolveReviewItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.migrationService.resolveItem(id, itemId, dto, user.userId);
  }

  @Post(':id/approve-import')
  approveImport(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.migrationService.approveAndImport(id, user.userId);
  }
}
