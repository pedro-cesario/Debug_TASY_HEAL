import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DB_HOST: z.string().trim().optional().default(''),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(1521),
  DB_SERVICE: z.string().trim().optional().default('tasyhml'),
  DB_USER: z.string().trim().optional().default(''),
  DB_PASSWORD: z.string().optional().default(''),
  ORACLE_LIB_DIR: z.string().trim().optional().default(''),
  TASY_APP_URL: z.string().trim().optional().default('http://tasyhml.heal.local'),
  TASY_USER: z.string().trim().optional().default(''),
  TASY_PASSWORD: z.string().optional().default(''),
  SAFE_READ_ONLY: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),
  ALLOW_HML_SIMULATION: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v.toLowerCase() !== 'false'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export const env: AppEnv = EnvSchema.parse(process.env);

export const INSTANT_CLIENT_CANDIDATES = [
  env.ORACLE_LIB_DIR,
  '/home/matrix/Conecta_Heal_1.1/instantclient-files',
  '/opt/api/TasyNative-Manager/instantclient-files',
].filter(Boolean);

export function getMaskedConnectString(): string {
  if (!env.DB_HOST) {
    return 'tasyhml.heal.local:1521/tasyhml (Simulado)';
  }
  return `${env.DB_HOST}:${env.DB_PORT}/${env.DB_SERVICE}`;
}

export function validateConfiguredTasyOrigin(): URL | null {
  try {
    const parsed = new URL(env.TASY_APP_URL);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
