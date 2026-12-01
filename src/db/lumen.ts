// The app's data layer: @lumen/shared/client over expo-sqlite. The sync API keeps each
// batch atomic on the JS thread, so nothing else can interleave with a transaction.

import "../polyfills";
import { openDatabaseSync, type SQLiteBindValue } from "expo-sqlite";
import { createLumen, type FileCache, type QueryMethod, type SqlDriver } from "@lumen/shared/client";
import { Directory, File, Paths } from "expo-file-system";

const sqlite = openDatabaseSync("lumen.db");
sqlite.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

function run(sql: string, params: unknown[], method: QueryMethod): unknown[] {
  const stmt = sqlite.prepareSync(sql);
  try {
    const bind = params as SQLiteBindValue[];
    if (method === "run") {
      stmt.executeSync(bind);
      return [];
    }
    const rows = stmt.executeForRawResultSync(bind).getAllSync();
    return method === "get" ? (rows[0] ?? []) : rows;
  } finally {
    stmt.finalizeSync();
  }
}

const driver: SqlDriver = {
  query: async (sql, params, method) => run(sql, params, method),
  batch: async (queries) => {
    let out: unknown[][] = [];
    sqlite.withTransactionSync(() => {
      out = queries.map((q) => run(q.sql, q.params, q.method));
    });
    return out;
  },
};

// Accounts and sync are on when the server is configured (mobile/.env.local, not committed).
// EXPO_PUBLIC_LUMEN_TOKEN is the shared token from before accounts, used once to claim old workspaces.
const url = process.env.EXPO_PUBLIC_LUMEN_SERVER;
const legacyToken = process.env.EXPO_PUBLIC_LUMEN_TOKEN;

/** File bytes in the app's document folder, one file per id (kept, unlike the cache folder). */
const fileDir = new Directory(Paths.document, "files");
const files: FileCache = {
  async put(id, data) {
    if (!fileDir.exists) fileDir.create({ intermediates: true });
    const f = new File(fileDir, id);
    if (f.exists) f.delete();
    f.write(data);
  },
  async get(id) {
    const f = new File(fileDir, id);
    return f.exists ? f.bytes() : undefined;
  },
};

export const lumen = createLumen(driver, { server: url ? { url, deviceName: "Android phone", legacyToken } : undefined, files });
