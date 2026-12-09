-- Adds shirt sizes Baby Look P and Baby Look M. Widening only: existing rows stay valid.
alter table public.runday_registrations drop constraint if exists runday_registrations_tamanho_check;
alter table public.runday_registrations add constraint runday_registrations_tamanho_check
  check (tamanho in ('8', 'PP', 'P', 'M', 'G', 'GG', 'XG', 'Baby Look P', 'Baby Look M'));
