import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { Role } from "@prisma/client";
import { UsersService } from "./users.service";
import { ProvisionUserDto } from "./dto/provision-user.dto";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/decorators/roles.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { JwtAccessPayload } from "../auth/jwt-payload";

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @Roles(Role.SUPER_ADMIN)
  provision(@CurrentUser() actor: JwtAccessPayload, @Body() dto: ProvisionUserDto) {
    return this.users.provision(dto, actor.organizationId);
  }
}
