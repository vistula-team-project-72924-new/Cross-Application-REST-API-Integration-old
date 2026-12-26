begin;
create table if not exists public.desk_products (
  id integer generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 100),
  description text not null check (length(description) <= 500),
  "priceCents" integer not null check ("priceCents" between 0 and 100000000),
  stock integer not null check (stock between 0 and 1000000)
);
alter table public.desk_products enable row level security;
revoke all on public.desk_products from public, anon, authenticated;
grant select,insert,update,delete on public.desk_products to service_role;
grant usage on sequence public.desk_products_id_seq to service_role;

-- Optional starting inventory, only when empty.
insert into public.desk_products(name, description, "priceCents", stock)
select * from (values
  ('Canvas tote', 'Natural cotton with reinforced handles', 3490, 24),
  ('Studio headphones', 'Over-ear design with a braided cable', 14900, 8),
  ('Thermal bottle', 'Double-wall stainless steel, 500 ml', 5900, 16),
  ('Mechanical pencil', 'Aluminium barrel with 0.5 mm lead', 1850, 0)
) as sample where not exists (select from public.desk_products);
notify pgrst, 'reload schema';
commit;
