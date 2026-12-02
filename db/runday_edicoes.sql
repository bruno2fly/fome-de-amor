-- History of edits organizers make to registrations in the dashboard:
-- one row per save, with the before/after of each changed field.
create table if not exists public.runday_edicoes (
  id          bigserial primary key,
  order_id    text not null references public.runday_registrations(order_id) on delete cascade,
  mudancas    jsonb not null,           -- { campo: { de: ..., para: ... } }
  created_at  timestamptz not null default now()
);
create index if not exists runday_edicoes_order_idx on public.runday_edicoes (order_id, created_at desc);
alter table public.runday_edicoes enable row level security;

alter table public.runday_registrations add column if not exists editado_em timestamptz;
