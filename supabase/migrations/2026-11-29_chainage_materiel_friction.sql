-- =====================================================================
-- V1.14 — chaînage de tâches (F9), matériel (F10), lieux de rangement (F11)
--
-- À lancer AVANT de déployer l'appli 1.14.0 : tout est ajouté (aucune colonne
-- retirée, aucune ligne modifiée), l'appli 1.13 continue donc de fonctionner.
-- Peut être relancé sans casse.
--
-- Supabase > SQL Editor > New query, coller, « Run ». Le dernier résultat doit afficher « true » partout.
-- =====================================================================

-- ---------- F9 : une tâche en déclenche une autre ----------------------------
-- suivante_id      : la tâche qui apparaît quand celle-ci est faite (supprimée, le lien tombe)
-- suite_delai_min  : au bout de combien de minutes (0 = tout de suite ; la nuit, le matin suivant)
-- suite_seule      : cette tâche n'a pas de rythme à elle : elle n'existe que déclenchée
-- declenchee_le    : à partir de quand la suite apparaît ; posé par l'origine, effacé quand la suite est faite
alter table menage_taches add column if not exists suivante_id uuid references menage_taches(id) on delete set null;
alter table menage_taches add column if not exists suite_delai_min integer
  check (suite_delai_min is null or suite_delai_min between 0 and 10080);
alter table menage_taches add column if not exists suite_seule boolean;
alter table menage_taches add column if not exists declenchee_le timestamptz;

create index if not exists menage_taches_suivante on menage_taches (suivante_id) where suivante_id is not null;

-- ---------- F11 : où c'est rangé ---------------------------------------------
-- null ou vide = on ne sait pas. Renseigné seulement quand ça coince, jamais obligatoire.
alter table menage_produits add column if not exists lieu text;

-- ---------- F10 : matériel durable ------------------------------------------------
-- Une ligne n'existe qu'une fois son lieu dit (matériel du catalogue) ou s'il est créé à la main.
create table if not exists menage_materiel (
  id       uuid primary key default gen_random_uuid(),
  foyer_id uuid not null references menage_foyers(id) on delete cascade,
  cle      text,                       -- clé du catalogue (src/lib/materiel.ts), null pour un matériel maison
  nom      text not null,
  icone    text not null,
  lieu     text,
  cree_le  timestamptz not null default now()
);

create unique index if not exists menage_materiel_cle on menage_materiel (foyer_id, cle) where cle is not null;
create index if not exists menage_materiel_foyer on menage_materiel (foyer_id);

alter table menage_materiel enable row level security;
drop policy if exists mon_foyer on menage_materiel;
create policy mon_foyer on menage_materiel for all to authenticated
  using (foyer_id = (select menage_mon_foyer())) with check (foyer_id = (select menage_mon_foyer()));
revoke all on menage_materiel from anon;
grant select, insert, update, delete on menage_materiel to authenticated;

notify pgrst, 'reload schema';

-- ---------- Vérification : tout doit afficher « true » -------------------------------
select
  (select count(*) = 4 from information_schema.columns
    where table_schema = 'public' and table_name = 'menage_taches'
      and column_name in ('suivante_id', 'suite_delai_min', 'suite_seule', 'declenchee_le')) as chainage_ok,
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'menage_produits' and column_name = 'lieu') as lieu_ok,
  to_regclass('public.menage_materiel') is not null as materiel_ok,
  (select relrowsecurity from pg_class where oid = 'public.menage_materiel'::regclass) as rls_ok;
