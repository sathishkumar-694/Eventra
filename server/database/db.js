import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const { Pool } = pg;

const poolOptions = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : {
      host: process.env.PGHOST,
      port: Number(process.env.PGPORT) || 5432,
      user: process.env.PGUSER,
      password: process.env.PGPASSWORD,
      database: process.env.PGDATABASE,
    };

if (process.env.PGSSLROOTCERT) {
  const { readFileSync } = await import("node:fs");
  poolOptions.ssl = { ca: readFileSync(process.env.PGSSLROOTCERT, "utf8") };
} else if (process.env.PGSSLMODE === "require" || process.env.NODE_ENV === "production") {
  poolOptions.ssl = { rejectUnauthorized: false };
}

poolOptions.max = Number(process.env.PGPOOL_MAX) || 10;
poolOptions.idleTimeoutMillis = Number(process.env.PG_IDLE_TIMEOUT_MS) || 30000;
poolOptions.connectionTimeoutMillis = Number(process.env.PG_CONNECTION_TIMEOUT_MS) || 10000;

const pgPool = new Pool(poolOptions);
pgPool.on("error", (error) => console.error("Unexpected PostgreSQL pool error:", error));

export const pingPostgres = () => pgPool.query({ text: "SELECT 1", query_timeout: 5000 });

// Preserve the repository result shape while all SQL is executed by PostgreSQL.
const prepareQuery = (sql, inputValues = []) => {
  const parameters = Array.isArray(inputValues)
    ? inputValues
    : inputValues == null
      ? []
      : [inputValues];
  const values = [];
  let valueIndex = 0;
  let parameterIndex = 0;
  const quotedAliases = sql.replace(/\bAS\s+([A-Za-z_][A-Za-z0-9_]*)/g, (match, alias) =>
    /[A-Z]/.test(alias) ? `AS "${alias}"` : match,
  );
  const text = quotedAliases.replace(/\bIN\s*\(\s*\?\s*\)|\?/gi, (match) => {
    const value = parameters[valueIndex++];
    if (/^IN\b/i.test(match) && Array.isArray(value)) {
      if (value.length === 0) return "IN (NULL)";
      return `IN (${value.map((item) => {
        values.push(item === undefined ? null : item);
        return `$${++parameterIndex}`;
      }).join(", ")})`;
    }
    values.push(value === undefined ? null : value);
    const placeholder = `$${++parameterIndex}`;
    return /^IN\b/i.test(match) ? `IN (${placeholder})` : placeholder;
  });
  return { text, values };
};

const execute = async (client, sql, values) => {
  const query = prepareQuery(sql, values);
  const result = await client.query(query.text, query.values);
  if (/^\s*(SELECT|WITH|SHOW|EXPLAIN)\b/i.test(sql)) return [result.rows, result.fields];
  return [{ affectedRows: result.rowCount ?? 0, changedRows: result.rowCount ?? 0 }];
};

const connection = (client, release = () => {}) => ({
  query: (sql, values) => execute(client, sql, values),
  execute: (sql, values) => execute(client, sql, values),
  beginTransaction: () => client.query("BEGIN"),
  commit: () => client.query("COMMIT"),
  rollback: () => client.query("ROLLBACK"),
  release,
});

export const pool = {
  query: (sql, values) => execute(pgPool, sql, values),
  execute: (sql, values) => execute(pgPool, sql, values),
  getConnection: async () => {
    const client = await pgPool.connect();
    return connection(client, () => client.release());
  },
  end: () => pgPool.end(),
};
