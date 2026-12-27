export interface Config { production: boolean; mongoUri: string; dbName: string; port: number; signups: boolean }

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  if (production && !env.MONGODB_URI) throw new Error('MONGODB_URI is required in production.');
  return {
    production,
    mongoUri: env.MONGODB_URI || '',
    dbName: env.DB_NAME || 'sahispend',
    port: Number(env.PORT) || 8788,
    // Set SIGNUPS=0 to keep an installation to yourself.
    signups: env.SIGNUPS !== '0',
  };
}
