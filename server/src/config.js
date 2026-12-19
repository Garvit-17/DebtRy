import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string({ error: 'DATABASE_URL is required' }).min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string({ error: 'JWT_SECRET is required' }).min(1, 'JWT_SECRET is required'),
  PORT: z.coerce.number().int().positive().default(4000),
  UPLOAD_DIR: z.string().min(1).default('./uploads'),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
});

// Throws an Error that names every missing/invalid variable.
export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return Object.freeze(result.data);
}
