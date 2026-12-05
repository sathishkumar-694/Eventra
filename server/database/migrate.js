import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool } from "./db.js";

const schemaPath = new URL("./schema.postgres.sql", import.meta.url);

export const runMigrations = async () => {
  const schema = await readFile(fileURLToPath(schemaPath), "utf8");
  const statements = schema
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    await pool.query(statement);
  }
};
