-- Banco Inter (Pix Automático) como segundo banco das assinaturas.
-- Colunas novas com padrão: as linhas do Mercado Pago continuam iguais.

alter table public.subscriptions
  add column if not exists provider text not null default 'mercadopago',
  add column if not exists inter_id_rec text,
  add column if not exists inter_first_txid text;

alter table public.subscriptions drop constraint if exists subscriptions_provider_check;
alter table public.subscriptions add constraint subscriptions_provider_check check (provider in ('mercadopago', 'inter'));
create unique index if not exists subscriptions_inter_id_rec_key on public.subscriptions (inter_id_rec);

-- Para o Inter, mp_payment_id guarda o txid da cobrança (identificador único no banco).
alter table public.payments
  add column if not exists provider text not null default 'mercadopago',
  add column if not exists due_date date;

alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('mercadopago', 'inter'));
