import {
  Controller,
  Delete,
  Get,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { McpService } from '../mcp.service';

@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
  post(@Req() req: Request, @Res() res: Response) {
    return this.mcp.handlePost(req, res);
  }

  @Get()
  @ApiExcludeEndpoint()
  get(@Res() res: Response) {
    // Stateless server - no standalone SSE stream
    return this.methodNotAllowed(res);
  }

  @Delete()
  @ApiExcludeEndpoint()
  delete(@Res() res: Response) {
    // Stateless server - no sessions to terminate
    return this.methodNotAllowed(res);
  }

  private methodNotAllowed(res: Response) {
    res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .set('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      });
  }
}
