import * as z from 'zod';

export type Env = Record<string, string | undefined>;

const PORT_RULE = 'must be a port number from 1 to 65535';
export const port = z.coerce
  .number(PORT_RULE)
  .int(PORT_RULE)
  .min(1, PORT_RULE)
  .max(65_535, PORT_RULE);

/** Read by the API and by the web app's dev tooling. */
export const apiPortVars = { API_PORT: port };

/** The typed values in `source`; spaces around them are dropped, and a blank one counts as missing. Throws one error naming every bad variable, never its value. */
export function loadEnv<Schema extends z.ZodObject>(
  schema: Schema,
  source: Env = process.env,
): z.output<Schema> {
  const set: Env = {};
  // Looked up by name, because Windows finds a variable in any letter case.
  for (const name of Object.keys(schema.shape)) {
    const value = source[name]?.trim();
    if (value) set[name] = value;
  }
  const result = schema.safeParse(set);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join('.');
    return `✖ ${name}: ${name in set ? issue.message : 'missing'}`;
  });
  throw new Error(
    `Invalid environment variables:\n${[...new Set(problems)].join('\n')}\nCopy .env.example to .env in the repo root, or add what's missing.`,
  );
}
