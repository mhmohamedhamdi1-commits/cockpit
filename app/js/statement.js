// Point d'entrée de l'import de relevés : un relevé Revolut est lu par le lecteur dédié (revolut.js, le plus précis) ;
// tout autre fichier (CSV, Excel, PDF de n'importe quelle banque) passe par le lecteur générique (bankstmt.js).
import * as rev from './revolut.js';
import { parseAnyFile, parseGenericRows } from './bankstmt.js';

export { summarizeParse } from './revolut.js';
export { parseGenericRows };

// Erreurs de « format non reconnu » du lecteur Revolut : on tente alors le lecteur générique
const NOT_REVOLUT = /^(En-têtes non reconnus|Mise en page du PDF non reconnue|Aucune opération lue dans ce PDF)/;

export async function parseStatementFile(buffer, opts = {}) {
  const r = await rev.parseStatementFile(buffer, opts);
  if (!r.error || !NOT_REVOLUT.test(r.error)) return r;
  return parseAnyFile(buffer, opts);
}
