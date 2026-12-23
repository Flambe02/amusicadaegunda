// Supabase Edge Function « push » : aviso da segunda (Web Push).
//
//   GET    /push/config       → { ready, publicKey } : l'app ne propose l'avis que si ready
//   POST   /push/subscribe    → enregistre l'appareil
//   DELETE /push/unsubscribe  → l'oublie
//   POST   /push/send         → envoie à tous (compte de public.admins seulement)
//
// Secrets : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY. L'app lit la clé publique ICI : changer
// les clés ne demande aucun nouveau build. Déployée sans vérification JWT (voir
// supabase/config.toml) : un visiteur n'a pas de compte. /send vérifie l'admin lui-même.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
const VAPID_PRIVATE_KEY = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
const ALLOWED_ORIGIN = Deno.env.get("ALLOWED_ORIGIN") ?? "*";
const TOPIC = "new-song";
const PAGE_SIZE = 1000; // limite de lignes de l'API Supabase
const SEND_BATCH = 50;

const supabase = SUPABASE_URL && SERVICE_KEY
  ? createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })
  : null;

// Clés invalides ou dépareillées : la fonction répond quand même, avec ready: false.
let vapidOk = false;
try {
  webpush.setVapidDetails("mailto:contact@amusicadasegunda.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidOk = true;
} catch (error) {
  console.error("VAPID :", String(error));
}

const HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "X-Content-Type-Options": "nosniff",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

// 20 appels par minute et par adresse, sur cette instance.
const hits = new Map<string, { count: number; resetAt: number }>();
function limited(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const now = Date.now();
  const hit = hits.get(ip);
  if (!hit || now > hit.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  hit.count += 1;
  return hit.count > 20;
}

// Seulement les services de push des navigateurs : sans ce filtre, n'importe quelle
// adresse enregistrée recevrait nos requêtes.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}
const isKey = (value: unknown) => typeof value === "string" && value.length > 10 && value.length < 200;

async function isAdmin(req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !supabase) return false;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return false;
  const { data: admin } = await supabase.from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return Boolean(admin);
}

async function config() {
  if (!supabase || !vapidOk) return json({ ready: false });
  // La table existe-t-elle ?
  const { error } = await supabase.from("push_subscriptions").select("id").limit(1);
  if (error) console.error("push_subscriptions :", error.message);
  return json(error ? { ready: false } : { ready: true, publicKey: VAPID_PUBLIC_KEY });
}

async function subscribe(req: Request) {
  const { subscription, locale } = await req.json();
  const keys = subscription?.keys;
  if (!isPushEndpoint(subscription?.endpoint) || !isKey(keys?.p256dh) || !isKey(keys?.auth)) {
    return json({ error: "bad subscription" }, 400);
  }
  const { error } = await supabase!.from("push_subscriptions").upsert({
    endpoint: subscription.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    topics: [TOPIC],
    locale: typeof locale === "string" ? locale.slice(0, 10) : null,
    vapid_key_version: VAPID_PUBLIC_KEY.slice(0, 12),
    last_seen_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (error) throw new Error(error.message);
  return json({ ok: true });
}

async function unsubscribe(req: Request) {
  const { endpoint } = await req.json();
  if (!isPushEndpoint(endpoint)) return json({ error: "bad endpoint" }, 400);
  const { error } = await supabase!.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) throw new Error(error.message);
  return json({ ok: true });
}

type Row = { id: string; endpoint: string; p256dh: string; auth: string };

async function send(req: Request) {
  if (!(await isAdmin(req))) return json({ error: "unauthorized" }, 401);
  if (!vapidOk) return json({ error: "VAPID keys missing or invalid" }, 503);
  const { title, body, url, icon, tag } = await req.json();
  const payload = JSON.stringify({
    title: title || "A Música da Segunda",
    body: body || "Nova música no ar",
    url: url || "/",
    tag: tag || "nova-musica",
    icon: icon || "/icons/pwa/icon-192x192.png",
    badge: "/icons/pwa/badge-72.png",
  });

  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase!.from("push_subscriptions")
      .select("id,endpoint,p256dh,auth").contains("topics", [TOPIC]).order("id").range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data as Row[]));
    if (data.length < PAGE_SIZE) break;
  }

  let sent = 0;
  let failed = 0;
  const gone: string[] = [];
  for (let i = 0; i < rows.length; i += SEND_BATCH) {
    await Promise.all(rows.slice(i, i + SEND_BATCH).map(async (row) => {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { TTL: 86400 });
        sent += 1;
      } catch (error) {
        failed += 1;
        const status = (error as { statusCode?: number }).statusCode;
        // 404 / 410 : appareil désabonné ou app effacée.
        if (status === 404 || status === 410) gone.push(row.id);
        else console.error("envoi :", status ?? String(error));
      }
    }));
  }
  for (let i = 0; i < gone.length; i += 100) {
    await supabase!.from("push_subscriptions").delete().in("id", gone.slice(i, i + 100));
  }
  return json({ ok: true, total: rows.length, sent, failed, removed: gone.length });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  const route = `${req.method} ${new URL(req.url).pathname.split("/").pop()}`;
  try {
    if (route === "GET config") return await config();
    if (!["POST subscribe", "DELETE unsubscribe", "POST send"].includes(route)) return json({ error: "not found" }, 404);
    if (!supabase) return json({ error: "not configured" }, 503);
    if (limited(req)) return json({ error: "rate_limited" }, 429);
    if (route === "POST subscribe") return await subscribe(req);
    if (route === "DELETE unsubscribe") return await unsubscribe(req);
    return await send(req);
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "invalid JSON" }, 400);
    console.error(route, String(error));
    return json({ error: "internal error" }, 500);
  }
});
