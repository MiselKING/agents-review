// For Vite and Playwright, which run in Node. Never import it from src/: Zod would end up in the bundle.
import { dbVars } from '@agents-review/db/env';
import { apiPortVars, port } from '@agents-review/shared/env';
import * as z from 'zod';

/** The ports `pnpm dev` serves the API and the web app on. */
export const portsSchema = z.object({ ...apiPortVars, WEB_PORT: port });

// CI services set CI to true or to their own name; any value counts, as in Playwright's examples.
export const e2eSchema = portsSchema.extend({ ...dbVars, CI: z.string().optional() });
