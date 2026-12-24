import { readFileSync } from "node:fs";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const migrationsFolder = "/app/migrations";
const client = new Client({ connectionString: process.env.PG_URL });
await client.connect();
const { rows } = await client.query(
	`SELECT to_regclass('public."user"') AS "user"`,
);
if (!rows[0].user) {
	// The migrations lag behind the schema, so a new database gets the whole
	// schema and is marked as up to date.
	await client.query("BEGIN");
	await client.query(readFileSync("/app/schema.sql", "utf8"));
	await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
	await client.query(
		"CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)",
	);
	for (const file of readMigrationFiles({ migrationsFolder })) {
		await client.query(
			"INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
			[file.hash, file.folderMillis],
		);
	}
	await client.query("COMMIT");
}
await client.end();
await migrate(
	drizzle({ connection: { connectionString: process.env.PG_URL ?? "" } }),
	{ migrationsFolder },
);
process.exit(0);
