// Aviso da segunda (Web Push) : inscription de l'appareil auprès de la fonction Supabase
// `push` (supabase/functions/push). L'app ne parle jamais à la table directement, et elle
// lit la clé publique dans /config : changer les clés ne demande pas de nouveau build.
export const PUSH_API = 'https://efnzmpzkzeuktqkghwfa.functions.supabase.co/push';

const DISMISSED_UNTIL = 'push_refused_until';
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => isIOS() || /Android/i.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)')?.matches === true || navigator.standalone === true;
const isSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function toBytes(base64url) {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}
const sameBytes = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Clé publique si l'envoi est vraiment en place en ligne ; sinon null (jamais d'erreur). */
export async function fetchPushKey() {
  try {
    const response = await fetch(`${PUSH_API}/config`);
    if (!response.ok) return null;
    const { ready, publicKey } = await response.json();
    return ready && publicKey ? publicKey : null;
  } catch {
    return null;
  }
}

async function register(subscription) {
  const response = await fetch(`${PUSH_API}/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: subscription.toJSON(), locale: 'pt-BR' }),
  });
  if (!response.ok) throw new Error(`subscribe ${response.status}`);
}

/** Inscription existante faite avec CETTE clé ; une ancienne clé ne recevrait plus rien. */
async function currentSubscription(registration, key) {
  const existing = await registration.pushManager.getSubscription();
  if (!existing) return null;
  const used = existing.options?.applicationServerKey;
  if (!used || sameBytes(new Uint8Array(used), toBytes(key))) return existing;
  await existing.unsubscribe();
  return null;
}

/**
 * Clé à utiliser si l'invite doit s'afficher, sinon null : téléphone, app installée (iOS
 * ne permet le push que là), pas refusée récemment, envoi en place, pas déjà inscrit.
 * Après un changement de clés, un appareil déjà autorisé est réinscrit sans rien demander.
 */
export async function getPushInviteKey() {
  if (!isSupported() || !isMobile() || !isStandalone()) return null;
  if (Notification.permission === 'denied') return null;
  const dismissed = Date.now() < Number(localStorage.getItem(DISMISSED_UNTIL) || 0);
  if (dismissed && Notification.permission !== 'granted') return null;
  const key = await fetchPushKey();
  if (!key) return null;
  const registration = await navigator.serviceWorker.ready;
  if (await currentSubscription(registration, key)) return null;
  if (Notification.permission === 'granted') {
    try {
      await enablePush(key);
      return null;
    } catch {
      return dismissed ? null : key;
    }
  }
  return key;
}

export function dismissPushInvite() {
  try { localStorage.setItem(DISMISSED_UNTIL, String(Date.now() + DISMISS_MS)); } catch { /* mode privé */ }
}

/** À appeler depuis un tap. Lève `Error('denied')` si la permission est refusée. */
export async function enablePush(key) {
  // La demande de permission d'abord : iOS l'exige dans le geste de l'utilisateur.
  if ((await Notification.requestPermission()) !== 'granted') {
    dismissPushInvite();
    throw new Error('denied');
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = (await currentSubscription(registration, key)) || (await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toBytes(key),
  }));
  try {
    await register(subscription);
  } catch (error) {
    // Pas enregistré côté serveur : on n'en garde pas la trace, l'invite reviendra.
    await subscription.unsubscribe().catch(() => {});
    throw error;
  }
  return subscription;
}
