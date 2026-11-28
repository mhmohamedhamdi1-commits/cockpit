-- =====================================================================================
-- Cockpit v5 — Recommandations (bourse, immobilier, startups, plan d'argent) et assistant IA
--   • reco_cache : données de marché publiques mises en cache par la fonction « bourse » (avis d'analystes, idées, IPO).
--                  Non personnelles, communes à tous les comptes ; aucun accès direct depuis l'application (rôle de service seul).
--   • ia_config  : fournisseur d'IA choisi par l'utilisateur et sa clé d'API personnelle (gratuite chez Google Gemini / Groq).
--                  La clé n'est JAMAIS relisible depuis l'application : la colonne « cle » n'est accessible qu'au rôle de service
--                  (fonction « conseil »). L'application voit seulement le fournisseur, le modèle et si une clé existe.
-- Rejouable.
-- =====================================================================================
create table if not exists public.reco_cache (
  cle text primary key,
  data jsonb not null,
  maj timestamptz not null default now()
);
alter table public.reco_cache enable row level security;
revoke all on public.reco_cache from anon, authenticated, public;
grant select, insert, update, delete on public.reco_cache to service_role;

create table if not exists public.ia_config (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  fournisseur text not null default 'gemini' check (fournisseur in ('gemini', 'groq', 'openrouter')),
  modele text not null default '',
  cle text not null default '',
  a_cle boolean generated always as (length(cle) > 0) stored,
  maj timestamptz not null default now()
);
alter table public.ia_config enable row level security;
drop policy if exists own on public.ia_config;
create policy own on public.ia_config for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists mfa on public.ia_config;
create policy mfa on public.ia_config as restrictive for all to authenticated using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
revoke all on public.ia_config from anon, authenticated, public;
-- lecture : tout sauf la clé ; écriture : la fonction « conseil » (rôle de service) enregistre la clé après l'avoir testée
grant select (user_id, fournisseur, modele, a_cle, maj) on public.ia_config to authenticated;
grant delete on public.ia_config to authenticated;
grant select, insert, update, delete on public.ia_config to service_role;
