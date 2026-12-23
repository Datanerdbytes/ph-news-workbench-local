import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}

const sql = neon(process.env.DATABASE_URL);

async function migrate() {
  console.log('Adding page_id to live_streams...');

  await sql`
    ALTER TABLE live_streams
      ADD COLUMN IF NOT EXISTS page_id TEXT
  `;

  console.log('Done: live_streams.page_id.');
}

migrate()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Migration failed:', error);
    process.exit(1);
  });
