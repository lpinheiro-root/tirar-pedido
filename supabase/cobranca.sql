-- Cobrança: e-mail de cobrança dos títulos vencidos (aba Cobrança).
alter table public.representantes
  add column if not exists acesso_cobranca boolean not null default false;

-- E-mail do cliente trocado no sistema (vale no lugar do e-mail do cadastro do ORGM).
create table if not exists public.cobranca_emails (
  cliente_cod text primary key,
  emails text not null,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

-- Cada e-mail de cobrança enviado (ou que falhou).
create table if not exists public.cobranca_envios (
  id bigserial primary key,
  cliente_cod text not null,
  cliente text not null,
  emails text not null,
  titulos jsonb not null default '[]'::jsonb,
  qtd int not null default 0,
  total numeric(14,2) not null default 0,
  assunto text,
  ok boolean not null default true,
  erro text,
  enviado_por text,
  enviado_em timestamptz not null default now()
);
create index if not exists cobranca_envios_cliente on public.cobranca_envios (cliente_cod, enviado_em desc);

alter table public.cobranca_emails enable row level security;
alter table public.cobranca_envios enable row level security;

-- O Supabase novo não dá permissão automática nas tabelas criadas pelo SQL: libera para o sistema (service_role).
grant select, insert, update, delete on public.cobranca_emails, public.cobranca_envios to service_role;
grant usage, select on sequence public.cobranca_envios_id_seq to service_role;
notify pgrst, 'reload schema';

-- Texto padrão do e-mail de cobrança (uma linha só, editada na tela).
create table if not exists public.cobranca_modelo (
  id int primary key default 1 check (id = 1),
  assunto text not null,
  texto text not null,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);
alter table public.cobranca_modelo enable row level security;
grant select, insert, update, delete on public.cobranca_modelo to service_role;
notify pgrst, 'reload schema';
