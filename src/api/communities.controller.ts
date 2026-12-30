import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CanSession, FromParam } from '@waha/core/auth/policies';
import { CheckPolicies } from '@waha/core/auth/policies.decorator';
import { PoliciesGuard } from '@waha/core/auth/policies.guard';
import { Action } from '@waha/core/auth/casl.types';
import {
  SessionApiParam,
  WorkingSessionParam,
} from '@waha/nestjs/params/SessionApiParam';
import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import { Result } from '@waha/structures/base.dto';
import { CreateCommunityRequest } from '@waha/structures/communities.dto';
import { CreateGroupRequest } from '@waha/structures/groups.dto';

import { SessionManager } from '../core/abc/manager.abc';
import { WhatsappSession } from '../core/abc/session.abc';

const CommunityIdApiParam = ApiParam({
  name: 'id',
  required: true,
  type: 'string',
  description: 'Community ID',
  example: '123123123@g.us',
});

const CommunityGroupIdApiParam = ApiParam({
  name: 'groupId',
  required: true,
  type: 'string',
  description: 'Group ID',
  example: '456456456@g.us',
});

@ApiSecurity('api_key')
@Controller('api/:session/communities')
@ApiTags('👥 Groups')
@UseGuards(PoliciesGuard)
export class CommunitiesController {
  constructor(private manager: SessionManager) {}

  @Post('')
  @SessionApiParam
  @CheckPolicies(CanSession(Action.Send, FromParam('session')))
  @ApiOperation({
    summary: 'Create a new community.',
    description: 'WhatsApp creates the announcement group on its own.',
  })
  @UsePipes(new WAHAValidationPipe())
  createCommunity(
    @WorkingSessionParam session: WhatsappSession,
    @Body() request: CreateCommunityRequest,
  ) {
    return session.createCommunity(request);
  }

  @Get(':id/groups')
  @SessionApiParam
  @CommunityIdApiParam
  @CheckPolicies(CanSession(Action.Read, FromParam('session')))
  @ApiOperation({ summary: 'Get groups linked to the community.' })
  getCommunityGroups(
    @WorkingSessionParam session: WhatsappSession,
    @Param('id') id: string,
  ) {
    return session.getCommunityGroups(id);
  }

  @Post(':id/groups')
  @SessionApiParam
  @CommunityIdApiParam
  @CheckPolicies(CanSession(Action.Send, FromParam('session')))
  @ApiOperation({ summary: 'Create a new group in the community.' })
  @UsePipes(new WAHAValidationPipe())
  createCommunityGroup(
    @WorkingSessionParam session: WhatsappSession,
    @Param('id') id: string,
    @Body() request: CreateGroupRequest,
  ) {
    return session.createCommunityGroup(id, request);
  }

  @Put(':id/groups/:groupId')
  @SessionApiParam
  @CommunityIdApiParam
  @CommunityGroupIdApiParam
  @CheckPolicies(CanSession(Action.Send, FromParam('session')))
  @ApiOperation({ summary: 'Link an existing group to the community.' })
  async linkCommunityGroup(
    @WorkingSessionParam session: WhatsappSession,
    @Param('id') id: string,
    @Param('groupId') groupId: string,
  ): Promise<Result> {
    await session.linkCommunityGroup(id, groupId);
    return { success: true };
  }

  @Delete(':id/groups/:groupId')
  @SessionApiParam
  @CommunityIdApiParam
  @CommunityGroupIdApiParam
  @CheckPolicies(CanSession(Action.Send, FromParam('session')))
  @ApiOperation({
    summary: 'Unlink the group from the community.',
    description: 'The group itself is kept.',
  })
  async unlinkCommunityGroup(
    @WorkingSessionParam session: WhatsappSession,
    @Param('id') id: string,
    @Param('groupId') groupId: string,
  ): Promise<Result> {
    await session.unlinkCommunityGroup(id, groupId);
    return { success: true };
  }
}
