-- =====================================================================================
-- 0013 — Codes stables pour les catégories + rôles (les formules ne dépendent plus des libellés).
--   • categories.code  : identifiant immuable (ex. perso.dep.courses) ; seul le libellé (categorie) se modifie
--   • categories.role  : à quoi sert la catégorie dans les calculs (invest, impot, loyer, eau_elec…) ; null = défaut selon le libellé à la création, '' = aucun
--   • tx / recurring / import_lignes .categorie_code : lien par code ; categorie (libellé) reste une COPIE maintenue par le serveur
--     (lecture partagée d'un projet, anciens appareils, Excel). Renommer = 1 ligne de catégorie + cascade du libellé.
-- Rejouable, exécutée après 0012 à chaque déploiement.
-- =====================================================================================

alter table public.categories add column if not exists code text;
alter table public.categories add column if not exists role text;
alter table public.tx add column if not exists categorie_code text;
alter table public.recurring add column if not exists categorie_code text;
alter table public.import_lignes add column if not exists categorie_code text;

-- Le libellé n'est unique que parmi les catégories actives (on peut en renommer une vers le nom d'une supprimée)
drop index if exists public.categories_key_uq;
create unique index if not exists categories_key_uq on public.categories (user_id, activite, sens, categorie) where deleted_at is null;

-- ---------- Rôle par défaut d'une catégorie (utilisé UNE fois, à la création de la ligne) ----------
create or replace function public.ck_default_role(a text, s text, l text, g text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case
    when a = 'Perso' and s = 'Dépense' and lower(btrim(l)) in ('immobilier', 'la bourse', 'entreprise', 'ecommerce') then 'invest'
    when a = 'Perso' and s = 'Dépense' and btrim(l) ~* '^imp[oô]ts?($|[^a-zà-ÿ])' then 'impot'
    when a = 'Perso' and lower(btrim(l)) = 'ajustement de trésorerie' then 'ajustement'
    when a = 'Perso' and s = 'Dépense' and lower(g) = 'logement' then 'logement'
    when a = 'Perso' and s = 'Dépense' and lower(g) in ('voyages', 'exceptionnel', 'équipement') then 'exceptionnel'
    when a = 'Perso' and s = 'Revenu' and lower(btrim(l)) in ('salaire & primes', 'salaire', 'revenu entreprise') then 'rev_travail'
    when a = 'Perso' and s = 'Revenu' and (lower(btrim(l)) in ('revenu immobilier', 'loyer perçu') or lower(btrim(l)) ~ '^distribution($|[^a-zà-ÿ])') then 'rev_immo'
    when a = 'Perso' and s = 'Revenu' and lower(btrim(l)) in ('revenu boursier', 'dividendes') then 'rev_bourse'
    when a = 'Perso' and s = 'Revenu' and lower(btrim(l)) = 'football' then 'rev_football'
    when a = 'Perso' and s = 'Revenu' and lower(btrim(l)) in ('e-commerce', 'ecommerce') then 'rev_ecommerce'
    when a = 'Immobilier' and s = 'Revenu' and lower(btrim(l)) = 'loyer' then 'loyer'
    when a = 'Immobilier' and s = 'Revenu' and lower(btrim(l)) = 'charges refacturées' then 'charges_refact'
    when a = 'Immobilier' and s = 'Dépense' and lower(btrim(l)) = 'eau & électricité' then 'eau_elec'
    when a = 'Immobilier' and s = 'Revenu' and lower(btrim(l)) = 'prêt reçu' then 'pret'
    when a = 'Immobilier' and s = 'Dépense' and lower(btrim(l)) = 'remboursement prêt' then 'remb_pret'
    when a = 'Immobilier' and s = 'Revenu' and lower(btrim(l)) = 'apport en capital' then 'apport'
    when a = 'Immobilier' and s = 'Dépense' and lower(btrim(l)) = 'distribution aux associés' then 'distribution'
    when a = 'Immobilier' and s = 'Revenu' and lower(btrim(l)) = 'caution reçue' then 'caution_in'
    when a = 'Immobilier' and s = 'Dépense' and lower(btrim(l)) = 'restitution caution' then 'caution_out'
  end
$$;

create or replace function public.ck_slug(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select coalesce(nullif(trim(both '_' from regexp_replace(translate(replace(replace(lower(p), 'œ', 'oe'), 'æ', 'ae'),
    'àâäáãåéèêëíìîïóòôöõúùûüçñÿý', 'aaaaaaeeeeiiiiooooouuuucnyy'), '[^a-z0-9]+', '_', 'g')), ''), 'cat')
$$;

-- ---------- Une catégorie reçoit son code (et son rôle par défaut) à la création ----------
create or replace function public.ck_cat_code() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare base text; v text; n int := 1;
begin
  if coalesce(new.code, '') = '' then
    base := case new.activite when 'Perso' then 'perso' when 'Immobilier' then 'immo' else lower(new.activite) end || '.' || case new.sens when 'Revenu' then 'rev' else 'dep' end || '.' || public.ck_slug(new.categorie);
    v := base;
    while exists (select 1 from public.categories x where x.user_id = new.user_id and x.code = v and x.id is distinct from new.id) loop n := n + 1; v := base || '_' || n; end loop;
    new.code := v;
    if new.role is null then new.role := public.ck_default_role(new.activite, new.sens, new.categorie, new.groupe); end if;
  end if;
  return new;
end $$;
drop trigger if exists ck_cat_code on public.categories;
create trigger ck_cat_code before insert on public.categories for each row execute function public.ck_cat_code();
create unique index if not exists categories_code_uq on public.categories (user_id, code);

-- ---------- Opérations / récurrents / lignes importées : le code et le libellé restent cohérents ----------
create or replace function public.ck_cat_sync() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare c record; v_j jsonb := to_jsonb(new); v_sens text;
begin
  -- le sens d'une ligne importée se déduit du signe du montant (+ revenu, − dépense)
  v_sens := coalesce(v_j ->> 'sens', case when (v_j ->> 'montant')::numeric < 0 then 'Dépense' else 'Revenu' end);
  -- libellé modifié sans changer le code (ancien appareil, Excel) : on retrouve la catégorie par son libellé
  if tg_op = 'UPDATE' and new.categorie_code is not distinct from old.categorie_code and new.categorie is distinct from old.categorie then new.categorie_code := null; end if;
  if coalesce(new.categorie_code, '') <> '' then
    select categorie, code into c from public.categories where user_id = new.user_id and code = new.categorie_code;
    if found then new.categorie := c.categorie; return new; end if;
    new.categorie_code := null;                                   -- code inconnu : on garde le libellé tel quel
  end if;
  select code into c from public.categories where user_id = new.user_id and activite = new.activite and sens = v_sens and categorie = btrim(coalesce(new.categorie, ''))
   order by (deleted_at is null) desc limit 1;
  if found then new.categorie_code := c.code; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['tx', 'recurring', 'import_lignes'] loop
    execute format('drop trigger if exists ck_cat_sync on public.%I', t);
    execute format('create trigger ck_cat_sync before insert or update on public.%I for each row execute function public.ck_cat_sync()', t);
  end loop;
end $$;

-- ---------- Renommage : le nouveau libellé est recopié sur toutes les lignes liées ----------
create or replace function public.ck_cat_rename(p_uid uuid, p_code text, p_label text) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  update public.tx set categorie = p_label where user_id = p_uid and categorie_code = p_code and categorie is distinct from p_label;
  update public.recurring set categorie = p_label where user_id = p_uid and categorie_code = p_code and categorie is distinct from p_label;
  update public.import_lignes set categorie = p_label where user_id = p_uid and categorie_code = p_code and categorie is distinct from p_label;
end $$;

-- ---------- Rattrapage des données existantes (sans toucher aux versions ni au journal des modifications) ----------
do $$ declare t text; begin
  foreach t in array array['categories', 'tx', 'recurring', 'import_lignes'] loop
    execute format('alter table public.%I disable trigger ck_touch', t);
    execute format('alter table public.%I disable trigger ck_log', t);
  end loop;
end $$;
-- codes et rôles des catégories existantes : le trigger de création ne couvre que les nouvelles lignes
do $$
declare r record; base text; v text; n int;
begin
  for r in select id, user_id, activite, sens, categorie, groupe from public.categories where code is null order by user_id, seq loop
    base := case r.activite when 'Perso' then 'perso' when 'Immobilier' then 'immo' else lower(r.activite) end || '.' || case r.sens when 'Revenu' then 'rev' else 'dep' end || '.' || public.ck_slug(r.categorie);
    v := base; n := 1;
    while exists (select 1 from public.categories x where x.user_id = r.user_id and x.code = v) loop n := n + 1; v := base || '_' || n; end loop;
    update public.categories set code = v, role = coalesce(role, public.ck_default_role(r.activite, r.sens, r.categorie, r.groupe)) where id = r.id;
  end loop;
end $$;
update public.tx t set categorie_code = c.code from public.categories c
 where t.categorie_code is null and c.user_id = t.user_id and c.activite = t.activite and c.sens = t.sens and c.categorie = t.categorie and c.deleted_at is null;
update public.recurring t set categorie_code = c.code from public.categories c
 where t.categorie_code is null and c.user_id = t.user_id and c.activite = t.activite and c.sens = t.sens and c.categorie = t.categorie and c.deleted_at is null;
update public.import_lignes t set categorie_code = c.code from public.categories c
 where t.categorie_code is null and c.user_id = t.user_id and c.activite = t.activite and c.sens = (case when t.montant < 0 then 'Dépense' else 'Revenu' end) and c.categorie = t.categorie and c.deleted_at is null;
do $$ declare t text; begin
  foreach t in array array['categories', 'tx', 'recurring', 'import_lignes'] loop
    execute format('alter table public.%I enable trigger ck_touch', t);
    execute format('alter table public.%I enable trigger ck_log', t);
  end loop;
end $$;
create index if not exists tx_categorie_code on public.tx (user_id, categorie_code);

-- ---------- Fonctions : nature par code, restauration par code, catégories par id / code avec renommage ----------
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
      where c.user_id = p_uid and c.deleted_at is null and c.activite = j ->> 'activite' and c.sens = j ->> 'sens'
        and (c.code = nullif(j ->> 'categorie_code', '') or (nullif(j ->> 'categorie_code', '') is null and c.categorie = btrim(j ->> 'categorie')))
      order by (c.code = nullif(j ->> 'categorie_code', '')) desc nulls last limit 1;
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
        select id into v_id from public.categories where user_id = p_uid
           and ((nullif(r ->> 'code', '') is not null and code = r ->> 'code') or (activite = r ->> 'activite' and sens = r ->> 'sens' and categorie = r ->> 'categorie'))
         order by (code = nullif(r ->> 'code', '')) desc nulls last limit 1;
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

create or replace function public.ck_apply(p_uid uuid, p_ops jsonb, p_device text) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare o jsonb; e text; op text; tbl text; item jsonb; v_id uuid; cur jsonb; full_row jsonb; ids uuid[] := '{}'; ver int; ex boolean;
  v_cat uuid; v_new text; v_row public.categories%rowtype;
begin
  perform set_config('cockpit.device', left(coalesce(p_device, ''), 60), true);
  if jsonb_typeof(p_ops) <> 'array' then perform public.ck_err('format invalide'); end if;
  for o in select * from jsonb_array_elements(p_ops) loop
    e := o ->> 'e'; op := coalesce(o ->> 'op', 'upsert'); item := coalesce(o -> 'item', '{}'::jsonb);

    if e = 'action' then perform public.ck_action(p_uid, o ->> 'key', item); continue; end if;

    if e = 'param' then
      if coalesce(item ->> 'cle', '') = '' then perform public.ck_err('paramètre invalide'); end if;
      update public.params set valeur = coalesce(item ->> 'valeur', ''), deleted_at = null,
             libelle = coalesce(nullif(item ->> 'libelle', ''), libelle)
       where user_id = p_uid and cle = item ->> 'cle';
      if not found then
        insert into public.params (user_id, cle, valeur, libelle)
        values (p_uid, item ->> 'cle', coalesce(item ->> 'valeur', ''), coalesce(item ->> 'libelle', ''));
      end if;
      continue;
    end if;

    if e = 'category' then
      v_cat := null;
      if public.ck_uuid(item ->> 'id') is not null then select id into v_cat from public.categories where id = public.ck_uuid(item ->> 'id') and user_id = p_uid; end if;
      if v_cat is null and coalesce(item ->> 'code', '') <> '' then select id into v_cat from public.categories where user_id = p_uid and code = item ->> 'code'; end if;
      if v_cat is null and coalesce(item ->> 'categorie', '') <> '' and coalesce(item ->> 'activite', '') <> '' and coalesce(item ->> 'sens', '') <> '' then
        select id into v_cat from public.categories where user_id = p_uid and activite = item ->> 'activite' and sens = item ->> 'sens' and categorie = btrim(item ->> 'categorie')
         order by (deleted_at is null) desc limit 1;     -- ancien format (par libellé) : appareils pas encore à jour, Excel
      end if;
      if op = 'delete' then
        update public.categories set deleted_at = now() where id = v_cat and user_id = p_uid and deleted_at is null;
      elsif v_cat is not null then
        select * into v_row from public.categories where id = v_cat;
        v_new := btrim(coalesce(nullif(item ->> 'categorie', ''), v_row.categorie));
        if v_new is distinct from v_row.categorie and exists (select 1 from public.categories x where x.user_id = p_uid and x.activite = v_row.activite and x.sens = v_row.sens
              and x.categorie = v_new and x.deleted_at is null and x.id <> v_cat) then
          perform public.ck_err('une catégorie porte déjà ce nom');
        end if;
        update public.categories set categorie = v_new,
               groupe = coalesce(nullif(item ->> 'groupe', ''), groupe), nature = coalesce(nullif(item ->> 'nature', ''), nature), icone = coalesce(nullif(item ->> 'icone', ''), icone),
               role = case when item ? 'role' then coalesce(item ->> 'role', '') else role end, deleted_at = null
         where id = v_cat and user_id = p_uid;
        if v_new is distinct from v_row.categorie then perform public.ck_cat_rename(p_uid, v_row.code, v_new); end if;
      else
        if coalesce(item ->> 'categorie', '') = '' or coalesce(item ->> 'activite', '') = '' or coalesce(item ->> 'sens', '') = '' then perform public.ck_err('catégorie incomplète'); end if;
        if item ->> 'activite' not in ('Perso', 'Immobilier') or item ->> 'sens' not in ('Revenu', 'Dépense') then perform public.ck_err('catégorie invalide'); end if;
        insert into public.categories (user_id, activite, sens, categorie, groupe, nature, icone, code, role)
        values (p_uid, item ->> 'activite', item ->> 'sens', btrim(item ->> 'categorie'), coalesce(nullif(item ->> 'groupe', ''), 'Autres'),
                coalesce(nullif(item ->> 'nature', ''), 'Courant'), coalesce(nullif(item ->> 'icone', ''), '•'),
                case when item ->> 'code' ~ '^[a-z0-9._-]{3,60}$' and not exists (select 1 from public.categories x where x.user_id = p_uid and x.code = item ->> 'code') then item ->> 'code' end,
                case when item ? 'role' then coalesce(item ->> 'role', '') end);
      end if;
      continue;
    end if;

    tbl := public.ck_table_of(e);
    if tbl is null then perform public.ck_err('opération inconnue : ' || coalesce(e, '')); end if;

    if op = 'delete' then
      v_id := public.ck_uuid(o ->> 'id');
      cur := public.ck_get(p_uid, tbl, v_id);
      if cur is null or cur ->> 'deleted_at' is not null then continue; end if;   -- déjà supprimée : rien à faire
      ver := (o ->> 'version')::int;
      if ver is not null and ver <> (cur ->> 'version')::int then perform public.ck_conflict(tbl, cur); end if;
      if tbl = 'projets' and exists (select 1 from public.lots where projet_id = v_id and user_id = p_uid and deleted_at is null) then
        perform public.ck_err('ce projet contient encore des lots : déplace-les ou supprime-les d''abord');
      end if;
      execute format('update public.%I set deleted_at = now() where id = $1 and user_id = $2', tbl) using v_id, p_uid;
      continue;
    end if;

    v_id := public.ck_uuid(item ->> 'id');
    cur := public.ck_get(p_uid, tbl, v_id);
    if cur is null and v_id is not null then
      execute format('select exists (select 1 from public.%I where id = $1)', tbl) into ex using v_id;
      if ex then perform public.ck_err('identifiant déjà utilisé'); end if;
    end if;
    if cur is not null then
      if coalesce((item ->> '_insert')::boolean, false) then continue; end if;      -- rejeu d'une création déjà appliquée
      ver := (item ->> 'version')::int;
      if ver is not null and ver <> (cur ->> 'version')::int then perform public.ck_conflict(tbl, cur); end if;
      if cur ->> 'deleted_at' is not null then perform public.ck_conflict(tbl, cur); end if;
      full_row := cur || (item - 'version' - '_insert');
    else
      full_row := item - 'version' - '_insert';
    end if;
    full_row := public.ck_fix(p_uid, tbl, full_row);
    full_row := public.ck_fix_projet(p_uid, tbl, full_row);
    if cur is not null then perform public.ck_cascade(p_uid, tbl, cur, full_row); end if;
    ids := ids || public.ck_write(p_uid, tbl, full_row, cur is not null);
  end loop;
  return jsonb_build_object('ok', true, 'ids', to_jsonb(ids));
end $$;

notify pgrst, 'reload schema';
