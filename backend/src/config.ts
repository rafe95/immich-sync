import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

/** Runtime configuration from environment variables (see .env.example and docker-compose.yml). */

export type Config = {
  /** Interface to listen on; loopback by default, the Docker image sets 0.0.0.0 behind its localhost-only port mapping. */
  host: string;
  port: number;
  databaseUrl: string;
  /** Encrypts stored API keys; null when SECRET_KEY is unset (then resolveSecretKey reads or creates `<dataDir>/secret.key`). */
  secretKey: string | null;
  /** Where the generated secret key lives (DATA_DIR). */
  dataDir: string;
  /** Built frontend to serve; null in development (Vite serves it). */
  staticDir: string | null;
};

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

const MIN_SECRET_LENGTH = 32;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const problems: string[] = [];
  const get = (name: string) => env[name]?.trim() ?? "";

  const databaseUrl = get("DATABASE_URL");
  if (!databaseUrl) problems.push("DATABASE_URL is required (postgres://user:password@host:5432/db).");
  else if (!/^postgres(ql)?:\/\//.test(databaseUrl)) problems.push("DATABASE_URL must start with postgres://.");

  const secretText = get("SECRET_KEY");
  if (secretText && secretText.length < MIN_SECRET_LENGTH) {
    problems.push(`SECRET_KEY must be at least ${MIN_SECRET_LENGTH} characters (try: openssl rand -hex 32), or leave it unset to generate one.`);
  }

  const portText = get("PORT") || "8080";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push(`PORT is not a valid port: ${portText}`);

  const host = get("HOST") || "127.0.0.1";

  if (problems.length) throw new ConfigError(problems);
  return { host, port, databaseUrl, secretKey: secretText || null, dataDir: get("DATA_DIR") || "./data", staticDir: get("STATIC_DIR") || null };
}

export type SecretKeyDeps = {
  log?: (message: string) => void;
};

/**
 * The key that encrypts stored API keys. SECRET_KEY wins when set (it was validated by loadConfig); otherwise the key
 * is read from `<dataDir>/secret.key`, or generated there (mode 600) on first start. The key itself is never logged.
 */
export async function resolveSecretKey(config: Pick<Config, "secretKey" | "dataDir">, deps: SecretKeyDeps = {}): Promise<string> {
  if (config.secretKey) return config.secretKey;
  const log = deps.log ?? ((m: string) => console.log(m));
  const path = join(config.dataDir, "secret.key");
  let existing: string | null = null;
  try {
    existing = (await readFile(path, "utf8")).trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (existing !== null) {
    if (existing.length < MIN_SECRET_LENGTH) {
      throw new ConfigError([`${path} must contain at least ${MIN_SECRET_LENGTH} characters. Fix or delete it (stored API keys encrypted with a lost key must be re-entered), or set SECRET_KEY.`]);
    }
    return existing;
  }
  await mkdir(config.dataDir, { recursive: true });
  const key = randomBytes(32).toString("hex");
  await writeFile(path, `${key}\n`, { mode: 0o600, flag: "wx" });
  await chmod(path, 0o600);
  log(`Generated a new secret key for encrypting stored API keys at ${path}. Keep this file with your backups.`);
  return key;
}
