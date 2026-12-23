/**
 * Arrivée directe sur une chanson : lien partagé, Google, notification, App Link.
 *
 * Sur téléphone, `/musica/<slug>/` ouvre alors le feed de l'accueil, en plein écran, sur
 * cette chanson. L'adresse et le SEO restent ceux de la chanson (aucune redirection).
 * Depuis l'app (« Ver a página da música », catálogo…), la même adresse ouvre la fiche.
 *
 * React Router donne la clé `default` à la première adresse chargée, et une clé propre à
 * chaque navigation interne ; elle survit au rechargement et au bouton Retour.
 */
export const SONG_ENTRY_STATE = { songEntry: true };

const SONG_PATH = /^\/musica\/[^/]+\/?$/;

export function isSongEntry(location) {
  if (!location || !SONG_PATH.test(location.pathname)) return false;
  return location.key === 'default' || location.state?.songEntry === true;
}
