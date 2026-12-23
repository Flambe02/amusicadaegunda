import { navigatorLock } from '@supabase/supabase-js';

/**
 * Verrou de session Supabase qui ne fait jamais échouer une lecture publique.
 *
 * supabase-js lit la session avant CHAQUE requête, sous un verrou partagé par tous les
 * onglets du site (`navigator.locks`). Si un autre onglet le garde (onglet gelé en
 * arrière-plan, session admin en cours de renouvellement), l'attente est annulée au bout
 * de 10 s par « AbortError: signal is aborted without reason » : la requête échoue sans
 * être partie. Et si c'est l'initialisation du client qui attendait, TOUTES les requêtes
 * de l'onglet échouent jusqu'au rechargement — l'app passe alors sur le catalogue
 * statique, sans karaokê (« Cantar agora » et le cœur des favoris disparaissent).
 *
 * Ici : attente courte, puis l'opération s'exécute sans le verrou. Il ne protège que du
 * renouvellement simultané d'une session dans deux onglets, toléré par Supabase (le
 * même jeton de renouvellement reste accepté quelques secondes).
 */
export const AUTH_LOCK_WAIT_MS = 1500;

export async function resilientAuthLock(name, acquireTimeout, fn) {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) return fn();
  // 0 = « seulement si libre » (renouvellement périodique) : supabase-js attend cette
  // erreur et passe simplement son tour.
  if (acquireTimeout === 0) return navigatorLock(name, 0, fn);

  const wait = acquireTimeout > 0 ? Math.min(acquireTimeout, AUTH_LOCK_WAIT_MS) : AUTH_LOCK_WAIT_MS;
  let started = false;
  try {
    return await navigatorLock(name, wait, () => {
      started = true;
      return fn();
    });
  } catch (error) {
    // L'opération elle-même a échoué : son erreur est rendue telle quelle.
    if (started) throw error;
    return fn();
  }
}
