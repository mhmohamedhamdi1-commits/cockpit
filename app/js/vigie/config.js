// Paramètres par défaut. Les limites de risque sont stockées en base (table settings)
// et modifiables UNIQUEMENT par l'utilisateur authentifié via l'écran Paramètres.
// Aucun module d'analyse ni le modèle de langage n'a de chemin d'écriture vers elles.

export const DEFAULT_LIMITS = Object.freeze({
  maxPositionPct: 20,        // % max de la valeur du portefeuille dans une seule ligne
  maxInvestedPct: 90,        // % max investi (le reste en liquidités)
  minCashReserve: 200,       // liquidités minimales à conserver (devise du compte)
  maxOrderValue: 5000,       // montant max d'un ordre
  riskPerTradePct: 1,        // % de la valeur du portefeuille risqué jusqu'au scénario d'invalidation
  maxOrdersPerDay: 10,       // nombre max d'ordres acceptés par jour
  maxQuoteAgeSec: 120,       // ancienneté max d'un cours intrajournalier pour approuver
  maxCloseAgeDays: 1,        // retard max (séances) des cours de clôture pour accepter une proposition
  maxPriceDriftPct: 1,       // variation max entre le cours de la proposition et le cours à l'envoi
  proposalTtlMin: 60,        // durée de validité d'une proposition
});

// Frais par défaut pour les ESTIMATIONS (réglables par l'utilisateur ; les frais réels sont ceux qu'il saisit).
export const SIM_FEES = Object.freeze({ fixed: 1.0, pct: 0.05, min: 1.0, label: '1 € + 0,05 % (min 1 €)' });

export const ORDER_STATUSES = Object.freeze({
  propose: 'À décider', refuse: 'Refusée', expire: 'Expirée', approuve: 'Acceptée — à passer chez votre courtier',
  partiel: 'Partiellement exécutée', execute: 'Exécutée', annule: 'Non exécutée',
});
