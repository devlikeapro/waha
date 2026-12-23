import type { ToolAnnotations } from '@modelcontextprotocol/server';
import { McpController } from '@waha/apps/mcp/decorators/controller';
import type { ZodObject } from 'zod';

export const TOOLS_KEY = Symbol('waha:mcp:tools');
export interface ToolConfig {
  title?: string;
  description?: string;
  inputSchema?: ZodObject;
  annotations?: ToolAnnotations;
}

export interface ToolDef {
  name: string;
  config: ToolConfig;
  method: string;
}

export function Tool(name: string, config: ToolConfig) {
  return (target: object, propertyKey: string) => {
    const defs: ToolDef[] = (target as any)[TOOLS_KEY] ?? [];
    defs.push({ name, config, method: propertyKey });
    (target as any)[TOOLS_KEY] = defs;
  };
}

export function getTools(controller: McpController): ToolDef[] {
  return (controller as any)[TOOLS_KEY] ?? [];
}
