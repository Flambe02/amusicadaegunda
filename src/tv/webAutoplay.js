/**
 * Démarrage d'une vidéo YouTube dans un navigateur qui refuse le son sans geste
 * (Safari, surtout sur iPad : l'appui sur « Ver clipe » ne compte pas pour l'iframe).
 *
 *   1. lecture avec le son, comme partout ;
 *   2. rien au bout de 1,5 s (3,5 s si la vidéo charge) → on relance sans le son ;
 *   3. toujours rien (iPad en économie d'énergie) → `onNeedsTap` : le lecteur doit
 *      devenir touchable, l'appui direct sur la vidéo est alors le seul moyen.
 *
 * L'appelant prévient avec `playing()` dès que la vidéo joue, et `stop()` à la fermeture.
 */
export const RETRY_MUTED_MS = 1500;
export const RETRY_MUTED_BUFFERING_MS = 3500;
export const NEEDS_TAP_MS = 2500;
const BUFFERING = 3;

export function guardWebAutoplay(player, { onMuted, onNeedsTap }) {
  let done = false;
  let mutedTried = false;
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(() => { if (!done) fn(); }, ms));
  const finish = () => { done = true; timers.forEach(clearTimeout); };

  const retryMuted = () => {
    if (mutedTried) return;
    mutedTried = true;
    player.mute?.();
    player.playVideo?.();
    onMuted();
    later(() => {
      finish();
      player.unMute?.(); // l'appui sur la vidéo la lancera avec le son
      onNeedsTap();
    }, NEEDS_TAP_MS);
  };
  later(() => { if (player.getPlayerState?.() !== BUFFERING) retryMuted(); }, RETRY_MUTED_MS);
  later(retryMuted, RETRY_MUTED_BUFFERING_MS);

  return { playing: finish, stop: finish };
}
