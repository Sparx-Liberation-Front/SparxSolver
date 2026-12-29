import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { ToolDefinition } from '../types';

export interface McpConnection {
  client: Client;
  tools: ToolDefinition[];
  close(): Promise<void>;
}

export interface McpConnectOptions {
  /** HTTP endpoint of a hosted MCP server (desktop uses http://127.0.0.1:3000/mcp). */
  url?: string;
  /** In-process handler hosted by the app (used inside the mobile WebView). */
  handler?: { fetch(request: Request): Promise<Response> };
}

/**
 * Connects an MCP client to the app's hosted Sparx MCP server using the
 * Streamable HTTP transport (directly over HTTP on desktop, or bridged to the
 * in-process handler via a custom fetch on mobile).
 */
export async function connectSparxMcp(options: McpConnectOptions): Promise<McpConnection> {
  const url = new URL(options.url || 'http://localhost/mcp');
  const handler = options.handler;
  const transport = new StreamableHTTPClientTransport(url, handler
    ? {
        fetch: (input: string | URL, init?: RequestInit) => handler.fetch(new Request(input, init))
      }
    : undefined);

  const client = new Client(
    { name: 'sparx-solver-agent', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } }
  );
  await client.connect(transport);

  const listed = await client.listTools();
  const tools: ToolDefinition[] = listed.tools.map(tool => ({
    name: tool.name,
    description: tool.description,
    inputSchema: (tool.inputSchema || { type: 'object', properties: {} }) as Record<string, any>
  }));

  return {
    client,
    tools,
    close: async () => {
      try { await client.close(); } catch (e) {}
    }
  };
}
