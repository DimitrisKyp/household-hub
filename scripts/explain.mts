// Query plans for the app's busiest queries, on realistic data volume: `npm run db:explain`.
//
// Plans on a handful of rows say nothing (PostgreSQL just reads the whole tiny table), so this
// fills the TEST database with a lot of synthetic data first: 2,000 households, 2 million
// expenses, 400,000 notifications. All of it happens inside ONE transaction that is rolled back
// at the end, statistics included (ANALYZE is transactional in PostgreSQL): nothing is left behind.
//
// The SQL below is what Drizzle sends, copied from the query log (DB_LOG_QUERIES=1, see src/db/index.ts).
// When a service's query changes, update it here too.
import pg from "pg";
import { testDatabaseUrl } from "../e2e/env.mts";

const HOUSEHOLDS = 2_000;
const EXPENSES_PER_HOUSEHOLD = 1_000;
/** The household the queries run for: a heavy user with 10 years of history. */
const HEAVY_EXTRA_EXPENSES = 19_000;
const NOTIFICATIONS_PER_USER = 100;

const client = new pg.Client({ connectionString: testDatabaseUrl() });

// Ids are md5 hashes of a label, so the queries below can name the same rows.
const SEED = `
insert into "user" (id, name, email, email_verified)
  select 'perf-u' || g, 'Perf user ' || g, 'perf' || g || '@perf.test', true from generate_series(1, ${HOUSEHOLDS * 2}) g;

insert into household (id, name) select md5('h' || g)::uuid, 'Perf household ' || g from generate_series(1, ${HOUSEHOLDS}) g;

insert into household_member (household_id, user_id, role)
  select md5('h' || g)::uuid, 'perf-u' || (2 * g - 1), 'owner'::member_role from generate_series(1, ${HOUSEHOLDS}) g
  union all
  select md5('h' || g)::uuid, 'perf-u' || (2 * g), 'editor'::member_role from generate_series(1, ${HOUSEHOLDS}) g;

insert into category (id, household_id, name)
  select md5('c' || g || '-' || k)::uuid, md5('h' || g)::uuid, 'Category ' || k
  from generate_series(1, ${HOUSEHOLDS}) g, generate_series(1, 8) k;

-- 5 years of expenses per household, in 8 categories, paid by either member.
insert into expense (household_id, category_id, title, amount, spent_on, paid_by_user_id, created_by_user_id)
  select md5('h' || h)::uuid,
         md5('c' || h || '-' || (1 + n % 8))::uuid,
         (array['Supermarket', 'Bus pass', 'Bakery', 'Fuel', 'Pharmacy', 'Cinema', 'Coffee', 'Hardware store'])[1 + n % 8] || ' #' || n,
         round((1 + random() * 200)::numeric, 2),
         date '2026-11-30' - (random() * 1825)::int,
         'perf-u' || (2 * h - n % 2),
         'perf-u' || (2 * h - n % 2)
  from generate_series(1, ${HOUSEHOLDS}) h, generate_series(1, ${EXPENSES_PER_HOUSEHOLD}) n;

-- The heavy household: 10 years.
insert into expense (household_id, category_id, title, amount, spent_on, paid_by_user_id, created_by_user_id)
  select md5('h1')::uuid, md5('c1-' || (1 + n % 8))::uuid,
         (array['Supermarket', 'Bus pass', 'Bakery', 'Fuel'])[1 + n % 4] || ' #' || n,
         round((1 + random() * 200)::numeric, 2), date '2026-11-30' - (random() * 3650)::int, 'perf-u1', 'perf-u1'
  from generate_series(1, ${HEAVY_EXTRA_EXPENSES}) n;

-- Notifications: most of them read long ago, a few unread.
insert into notification (household_id, user_id, type, title, read_at)
  select md5('h' || ((u + 1) / 2))::uuid, 'perf-u' || u, 'budget', 'Budget alert ' || n,
         case when n % 10 = 0 then null else now() end
  from generate_series(1, ${HOUSEHOLDS * 2}) u, generate_series(1, ${NOTIFICATIONS_PER_USER}) n;

analyze;
`;

const HOME = "md5('h1')::uuid";
const QUERIES: { title: string; sql: string }[] = [
  {
    title: "Dashboard: this month's expenses (services/expenses.ts listExpenses)",
    sql: `select "expense"."id", "expense"."title", "expense"."amount", "expense"."spent_on", "expense"."category_id", "category"."name", "user"."name"
      from "expense" inner join "category" on "category"."id" = "expense"."category_id" left join "user" on "user"."id" = "expense"."paid_by_user_id"
      where ("expense"."household_id" = ${HOME} and "expense"."spent_on" >= '2026-11-01' and "expense"."spent_on" < '2026-12-01')
      order by "expense"."spent_on" desc, "expense"."created_at" desc`,
  },
  {
    title: "Transactions: search 'bus' this month, by amount (searchExpenses, rows)",
    sql: `select "expense"."id", "expense"."title", "expense"."amount", "expense"."spent_on", "category"."name", "user"."name"
      from "expense" inner join "category" on "category"."id" = "expense"."category_id" left join "user" on "user"."id" = "expense"."paid_by_user_id"
      where ("expense"."household_id" = ${HOME} and "expense"."spent_on" >= '2026-11-01' and "expense"."spent_on" <= '2026-11-30' and "expense"."title" ilike '%bus%')
      order by "expense"."amount" desc, "expense"."created_at" desc, "expense"."id" desc limit 25`,
  },
  {
    title: "Transactions: search 'bus' over ALL time (searchExpenses, count + total)",
    sql: `select count(*), coalesce(sum("amount"), 0) from "expense"
      where ("expense"."household_id" = ${HOME} and "expense"."title" ilike '%bus%')`,
  },
  {
    title: "Transactions: all time, newest first, page 40 (OFFSET pagination)",
    sql: `select "expense"."id", "expense"."title", "expense"."amount", "expense"."spent_on", "category"."name", "user"."name"
      from "expense" inner join "category" on "category"."id" = "expense"."category_id" left join "user" on "user"."id" = "expense"."paid_by_user_id"
      where "expense"."household_id" = ${HOME}
      order by "expense"."spent_on" desc, "expense"."created_at" desc, "expense"."id" desc limit 25 offset 975`,
  },
  {
    title: "Every page: unread notification badge (services/notifications.ts)",
    sql: `select count(*) from "notification"
      where (("notification"."user_id" = 'perf-u1' and "notification"."household_id" = ${HOME}) and "notification"."read_at" is null)`,
  },
  // Read the scan under "Update": it should be an index scan on expense_paid_by_user_idx (finding the rows,
  // which grows with the TABLE), not a Seq Scan. The total is mostly rewriting this heavy user's own
  // 19,500 rows, which no index can avoid.
  {
    title: "Deleting a user: what ON DELETE SET NULL on expense.paid_by_user_id runs",
    sql: `update "expense" set "paid_by_user_id" = null where "paid_by_user_id" = 'perf-u1'`,
  },
];

const ms = (start: number) => `${Math.round(performance.now() - start)} ms`;

await client.connect();
try {
  await client.query("begin");
  const seeding = performance.now();
  process.stdout.write(`Seeding ${HOUSEHOLDS * EXPENSES_PER_HOUSEHOLD + HEAVY_EXTRA_EXPENSES} expenses (rolled back afterwards)... `);
  await client.query(SEED);
  console.log(ms(seeding));

  for (const { title, sql } of QUERIES) {
    // One at a time on purpose: the seeded rows only exist inside this connection's open transaction.
    // eslint-disable-next-line no-await-in-loop
    const { rows } = await client.query(`explain (analyze, buffers) ${sql}`);
    console.log(`\n━━ ${title}\n${rows.map(row => row["QUERY PLAN"]).join("\n")}`);
  }
} finally {
  await client.query("rollback");
  await client.end();
  console.log("\nRolled back: the test database is as it was.");
}
