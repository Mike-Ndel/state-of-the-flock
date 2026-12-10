import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { MigrationService } from './migration.service';
import { StartDryRunDto } from './dto/start-dry-run.dto';
import { ResolveReviewItemDto } from './dto/resolve-review-item.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/types/authenticated-user.type';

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
