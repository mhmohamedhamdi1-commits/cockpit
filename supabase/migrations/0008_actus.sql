-- =====================================================================================
-- Cockpit v4 — briefing d'actualités du matin
--   • actus   : titres + liens des flux RSS publics (communs à tous les comptes, non personnels), écrits par la fonction « rappels »
--   • marches : derniers cours des indices et devises (CAC 40, S&P 500, Nasdaq, EUR/MAD, EUR/USD)
--   • paramètres par défaut du briefing (notification, catégories, centres d'intérêt)
-- Lecture seule pour les utilisateurs connectés avec MFA ; l'écriture est réservée au rôle de service. Rejouable.
-- =====================================================================================
create table if not exists public.actus (
  id bigint generated always as identity primary key,
  source text not null,
  categorie text not null check (categorie in ('politique', 'sport', 'finance', 'immobilier', 'fiscalite', 'maroc', 'tech')),
  titre text not null,
  lien text not null,
  resume text not null default '',
  publie timestamptz not null,
  fetched_at timestamptz not null default now()
);
create unique index if not exists actus_lien_uq on public.actus (lien);
create index if not exists actus_cat_publie on public.actus (categorie, publie desc);
create index if not exists actus_publie on public.actus (publie desc);

create table if not exists public.marches (
  code text primary key,
  label text not null,
  prix numeric(20, 8) not null,
  veille numeric(20, 8),
  devise text not null default '',
  maj timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['actus', 'marches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists read_all on public.%I', t);
    execute format('create policy read_all on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists mfa on public.%I', t);
    execute format('create policy mfa on public.%I as restrictive for select to authenticated using ((select auth.jwt() ->> ''aal'') = ''aal2'')', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to service_role;

-- Purge des vieilles actualités (appelée par la fonction « rappels » après chaque collecte)
create or replace function public.ck_purge_actus() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  delete from public.actus where publie < now() - interval '10 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.ck_purge_actus() from public, anon, authenticated;
grant execute on function public.ck_purge_actus() to service_role;

-- ---------- Paramètres par défaut (comptes existants et nouveaux) ----------
create or replace function public.ck_seed_defaults(p_uid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('cockpit.device', 'mise à jour v4', true);
  insert into public.params (user_id, cle, valeur, libelle)
  select p_uid, v.cle, v.valeur, v.libelle from (values
    ('notif_elec', 'Oui', 'Rappeler de payer la facture d''électricité du 1er au 3 de chaque mois'),
    ('notif_elec_debut', '1', 'Premier jour du mois du rappel d''électricité'),
    ('notif_elec_fin', '3', 'Dernier jour du mois du rappel d''électricité'),
    ('notif_imports', 'Oui', 'Rappeler les opérations importées en attente de validation'),
    ('notif_declarations', 'Oui', 'Rappeler les échéances de déclaration et de paiement des entreprises'),
    ('notif_actus', 'Oui', 'Briefing du matin : politique, sport, finance… liés à tes projets'),
    ('actus_categories', 'politique,sport,finance,immobilier,fiscalite,maroc,tech', 'Catégories du briefing du matin'),
    ('actus_interets', 'LVMH, luxe, Maroc, immobilier, micro-entreprise, URSSAF, impôt sur le revenu, loi de finances, CAC 40, intelligence artificielle, football', 'Mots-clés qui font remonter un article dans le briefing')
  ) as v(cle, valeur, libelle)
  where not exists (select 1 from public.params x where x.user_id = p_uid and x.cle = v.cle);
  insert into public.categories (user_id, activite, sens, groupe, nature, icone, categorie)
  select p_uid, g.a, g.s, g.grp, g.n, split_part(c.i, '|', 1), split_part(c.i, '|', 2)
  from (values
    ('Perso','Revenu','Revenus','Courant', array['🏢|Dividendes','🏦|Remboursement','🔁|Virement reçu']),
    ('Perso','Dépense','Autres','Courant', array['🔁|Virement émis']),
    ('Perso','Dépense','Impôts & frais admin','Courant', array['🏛️|Impôt sur le revenu']),
    ('Entreprise','Revenu','Revenus','Courant', array['🧾|Prestations','➕|Autres produits']),
    ('Entreprise','Revenu','Financement','Financement', array['🧾|TVA collectée','💰|Apport en compte courant','🤝|Emprunt']),
    ('Entreprise','Dépense','Charges','Courant', array['🏛️|Cotisations URSSAF','🏛️|Cotisations sociales dirigeant','🏛️|CFE & taxes','💻|Logiciels & abonnements','🖥️|Matériel','📒|Comptable & banque','🚆|Déplacements pro','🛡️|Assurance pro','🍽️|Repas & réceptions','➖|Autres frais pro']),
    ('Entreprise','Dépense','Rémunération','Courant', array['💶|Salaire dirigeant']),
    ('Entreprise','Dépense','Impôts','Courant', array['🏛️|Impôt sur les sociétés','🏛️|Versement libératoire (IR)']),
    ('Entreprise','Dépense','Financement','Financement', array['🧾|TVA reversée','💸|Dividendes versés','↩️|Remboursement compte courant','🤝|Remboursement emprunt'])
  ) as g(a, s, grp, n, items) cross join lateral unnest(g.items) as c(i)
  where not exists (select 1 from public.categories x where x.user_id = p_uid and x.activite = g.a and x.sens = g.s and x.categorie = split_part(c.i, '|', 2));
end $$;

-- Comptes existants : paramètres du briefing
do $$
declare u record;
begin
  for u in select distinct user_id from public.params loop perform public.ck_seed_defaults(u.user_id); end loop;
end $$;
