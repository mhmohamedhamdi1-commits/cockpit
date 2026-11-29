-- =====================================================================================
-- Cockpit v6 — deux applications sur la même base : Finance (perso) et Finance Pro (projets), en plus de Cockpit (complète)
--   • push_subscriptions.app : application qui a abonné l'appareil (full | perso | pro) → chaque application reçoit ses notifications
--   • generate_recurring : filtre facultatif par activité (Finance ne génère que les récurrents Perso, Finance Pro ceux des projets)
-- Rejouable.
-- =====================================================================================
alter table public.push_subscriptions add column if not exists app text not null default 'full';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'push_subscriptions_app_chk') then
    alter table public.push_subscriptions add constraint push_subscriptions_app_chk check (app in ('full', 'perso', 'pro'));
  end if;
end $$;

create or replace function public.ck_action(p_uid uuid, p_key text, p_item jsonb) returns void
language plpgsql set search_path = public, pg_temp as $$
declare v_month text; v_first date; v_last date; r record; v_ref text; v_day int; v_rate numeric;
begin
  if p_key = 'generate_recurring' then
    v_month := p_item ->> 'month';
    v_first := public.ck_date(v_month || '-01');
    if v_first is null or length(v_month) <> 7 then perform public.ck_err('mois invalide'); end if;
    v_last := (v_first + interval '1 month - 1 day')::date;
    for r in select * from public.recurring where user_id = p_uid and deleted_at is null and actif <> 'Non'
               and (debut is null or debut <= v_last) and (fin is null or fin >= v_first)
               and (jsonb_typeof(p_item -> 'activites') is distinct from 'array' or activite in (select jsonb_array_elements_text(p_item -> 'activites')))
             order by seq loop
      v_ref := format('REC%s:%s', r.id, v_month);
      continue when exists (select 1 from public.tx where user_id = p_uid and ref = v_ref and deleted_at is null);
      v_day := least(r.jour, extract(day from v_last)::int);
      begin
        perform public.ck_write(p_uid, 'tx', public.ck_fix(p_uid, 'tx', jsonb_build_object(
          'date', format('%s-%s', v_month, lpad(v_day::text, 2, '0')), 'activite', r.activite, 'sens', r.sens,
          'categorie', r.categorie, 'libelle', r.libelle, 'montant', r.montant, 'devise', r.devise, 'nature', r.nature,
          'tiers', r.tiers, 'lot', r.lot, 'ref', v_ref, 'projet_id', r.projet_id)), false);
      exception when sqlstate 'CK422' then
        perform public.ck_err(format('récurrent « %s » : %s', r.libelle, sqlerrm));
      end;
    end loop;
  elsif p_key = 'recompute_rates' and p_item ->> 'mode' = 'historique' then
    -- taux réel du jour de chaque opération (quand il est connu), sinon le taux actuel
    update public.tx t set taux = x.rate, montant_eur = round(t.montant * x.rate, 2)
      from (select id, public.ck_rate(p_uid, devise, date) rate from public.tx where user_id = p_uid and devise <> 'EUR' and deleted_at is null) x
     where t.id = x.id and x.rate is not null and (t.taux <> x.rate or t.montant_eur <> round(t.montant * x.rate, 2));
    update public.snapshots s set solde_eur = round(s.solde * x.rate, 2)
      from (select id, public.ck_rate(p_uid, devise, date) rate from public.snapshots where user_id = p_uid and devise <> 'EUR' and deleted_at is null) x
     where s.id = x.id and x.rate is not null and s.solde_eur <> round(s.solde * x.rate, 2);
  elsif p_key = 'recompute_rates' then
    update public.tx t set taux = x.rate, montant_eur = round(t.montant * x.rate, 2)
      from (select id, public.ck_rate(p_uid, devise, null) rate from public.tx where user_id = p_uid and devise <> 'EUR' and deleted_at is null) x
     where t.id = x.id and x.rate is not null and (t.taux <> x.rate or t.montant_eur <> round(t.montant * x.rate, 2));
    update public.snapshots s set solde_eur = round(s.solde * x.rate, 2)
      from (select id, public.ck_rate(p_uid, devise, null) rate from public.snapshots where user_id = p_uid and devise <> 'EUR' and deleted_at is null) x
     where s.id = x.id and x.rate is not null and s.solde_eur <> round(s.solde * x.rate, 2);
  else
    perform public.ck_err('action inconnue : ' || coalesce(p_key, ''));
  end if;
end $$;
