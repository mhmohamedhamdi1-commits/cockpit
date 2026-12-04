-- =====================================================================================
-- 0012 — Deux applications seulement : Finance (perso) et Finance Immo.
-- Supprime l'activité Entreprise et les modules Impôt, Objectifs, Actualités, Conseils (clients, factures, déclarations…).
-- IMPORTANT : cette migration est rejouée à chaque déploiement APRÈS les anciennes (qui recréent ces objets) ; elle est
-- idempotente et doit rester la dernière de la liste de tools/cloud/deploy.mjs. Sauvegarde préalable : tools/cloud/backup-all.mjs.
-- =====================================================================================

-- ---------- 1. Données des fonctions supprimées ----------
select set_config('cockpit.device', 'suppression Cockpit/Pro', true);
delete from public.tx where activite in ('Entreprise', 'Freelance');
delete from public.recurring where activite in ('Entreprise', 'Freelance');
delete from public.import_lignes where activite in ('Entreprise', 'Freelance');
delete from public.categories where activite in ('Entreprise', 'Freelance');
delete from public.rappels where categorie in ('Entreprise', 'Freelance');
delete from public.projets where type = 'Entreprise';          -- les adhésions (projet_membres) suivent en cascade
delete from public.params where cle in ('micro_debut', 'seuil_micro', 'seuil_tva', 'seuil_tva_maj', 'taux_cotis', 'taux_cfp', 'taux_provision',
  'notif_factures', 'notif_jours', 'notif_provision', 'notif_declarations', 'notif_actus', 'actus_categories', 'actus_interets',
  'reco_profil', 'reco_mois_precaution', 'reco_annonces', 'migr_v3_entreprise');
delete from public.change_log where tbl in ('clients', 'invoices', 'objectifs', 'fiscal', 'declarations', 'ia_config', 'actus', 'marches', 'reco_cache');
delete from public.notif_log where key ~ '^(factures_|jours:|decl:|provision:|briefing:|seuil_|recurrents:projets)';

-- ---------- 2. Tables supprimées ----------
drop function if exists public.ck_purge_actus();
drop table if exists public.clients, public.invoices, public.objectifs, public.fiscal, public.bareme_fiscal, public.declarations,
  public.actus, public.marches, public.reco_cache, public.ia_config cascade;

-- ---------- 3. Contraintes ----------
alter table public.tx drop constraint if exists tx_activite_check;
alter table public.tx add constraint tx_activite_check check (activite in ('Perso', 'Immobilier'));
do $$ begin
  if to_regclass('public.push_subscriptions') is not null then   -- (créée par 0003_platform, absente des bases de test)
    delete from public.push_subscriptions where app in ('full', 'pro');
    alter table public.push_subscriptions drop constraint if exists push_subscriptions_app_chk;
    alter table public.push_subscriptions alter column app set default 'perso';
    alter table public.push_subscriptions add constraint push_subscriptions_app_chk check (app in ('perso', 'immo'));
  end if;
end $$;

-- ---------- 4. Fonctions sans les tables supprimées ----------
create or replace function public.ck_legacy(p_data jsonb) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare t text; arr jsonb;
begin
  -- anciennes sauvegardes / classeurs : les lignes des activités supprimées (Entreprise, Freelance) sont écartées
  foreach t in array array['tx', 'categories', 'recurring', 'import_lignes'] loop
    continue when jsonb_typeof(p_data -> t) is distinct from 'array';
    select coalesce(jsonb_agg(r), '[]'::jsonb) into arr from jsonb_array_elements(p_data -> t) r
     where coalesce(r ->> 'activite', 'Perso') not in ('Entreprise', 'Freelance');
    p_data := jsonb_set(p_data, array[t], arr);
  end loop;
  if jsonb_typeof(p_data -> 'projets') = 'array' then
    select coalesce(jsonb_agg(r), '[]'::jsonb) into arr from jsonb_array_elements(p_data -> 'projets') r where coalesce(r ->> 'type', 'Immobilier') <> 'Entreprise';
    p_data := jsonb_set(p_data, array['projets'], arr);
  end if;
  return p_data;
end $$;

create or replace function public.ck_fix(p_uid uuid, p_tbl text, j jsonb) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare d date; m numeric; dev text; tx numeric; nat text; n int; j2 int; v_proj uuid; v_pad int; v_code text;
begin
  dev := public.ck_dev(j ->> 'devise');
  if p_tbl = 'tx' then
    d := public.ck_date(j ->> 'date');
    if d is null then perform public.ck_err('date invalide'); end if;
    m := public.ck_num(j ->> 'montant');
    if m is null or m <= 0 then perform public.ck_err('le montant doit être supérieur à 0'); end if;
    if coalesce(j ->> 'activite', '') not in ('Perso', 'Immobilier') then perform public.ck_err('activité invalide'); end if;
    if coalesce(j ->> 'sens', '') not in ('Revenu', 'Dépense') then perform public.ck_err('sens invalide'); end if;
    if btrim(coalesce(j ->> 'categorie', '')) = '' then perform public.ck_err('choisis une catégorie'); end if;
    m := round(m, 2);
    tx := public.ck_num(j ->> 'taux');
    if dev = 'EUR' then tx := 1;
    elsif tx is null or tx <= 0 or tx = 1 then
      tx := public.ck_rate(p_uid, dev, d);
      if tx is null then perform public.ck_err('taux de change ' || dev || '/EUR indisponible pour le moment'); end if;
    end if;
    nat := nullif(j ->> 'nature', '');
    if nat is null then
      select c.nature into nat from public.categories c
      where c.user_id = p_uid and c.activite = j ->> 'activite' and c.sens = j ->> 'sens' and c.categorie = btrim(j ->> 'categorie') and c.deleted_at is null;
    end if;
    if coalesce(nat, '') not in ('Courant', 'Investissement', 'Financement') then nat := 'Courant'; end if;
    return j || jsonb_build_object('date', d, 'montant', m, 'devise', dev, 'taux', tx, 'montant_eur', round(m * tx, 2), 'nature', nat,
      'periode', coalesce(nullif(j ->> 'periode', ''), to_char(d, 'YYYY-MM')), 'libelle', btrim(coalesce(j ->> 'libelle', '')),
      'categorie', btrim(j ->> 'categorie'));

  elsif p_tbl = 'snapshots' then
    d := public.ck_date(j ->> 'date');
    if d is null then perform public.ck_err('date invalide'); end if;
    m := coalesce(public.ck_num(j ->> 'solde'), 0);
    tx := public.ck_rate(p_uid, dev, d);
    if tx is null then perform public.ck_err('taux de change ' || dev || '/EUR indisponible pour le moment'); end if;
    return j || jsonb_build_object('date', d, 'devise', dev, 'solde_eur', round(m * tx, 2));

  elsif p_tbl = 'tenants' then
    if btrim(coalesce(j ->> 'nom', '')) = '' or coalesce(j ->> 'lot', '') = '' then perform public.ck_err('nom et lot obligatoires'); end if;
    return j || jsonb_build_object('nom', btrim(j ->> 'nom'));

  elsif p_tbl = 'recurring' then
    if coalesce(public.ck_num(j ->> 'montant'), 0) <= 0 or coalesce(j ->> 'categorie', '') = '' or btrim(coalesce(j ->> 'libelle', '')) = '' then
      perform public.ck_err('libellé, catégorie et montant obligatoires');
    end if;
    j2 := coalesce(public.ck_num(j ->> 'jour'), 1)::int;
    return j || jsonb_build_object('jour', case when j2 between 1 and 31 then j2 else 1 end,
      'actif', case when j ->> 'actif' = 'Non' then 'Non' else 'Oui' end, 'devise', dev, 'libelle', btrim(j ->> 'libelle'));

  elsif p_tbl = 'accounts' then
    if btrim(coalesce(j ->> 'nom', '')) = '' then perform public.ck_err('nom du compte obligatoire'); end if;
    return j || jsonb_build_object('nom', btrim(j ->> 'nom'), 'devise', dev);

  elsif p_tbl = 'lots' then
    if btrim(coalesce(j ->> 'nom', '')) = '' then perform public.ck_err('nom du lot obligatoire'); end if;
    j := j || jsonb_build_object('nom', btrim(j ->> 'nom'));
    if btrim(coalesce(j ->> 'code', '')) = '' then
      -- code incrémental dans le projet : dernier code numérique + 1 (sur 2 chiffres au minimum)
      v_proj := public.ck_uuid(j ->> 'projet_id');
      select coalesce(max(code::int), -1) + 1, greatest(2, coalesce(max(length(code)) filter (where code ~ '^\d+$'), 2))
        into n, v_pad
        from public.lots where user_id = p_uid and deleted_at is null and projet_id is not distinct from v_proj and code ~ '^\d{1,9}$'
         and id is distinct from public.ck_uuid(j ->> 'id');
      v_code := lpad(n::text, v_pad, '0');
      j := j || jsonb_build_object('code', v_code);
    end if;
    return j;

  elsif p_tbl = 'ordres' then
    d := public.ck_date(j ->> 'date');
    if d is null then perform public.ck_err('date invalide'); end if;
    if btrim(coalesce(j ->> 'symbole', '')) = '' then perform public.ck_err('choisis un titre'); end if;
    if coalesce(j ->> 'sens', '') not in ('Achat', 'Vente', 'Dividende') then perform public.ck_err('sens invalide'); end if;
    m := coalesce(public.ck_num(j ->> 'quantite'), 0);
    if j ->> 'sens' in ('Achat', 'Vente') and m <= 0 then perform public.ck_err('la quantité doit être supérieure à 0'); end if;
    if coalesce(public.ck_num(j ->> 'prix'), -1) < 0 then perform public.ck_err('prix invalide'); end if;
    return j || jsonb_build_object('date', d, 'symbole', upper(btrim(j ->> 'symbole')), 'devise', upper(coalesce(nullif(j ->> 'devise', ''), 'EUR')),
      'type', case when j ->> 'type' in ('Action', 'ETF', 'Fonds', 'Obligation', 'Crypto', 'Autre') then j ->> 'type' else 'Action' end,
      'secteur', left(btrim(coalesce(j ->> 'secteur', '')), 60));

  elsif p_tbl = 'rappels' then
    if btrim(coalesce(j ->> 'titre', '')) = '' then perform public.ck_err('titre du rappel obligatoire'); end if;
    d := public.ck_date(j ->> 'date');
    if d is null then perform public.ck_err('date d''échéance invalide'); end if;
    return j || jsonb_build_object('titre', btrim(j ->> 'titre'), 'date', d,
      'frequence', case when j ->> 'frequence' in ('Une fois', 'Mensuel', 'Trimestriel', 'Annuel') then j ->> 'frequence' else 'Une fois' end,
      'avance', greatest(0, coalesce(public.ck_num(j ->> 'avance'), 0)::int),
      'actif', case when j ->> 'actif' = 'Non' then 'Non' else 'Oui' end);

  elsif p_tbl = 'import_lignes' then
    d := public.ck_date(j ->> 'date');
    if d is null then perform public.ck_err('date invalide'); end if;
    m := public.ck_num(j ->> 'montant');
    if m is null or m = 0 then perform public.ck_err('montant nul ou illisible'); end if;
    if btrim(coalesce(j ->> 'hash', '')) = '' then perform public.ck_err('empreinte de la ligne manquante'); end if;
    return j || jsonb_build_object('date', d, 'montant', round(m, 2), 'devise', dev,
      'statut', case when j ->> 'statut' in ('attente', 'valide', 'ignore') then j ->> 'statut' else 'attente' end,
      'activite', case when j ->> 'activite' in ('Perso', 'Immobilier') then j ->> 'activite' else 'Perso' end);

  end if;
  return j;
end $$;

create or replace function public.ck_fix_projet(p_uid uuid, p_tbl text, j jsonb) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare v uuid;
begin
  if p_tbl = 'projets' then
    if btrim(coalesce(j ->> 'nom', '')) = '' then perform public.ck_err('nom du projet obligatoire'); end if;
    if coalesce(j ->> 'type', 'Immobilier') not in ('Immobilier') then perform public.ck_err('type de projet invalide'); end if;
    if jsonb_typeof(coalesce(j -> 'meta', '{}'::jsonb)) <> 'object' then perform public.ck_err('paramètres du projet invalides'); end if;
    return j || jsonb_build_object('nom', btrim(j ->> 'nom'), 'part', least(1, greatest(0, coalesce(public.ck_num(j ->> 'part'), 1))),
      'devise', public.ck_dev(j ->> 'devise'), 'type', coalesce(nullif(j ->> 'type', ''), 'Immobilier'), 'meta', coalesce(j -> 'meta', '{}'::jsonb));
  end if;
  if p_tbl not in ('lots', 'tenants', 'tx', 'recurring', 'import_lignes') then return j; end if;
  v := public.ck_uuid(j ->> 'projet_id');
  if v is null and p_tbl in ('tenants', 'tx', 'recurring') and coalesce(j ->> 'lot', '') <> '' and (p_tbl = 'tenants' or j ->> 'activite' = 'Immobilier') then
    select projet_id into v from public.lots where user_id = p_uid and nom = j ->> 'lot' and deleted_at is null limit 1;
  end if;
  if v is not null and not exists (select 1 from public.projets where id = v and user_id = p_uid and deleted_at is null) then
    perform public.ck_err('projet introuvable ou accessible en lecture seule');
  end if;
  if p_tbl in ('tx', 'recurring', 'import_lignes') and coalesce(j ->> 'activite', '') not in ('Immobilier') then v := null; end if;
  return j || jsonb_build_object('projet_id', v);
end $$;

create or replace function public.ck_cascade(p_uid uuid, p_tbl text, p_old jsonb, p_new jsonb) returns void
language plpgsql set search_path = public, pg_temp as $$
declare o text := p_old ->> 'nom'; n text := p_new ->> 'nom';
begin
  -- un lot change de projet : ses locataires et opérations suivent
  if p_tbl = 'lots' and (p_old ->> 'projet_id') is distinct from (p_new ->> 'projet_id') then
    update public.tenants set projet_id = public.ck_uuid(p_new ->> 'projet_id') where user_id = p_uid and lot = o and deleted_at is null;
    update public.tx set projet_id = public.ck_uuid(p_new ->> 'projet_id') where user_id = p_uid and lot = o and activite = 'Immobilier' and deleted_at is null;
    update public.recurring set projet_id = public.ck_uuid(p_new ->> 'projet_id') where user_id = p_uid and lot = o and deleted_at is null;
  end if;
  if o is null or n is null or o = n then return; end if;
  if p_tbl = 'lots' then
    update public.tx set lot = n where user_id = p_uid and lot = o and deleted_at is null;
    update public.tenants set lot = n where user_id = p_uid and lot = o and deleted_at is null;
    update public.recurring set lot = n where user_id = p_uid and lot = o and deleted_at is null;
  elsif p_tbl = 'accounts' then
    update public.snapshots set compte = n where user_id = p_uid and compte = o and deleted_at is null;
  elsif p_tbl = 'tenants' then
    update public.tx set tiers = n where user_id = p_uid and activite = 'Immobilier' and tiers = o and deleted_at is null;
  end if;
end $$;

create or replace function public.ck_table_of(p_entity text) returns text language sql immutable set search_path = public, pg_temp as $$
  select case p_entity when 'tx' then 'tx' when 'lot' then 'lots' when 'tenant' then 'tenants' when 'recurring' then 'recurring' when 'account' then 'accounts'
    when 'snapshot' then 'snapshots' when 'rappel' then 'rappels' when 'projet' then 'projets' when 'ordre' then 'ordres'
    when 'ligne' then 'import_lignes' end
$$;

create or replace function public.ck_export(p_uid uuid) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
declare t text; v jsonb := '{}'::jsonb; a jsonb;
begin
  foreach t in array array['projets','tx','categories','lots','tenants','recurring','accounts','snapshots','params','rappels','ordres','import_lignes'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''user_id'' order by x.seq), ''[]'') from public.%I x where user_id = $1 and deleted_at is null', t)
      into a using p_uid;
    v := v || jsonb_build_object(t, a);
  end loop;
  return v;
end $$;

create or replace function public.ck_restore(p_uid uuid, p_data jsonb, p_label text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare t text; r jsonb; v_id uuid; keep uuid[]; cnt jsonb := '{}'::jsonb; n int; owner uuid; ex boolean;
begin
  perform public.ck_snapshot(p_uid, coalesce(p_label, 'Avant restauration'));
  perform set_config('cockpit.device', 'restauration', true);
  p_data := public.ck_legacy(p_data);
  foreach t in array array['projets','tx','categories','lots','tenants','recurring','accounts','snapshots','params','rappels','ordres','import_lignes'] loop
    continue when jsonb_typeof(p_data -> t) is distinct from 'array';
    keep := '{}'; n := 0;
    for r in select * from jsonb_array_elements(p_data -> t) loop
      v_id := public.ck_uuid(r ->> 'id');
      if v_id is null and t = 'params' then
        select id into v_id from public.params where user_id = p_uid and cle = r ->> 'cle';
      elsif v_id is null and t = 'categories' then
        select id into v_id from public.categories where user_id = p_uid and activite = r ->> 'activite' and sens = r ->> 'sens' and categorie = r ->> 'categorie';
      end if;
      owner := null;
      if v_id is not null then execute format('select user_id from public.%I where id = $1', t) into owner using v_id; end if;
      if owner is not null and owner <> p_uid then v_id := null; owner := null; end if;   -- jamais toucher les lignes d'un autre
      ex := owner is not null;
      r := (r - 'id' - 'user_id' - 'seq' - 'created_at' - 'updated_at' - 'version' - 'deleted_at')
           || case when v_id is not null then jsonb_build_object('id', v_id) else '{}'::jsonb end;
      v_id := public.ck_write(p_uid, t, r, ex);
      if ex then execute format('update public.%I set deleted_at = null where id = $1 and user_id = $2 and deleted_at is not null', t) using v_id, p_uid; end if;
      keep := keep || v_id; n := n + 1;
    end loop;
    execute format('update public.%I set deleted_at = now() where user_id = $1 and deleted_at is null and not (id = any($2))', t) using p_uid, keep;
    cnt := cnt || jsonb_build_object(t, n);
  end loop;
  return jsonb_build_object('ok', true, 'counts', cnt);
end $$;

create or replace function public.delete_my_account(p_confirm text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.ck_require_aal2(); t text;
begin
  if p_confirm is distinct from 'SUPPRIMER' then perform public.ck_err('confirmation manquante'); end if;
  delete from public.projet_membres where owner_id = v_uid or user_id = v_uid;
  foreach t in array array['projets','ordres','tx','categories','lots','tenants','recurring','accounts','snapshots','params','rappels','import_lignes','push_subscriptions','notif_log','restore_points','change_log'] loop
    execute format('delete from public.%I where user_id = $1', t) using v_uid;
  end loop;
  delete from auth.users where id = v_uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ck_seed_defaults(p_uid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform set_config('cockpit.device', 'mise à jour', true);
  insert into public.params (user_id, cle, valeur, libelle)
  select p_uid, v.cle, v.valeur, v.libelle from (values
    ('notif_elec', 'Oui', 'Rappeler de payer la facture d''électricité du 1er au 3 de chaque mois'),
    ('notif_elec_debut', '1', 'Premier jour du mois du rappel d''électricité'),
    ('notif_elec_fin', '3', 'Dernier jour du mois du rappel d''électricité'),
    ('notif_imports', 'Oui', 'Rappeler les opérations importées en attente de validation')
  ) as v(cle, valeur, libelle)
  where not exists (select 1 from public.params x where x.user_id = p_uid and x.cle = v.cle);
  insert into public.categories (user_id, activite, sens, groupe, nature, icone, categorie)
  select p_uid, g.a, g.s, g.grp, g.n, split_part(c.i, '|', 1), split_part(c.i, '|', 2)
  from (values
    ('Perso','Revenu','Revenus','Courant', array['🏢|Dividendes','🏦|Remboursement','🔁|Virement reçu']),
    ('Perso','Dépense','Autres','Courant', array['🔁|Virement émis']),
    ('Perso','Dépense','Impôts & frais admin','Courant', array['🏛️|Impôt sur le revenu'])
  ) as g(a, s, grp, n, items) cross join lateral unnest(g.items) as c(i)
  where not exists (select 1 from public.categories x where x.user_id = p_uid and x.activite = g.a and x.sens = g.s and x.categorie = split_part(c.i, '|', 2));
end $$;


create or replace function public.ck_seed(p_uid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.params where user_id = p_uid) then return; end if;
  perform set_config('cockpit.device', 'création du compte', true);
  insert into public.params (user_id, cle, valeur, libelle) values
    (p_uid, 'nom', '', 'Prénom affiché dans l''application'),
    (p_uid, 'taux_mad_eur', coalesce((select rtrim(rtrim(rate::text, '0'), '.') from public.fx_rates where pair = 'MAD/EUR' order by date desc limit 1), '0.093'), 'Taux de change : 1 MAD = x EUR (mis à jour chaque jour si le suivi automatique est activé)'),
    (p_uid, 'taux_auto', 'Oui', 'Mettre à jour automatiquement le taux MAD/EUR chaque jour (taux réel du marché)'),
    (p_uid, 'part_immo', '1', 'Ma part des biens immobiliers suivis, entre 0 et 1'),
    (p_uid, 'notif_heure', '8', 'Heure (Paris) du point du matin'),
    (p_uid, 'notif_loyers', 'Oui', 'Loyers en retard / à encaisser'),
    (p_uid, 'notif_loyer_jour', '5', 'Jour du mois à partir duquel un loyer non reçu est en retard'),
    (p_uid, 'notif_saisie', 'Oui', 'Rappel de saisie'),
    (p_uid, 'notif_saisie_jours', '3', 'Jours sans saisie avant le rappel'),
    (p_uid, 'notif_recurrents', 'Oui', 'Opérations récurrentes à générer'),
    (p_uid, 'notif_releve', 'Oui', 'Relevé de soldes de fin de mois'),
    (p_uid, 'notif_echeances', 'Oui', 'Échéances et rappels');
  insert into public.accounts (user_id, nom, devise, dispo, ordre) values
    (p_uid, 'Compte courant', 'EUR', 'Oui', 1), (p_uid, 'Épargne', 'EUR', 'Oui', 2);
  insert into public.categories (user_id, activite, sens, groupe, nature, icone, categorie)
  select p_uid, g.a, g.s, g.grp, g.n, split_part(c.i, '|', 1), split_part(c.i, '|', 2)
  from (values
    ('Perso','Dépense','Logement','Courant', array['🏠|Loyer','💡|Charges','🛡️|Assurance Habitation','🔧|Entretien & Bricolage']),
    ('Perso','Dépense','Mobilité','Courant', array['🚇|Transports en Commun','⛽|Carburant','🛠️|Entretien Véhicule','🚘|Assurance Auto','🅿️|Stationnement','🛣️|Autoroute']),
    ('Perso','Dépense','Alimentation','Courant', array['🛒|Courses','🍴|Restaurant','☕|Café']),
    ('Perso','Dépense','Santé & Bien-être','Courant', array['💊|Soins Médicaux','🏥|Assurance Santé','💈|Soin & Coiffure','🏃|Activité Sportive']),
    ('Perso','Dépense','Shopping & Loisirs','Courant', array['👕|Vêtements','🎬|Loisirs & Divertissements']),
    ('Perso','Dépense','Télécoms & abonnements','Courant', array['📱|Mobile','🌐|Internet','💻|Abonnements Numériques']),
    ('Perso','Dépense','Cadeaux & dons','Courant', array['🎁|Cadeaux','🤲|Dons']),
    ('Perso','Dépense','Impôts & frais admin','Courant', array['🏛️|Impôts','🧾|Taxes','🏦|Frais Bancaires','⚠️|Amendes']),
    ('Perso','Dépense','Voyages','Courant', array['✈️|Voyages']),
    ('Perso','Dépense','Équipement','Courant', array['☎️|Téléphone','🖥️|Ordinateur','🧺|Electroménager']),
    ('Perso','Dépense','Exceptionnel','Courant', array['🛋️|Meubles','🚙|Acquisition voiture']),
    ('Perso','Dépense','Investissements','Investissement', array['📈|La bourse','🏗️|Immobilier']),
    ('Perso','Dépense','Autres','Courant', array['❓|Autres']),
    ('Perso','Revenu','Revenus','Courant', array['💶|Salaire & primes','📈|Revenu boursier','🏘️|Revenu immobilier','📦|E-commerce','➕|Autres']),
    ('Immobilier','Revenu','Revenus','Courant', array['🏠|Loyer','💡|Charges refacturées']),
    ('Immobilier','Revenu','Investissement','Investissement', array['🔁|Remboursement travaux']),
    ('Immobilier','Revenu','Financement','Financement', array['💰|Apport en capital','🤝|Prêt reçu','🔑|Caution reçue']),
    ('Immobilier','Dépense','Exploitation','Courant', array['💡|Eau & électricité','🧹|Ménage','🔧|Entretien & bricolage','🧑‍💼|Agence & commissions','🧾|Taxes','🏦|Frais bancaires','🚗|Déplacements','📄|Administratif']),
    ('Immobilier','Dépense','Investissement','Investissement', array['🧱|Travaux','🏢|Acquisition']),
    ('Immobilier','Dépense','Financement','Financement', array['🤝|Remboursement prêt','🔑|Restitution caution','💸|Distribution aux associés'])
  ) as g(a, s, grp, n, items) cross join lateral unnest(g.items) as c(i);
  perform public.ck_seed_defaults(p_uid);
end $$;

revoke execute on function public.ck_legacy(jsonb), public.ck_seed_defaults(uuid) from public, anon, authenticated;
grant execute on function public.ck_seed_defaults(uuid) to service_role;
notify pgrst, 'reload schema';
