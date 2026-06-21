/**
 * migrate.ts
 *
 * Simple sequential migration runner for Cyber Bonsai.
 *
 * Usage:
 *   npx ts-node migrations/migrate.ts
 *
 * The runner:
 *   1. Connects to PostgreSQL using DATABASE_URL from the environment.
 *   2. Creates a `schema_migrations` tracking table if it does not exist.
 *   3. Discovers all *.sql files in the migrations/ directory, sorted by name.
 *   4. Skips any migration file whose name has already been applied.
 *   5. Executes each pending SQL file inside a transaction; rolls back on error.
 */

import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import * as dotenv from 'dotenv';

// Load .env from project root (two directories up from packages/backend/)
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error(
    'ERROR: DATABASE_URL environment variable is not set.\n' +
    'Copy .env.example to .env and set a valid PostgreSQL connection string.'
  );
  process.exit(1);
}

const MIGRATIONS_DIR = path.resolve(__dirname);

/** Ensures the migration tracking table exists. */
async function ensureMigrationsTable(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         SERIAL      PRIMARY KEY,
      filename   VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

/** Returns the set of already-applied migration filenames. */
async function appliedMigrations(client: Client): Promise<Set<string>> {
  const result = await client.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations ORDER BY id'
  );
  return new Set(result.rows.map((r) => r.filename));
}

/** Returns sorted list of .sql migration files in the migrations directory. */
function discoverMigrationFiles(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort(); // lexicographic order keeps 001_, 002_, ... in sequence
}

/** Executes a single SQL migration file inside a transaction. */
async function runMigration(client: Client, filename: string): Promise<void> {
  const filepath = path.join(MIGRATIONS_DIR, filename);
  const sql = fs.readFileSync(filepath, 'utf-8');

  console.log(`  → Applying ${filename} ...`);

  await client.query('BEGIN');
  try {
    await client.query(sql);
    await client.query(
      'INSERT INTO schema_migrations (filename) VALUES ($1)',
      [filename]
    );
    await client.query('COMMIT');
    console.log(`  ✓ ${filename} applied.`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw new Error(
      `Migration failed for ${filename}: ${(err as Error).message}`
    );
  }
}

async function main(): Promise<void> {
  const client = new Client({ connectionString: DATABASE_URL });

  console.log('Cyber Bonsai — Database Migration Runner');
  console.log('=========================================');

  try {
    await client.connect();
    console.log('Connected to database.\n');

    await ensureMigrationsTable(client);

    const applied = await appliedMigrations(client);
    const files = discoverMigrationFiles();

    const pending = files.filter((f) => !applied.has(f));

    if (pending.length === 0) {
      console.log('No pending migrations. Database is up to date.');
      return;
    }

    console.log(`Found ${pending.length} pending migration(s):\n`);

    for (const file of pending) {
      await runMigration(client, file);
    }

    console.log('\nAll migrations applied successfully.');
  } catch (err) {
    console.error('\nMigration error:', (err as Error).message);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
