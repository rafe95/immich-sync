import { describe, expect, test } from "bun:test";
import { ConfigError, loadConfig } from "../src/config.ts";

const valid = {
  DATABASE_URL: "postgres://immich_sync:pw@localhost:5432/immich_sync",
  SECRET_KEY: "x".repeat(32),
};

describe("loadConfig", () => {
  test("valid environment, defaults applied", () => {
    expect(loadConfig(valid)).toEqual({
      host: "127.0.0.1",
      port: 8080,
      databaseUrl: valid.DATABASE_URL,
      secretKey: valid.SECRET_KEY,
      dataDir: "./data",
      staticDir: null,
    });
  });

  test("SECRET_KEY is optional; DATA_DIR overrides the default", () => {
    const { SECRET_KEY: _omit, ...noKey } = valid;
    expect(loadConfig({ ...noKey, DATA_DIR: "/data" })).toMatchObject({ secretKey: null, dataDir: "/data" });
  });

  test("a short SECRET_KEY is refused", () => {
    expect(() => loadConfig({ ...valid, SECRET_KEY: "short" })).toThrow("SECRET_KEY");
  });

  test("removed account settings are not part of the config", () => {
    const config = loadConfig({ ...valid, COOKIE_SECURE: "true", TRUST_PROXY: "true" });
    expect(Object.keys(config)).not.toContain("cookieSecure");
    expect(Object.keys(config)).not.toContain("trustProxy");
  });

  test("HOST overrides the loopback default", () => {
    expect(loadConfig({ ...valid, HOST: "0.0.0.0" }).host).toBe("0.0.0.0");
  });

  test("every problem is reported at once", () => {
    try {
      loadConfig({ SECRET_KEY: "short", PORT: "99999" });
      throw new Error("expected ConfigError");
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).problems).toHaveLength(3);
    }
  });

  test("ADMIN_PASSWORD in the environment is ignored and never read", () => {
    const config = loadConfig({ ...valid, ADMIN_PASSWORD: "legacy" });
    expect(JSON.stringify(config)).not.toContain("legacy");
    expect(Object.keys(config)).not.toContain("adminPassword");
  });

  test("a non-postgres URL is refused", () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: "mysql://x" })).toThrow("postgres://");
  });
});
