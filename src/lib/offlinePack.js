import { getNetworkProfile } from '@/components/mobile/feed/playerBootstrap';

/**
 * Demande au service worker de garder l'app, les letras et les images pour les moments
 * sans internet (public/sw.js, `prepareOffline`). Une fois par chargement de page, après
 * le premier écran ; seul ce qui manque est téléchargé. Rien en économie de données ni
 * en 2G.
 */
let asked = false;

export async function prepareOfflinePack() {
  if (asked || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  if (navigator.onLine === false || getNetworkProfile() !== 'normal') return;
  asked = true;
  const registration = await navigator.serviceWorker.ready;
  registration.active?.postMessage({ type: 'PREPARE_OFFLINE' });
  // App installée : demander au système de ne pas effacer ces données.
  if (window.matchMedia?.('(display-mode: standalone)').matches) {
    await navigator.storage?.persist?.().catch(() => false);
  }
}

/** Tests seulement. */
export function resetOfflinePackForTests() {
  asked = false;
}
