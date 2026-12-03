-- RO Auditor schema (phase 2: persistence). v0.1 of the app runs stateless.
create extension if not exists vector;
create extension if not exists pgcrypto;

create table shops (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table repair_orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid references shops(id),
  ro_number text not null,
  version text not null default 'E01',          -- E01, S01, S02...
  vin text,
  year int,
  make text,
  model text,
  insurer text,
  labor_rates jsonb not null default '{}',
  paint_material_rate numeric(10,2),
  totals jsonb,
  flags jsonb not null default '{}',
  parse_status text not null default 'ok' check (parse_status in ('ok', 'review_parse', 'unverified')),
  parse_issues jsonb not null default '[]',
  pdf_path text,                                 -- storage path of the original PDF
  created_at timestamptz not null default now(),
  unique (shop_id, ro_number, version)
);
create index on repair_orders (insurer);
create index on repair_orders (make, year);

create table ro_lines (
  id uuid primary key default gen_random_uuid(),
  ro_id uuid not null references repair_orders(id) on delete cascade,
  line_no int not null,
  section text,
  op text not null,
  description text not null,
  part_number text,
  part_price numeric(12,2),
  labor_hours numeric(6,1),
  paint_hours numeric(6,1),
  labor_type text,
  amount numeric(12,2),
  -- normalized
  panel text,
  side text,
  is_component boolean not null default false,
  tags text[] not null default '{}',
  value numeric(12,2) not null default 0,
  unique (ro_id, line_no)
);
create index on ro_lines using gin (tags);

create table sources (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null check (kind in ('scrs', 'p_pages', 'deg', 'oem_statement', 'icar', 'internal')),
  url text,
  make text,
  license_note text,                             -- what we may store: link + summary, never third-party text
  summary text,
  embedding vector(1024),
  created_at timestamptz not null default now()
);

create table rules (
  id text primary key,
  definition jsonb not null,                     -- same shape as rules/core.json
  source_id uuid references sources(id),
  verified boolean not null default false,
  verified_by text,
  verified_at timestamptz,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- OEM procedures downloaded under the shop's own subscription, tied to one RO.
create table ro_documents (
  id uuid primary key default gen_random_uuid(),
  ro_id uuid not null references repair_orders(id) on delete cascade,
  title text not null,
  origin text not null,                          -- e.g. bmwtechinfo.bmwgroup.com
  downloaded_at timestamptz not null,
  storage_path text not null
);

create table findings (
  id uuid primary key default gen_random_uuid(),
  ro_id uuid not null references repair_orders(id) on delete cascade,
  finding_key text not null,                     -- rule id or rule:panel:side
  rule_id text references rules(id),
  origin text not null check (origin in ('rule', 'history', 'ai')),
  trigger_lines int[] not null default '{}',
  suggested_line jsonb not null,
  amount numeric(12,2),
  pay_probability numeric(4,2),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'dismissed')),
  dismiss_reason text,
  decided_by text,
  decided_at timestamptz,
  attested_performed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (ro_id, finding_key)
);

-- What the insurer did with each approved finding. Feeds pay probability.
create table outcomes (
  id uuid primary key default gen_random_uuid(),
  finding_id uuid not null references findings(id) on delete cascade,
  result text not null check (result in ('submitted', 'paid', 'partial', 'denied')),
  amount_paid numeric(12,2),
  note text,
  recorded_at timestamptz not null default now()
);

create view rule_pay_stats as
select
  lower(ro.insurer) as insurer,
  f.rule_id,
  count(*) filter (where o.result in ('paid', 'partial')) as paid,
  count(*) filter (where o.result = 'denied') as denied,
  coalesce(sum(o.amount_paid), 0) as dollars_paid
from outcomes o
join findings f on f.id = o.finding_id
join repair_orders ro on ro.id = f.ro_id
group by 1, 2;

alter table repair_orders enable row level security;
alter table ro_lines enable row level security;
alter table ro_documents enable row level security;
alter table findings enable row level security;
alter table outcomes enable row level security;
-- Policies are added with auth in phase 2; until then only the service role reads these tables.
