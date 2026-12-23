import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  createMcpHandler,
  McpRequestContext,
  McpServer,
} from '@modelcontextprotocol/server';
import type { Request, Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WMcpServer } from './mcp.server';
import { SendTools } from './tools/send.tools';
import { AuthTools } from '@waha/apps/mcp/tools/auth.tools';
import { SessionTools } from '@waha/apps/mcp/tools/sessions.tools';
import { ChatTools } from '@waha/apps/mcp/tools/chats.tools';
import { WAHASelf } from '@waha/apps/app_sdk/waha/WAHASelf';
import { ApiTools } from '@waha/apps/mcp/tools/api.tools';
import { AppsTools } from '@waha/apps/mcp/tools/apps.tools';
import { CallTools } from '@waha/apps/mcp/tools/calls.tools';
import { ChannelTools } from '@waha/apps/mcp/tools/channels.tools';
import { ContactTools } from '@waha/apps/mcp/tools/contacts.tools';
import { GroupTools } from '@waha/apps/mcp/tools/groups.tools';
import { LabelTools } from '@waha/apps/mcp/tools/labels.tools';
import { LidTools } from '@waha/apps/mcp/tools/lids.tools';
import { PingTools } from '@waha/apps/mcp/tools/ping.tools';
import { PresenceTools } from '@waha/apps/mcp/tools/presence.tools';
import { ProfileTools } from '@waha/apps/mcp/tools/profile.tools';
import { StatusTools } from '@waha/apps/mcp/tools/status.tools';
import { ServerTools } from '@waha/apps/mcp/tools/server.tools';
import { ProxyTools } from '@waha/apps/mcp/tools/proxy.tools';
import { KeysTools } from '@waha/apps/mcp/tools/keys.tools';

@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly handler = createMcpHandler(
    (context) => this.createServer(context),
    { onerror: (error) => this.onError(error) },
  );

  private readonly nodeHandler = toNodeHandler(this.handler, {
    onerror: (error) => this.onError(error),
  });

  constructor(
    @InjectPinoLogger('McpService')
    private readonly logger: PinoLogger,
  ) {}

  async handlePost(req: Request, res: Response) {
    await this.nodeHandler(req, res, req.body);
  }

  async onModuleDestroy() {
    await this.handler.close();
  }

  /** Called for every request, so tools use the API key of the caller */
  private createServer(context: McpRequestContext): McpServer {
    const apiKey = context.requestInfo?.headers.get('x-api-key') ?? undefined;
    const api = new WAHASelf(apiKey);
    const server = new WMcpServer([
      new PingTools(api),
      new SendTools(api),
      new AuthTools(api),
      new SessionTools(api),
      new ChatTools(api),
      new ApiTools(api),
      new CallTools(api),
      new ChannelTools(api),
      new ContactTools(api),
      new GroupTools(api),
      new LabelTools(api),
      new LidTools(api),
      new PresenceTools(api),
      new ProfileTools(api),
      new StatusTools(api),
      new ServerTools(api),
      new ProxyTools(api),
      new KeysTools(api),
      new AppsTools(api),
    ]);
    return server.mcp;
  }

  private onError(error: Error) {
    this.logger.warn({ err: error }, 'MCP request error');
  }
}
