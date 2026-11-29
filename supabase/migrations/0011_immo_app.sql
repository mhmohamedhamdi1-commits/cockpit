-- =====================================================================================
-- Cockpit v7 — 4ᵉ application : Finance Immo (immobilier seul). Les abonnements aux notifications peuvent la désigner.
-- Rejouable.
-- =====================================================================================
alter table public.push_subscriptions drop constraint if exists push_subscriptions_app_chk;
alter table public.push_subscriptions add constraint push_subscriptions_app_chk check (app in ('full', 'perso', 'pro', 'immo'));
