import mysql from "mysql2/promise";
import { pool } from "./db.js";
import { runMigrations } from "./migrate.js";

const sourceUrl = process.env.MYSQL_URL;
if (!sourceUrl) throw new Error("MYSQL_URL must point to the current MySQL database.");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must point to the new PostgreSQL database.");

const tables = [
  "users",
  "events",
  "bookings",
  "refresh_tokens",
  "organizer_requests",
  "seat_holds",
  "waitlist",
  "reviews",
  "notifications",
];
const requiredTables = new Set(["users", "events"]);
const booleanColumns = new Set(["events.reminder_sent", "notifications.is_read"]);
const batchSize = 250;

const source = await mysql.createConnection(sourceUrl);

try {
  await runMigrations();
  const [sourceTableRows] = await source.query("SHOW TABLES");
  const sourceTables = new Set(sourceTableRows.map((row) => Object.values(row)[0]));

  for (const table of requiredTables) {
    if (!sourceTables.has(table)) throw new Error(`The MySQL source is missing required table: ${table}`);
  }

  for (const table of tables) {
    const [rows] = await pool.query(`SELECT COUNT(*) AS row_count FROM ${table}`);
    if (Number(rows[0].row_count) !== 0) {
      throw new Error(`PostgreSQL table ${table} is not empty. Data copy stopped without changing it.`);
    }
  }

  const [columnRows] = await pool.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()",
  );
  const destinationColumns = new Map();
  for (const { table_name, column_name } of columnRows) {
    if (!destinationColumns.has(table_name)) destinationColumns.set(table_name, new Set());
    destinationColumns.get(table_name).add(column_name);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (const table of tables) {
      if (!sourceTables.has(table)) {
        console.log(`Skipped ${table}: it does not exist in the MySQL source.`);
        continue;
      }

      const [sourceRows] = await source.query(`SELECT * FROM \`${table}\``);
      if (sourceRows.length === 0) {
        console.log(`Copied ${table}: 0 rows.`);
        continue;
      }

      const targetColumnSet = destinationColumns.get(table) ?? new Set();
      const columns = Object.keys(sourceRows[0]).filter((column) => targetColumnSet.has(column));
      if (columns.length === 0) throw new Error(`No matching PostgreSQL columns found for ${table}.`);
      const quotedColumns = columns.map((column) => `"${column}"`).join(", ");

      for (let offset = 0; offset < sourceRows.length; offset += batchSize) {
        const batch = sourceRows.slice(offset, offset + batchSize);
        const values = [];
        const tuples = batch.map((row) => `(${columns.map((column) => {
          let value = row[column];
          if (booleanColumns.has(`${table}.${column}`) && value !== null) value = Boolean(value);
          values.push(value);
          return "?";
        }).join(", ")})`);
        await connection.query(
          `INSERT INTO ${table} (${quotedColumns}) VALUES ${tuples.join(", ")}`,
          values,
        );
      }

      console.log(`Copied ${table}: ${sourceRows.length} rows.`);
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  console.log("MySQL data copy completed. Keep the old database until the PostgreSQL app is verified.");
} finally {
  await source.end();
  await pool.end();
}
