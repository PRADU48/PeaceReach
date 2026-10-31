import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { dbClient } from "@/lib/drizzle-client";
import {
  classifyDatabaseError,
  pool,
  resolveDatabasePoolMax
} from "@/lib/db";

process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/postgres";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-only-secret-for-db-pool-tests-123456";

test("production serverless pool max is capped low", () => {
  assert.equal(resolveDatabasePoolMax({ nodeEnv: "production" }), 2);
  assert.equal(resolveDatabasePoolMax({ nodeEnv: "production", dbPoolMax: "15" }), 2);
  assert.equal(resolveDatabasePoolMax({ nodeEnv: "production", dbPoolMax: "1" }), 1);
});

test("EMAXCONNSESSION is classified as connection saturation", () => {
  const error = Object.assign(
    new Error("(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15"),
    { code: "EMAXCONNSESSION" }
  );

  assert.equal(classifyDatabaseError(error), "connection_saturation");
});

test("startup probe is not triggered by normal pool use", async () => {
  const originalQuery = Pool.prototype.query;
  const queries: string[] = [];

  Pool.prototype.query = async function (sql: unknown) {
    queries.push(String(sql));
    return { rows: [{ ok: 1 }] };
  } as any;

  try {
    await pool.query("SELECT app_request");
    assert.deepEqual(queries, ["SELECT app_request"]);
  } finally {
    Pool.prototype.query = originalQuery;
  }
});

test("dbClient transaction releases clients on error", async () => {
  const originalConnect = Pool.prototype.connect;
  const calls: string[] = [];
  let releaseCount = 0;

  Pool.prototype.connect = async function () {
    return {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [] };
      },
      release: () => {
        releaseCount += 1;
      }
    };
  } as any;

  try {
    await assert.rejects(
      () => dbClient.$transaction(async () => {
        throw new Error("forced transaction failure");
      }),
      /forced transaction failure/
    );
    assert.equal(releaseCount, 1);
    assert.ok(calls.includes("BEGIN"));
    assert.ok(calls.includes("ROLLBACK"));
  } finally {
    Pool.prototype.connect = originalConnect;
  }
});
