import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const helperPath = join(process.cwd(), '..', 'ui', 'src-tauri', 'binaries', 'happier-skydive-mcp');
const runHelperTest = process.platform === 'darwin' && existsSync(helperPath);

describe.skipIf(!runHelperTest)('bundled Skydive MCP helper', () => {
  it('connects over stdio and exposes the Skydive tools', async () => {
    const transport = new StdioClientTransport({ command: helperPath, args: [] });
    const client = new Client({ name: 'happier-test', version: '1.0.0' });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual([
        'skydive_status',
        'skydive_tasks',
        'skydive_run',
        'skydive_stop',
      ]);
      const status = await client.callTool({ name: 'skydive_status', arguments: {} });
      const content = Array.isArray(status.content) ? status.content : [];
      const first = content[0] as { type?: string; text?: string } | undefined;
      const text = first?.type === 'text' && typeof first.text === 'string' ? first.text : '';
      expect(text).toContain('"state"');
    } finally {
      await client.close();
    }
  });
});
