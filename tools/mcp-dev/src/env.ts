import { dbVars } from '@agents-review/db/env';
import * as z from 'zod';

/** Everything mcp-dev reads. Each may be missing: the tool that needs it says so. An invalid one stops the server. */
export const envSchema = z.object({ ...dbVars, GITHUB_MCP_TOKEN: z.string() }).partial();
