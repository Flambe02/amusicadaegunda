-- Aviso da segunda (push), fonte da notícia e « Sugira uma notícia ».
-- Migration: 20261223120000_push_news_suggestions
--
-- ⚠️ Aplicar pelo painel Supabase (SQL Editor), nunca por `supabase db push`.
-- Idempotente : pode ser executada mais de uma vez. SUBSTITUI as migrations antigas de
-- push_subscriptions (20241230, 20250110, 20251106), que não devem mais ser aplicadas.

-- 1) Fonte da notícia, por música ------------------------------------------------
ALTER TABLE public.songs ADD COLUMN IF NOT EXISTS news_url text;
COMMENT ON COLUMN public.songs.news_url IS
  'Link da notícia que inspirou a música (campo « Link da notícia » do admin). NULL = nada é mostrado.';

-- 2) Inscrições do aviso da segunda ----------------------------------------------
-- Só a função `push` (service role) lê e escreve. As regras públicas da versão antiga
-- deixavam qualquer pessoa alterar a inscrição dos outros : são retiradas.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint          text        NOT NULL UNIQUE,
  p256dh            text        NOT NULL,
  auth              text        NOT NULL,
  topics            text[]      NOT NULL DEFAULT ARRAY['new-song']::text[],
  locale            text,
  vapid_key_version text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_seen_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public insert access" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Allow public update access" ON public.push_subscriptions;
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO service_role;

-- 3) Sugestões de notícia ----------------------------------------------------------
-- Qualquer visitante envia (texto + link opcional), ninguém lê, só o admin.
CREATE TABLE IF NOT EXISTS public.news_suggestions (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message    text        NOT NULL CHECK (char_length(btrim(message)) BETWEEN 5 AND 500),
  link       text        CHECK (link IS NULL OR (char_length(link) <= 500 AND link ~* '^https?://')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.news_suggestions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.news_suggestions FROM PUBLIC, anon, authenticated;
-- Só estas duas colunas : id e data são sempre do servidor.
GRANT INSERT (message, link) ON TABLE public.news_suggestions TO anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.news_suggestions TO authenticated;

DROP POLICY IF EXISTS news_suggestions_public_insert ON public.news_suggestions;
CREATE POLICY news_suggestions_public_insert ON public.news_suggestions
  FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS news_suggestions_admin_read ON public.news_suggestions;
CREATE POLICY news_suggestions_admin_read ON public.news_suggestions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admins WHERE user_id = auth.uid()));

DROP POLICY IF EXISTS news_suggestions_admin_delete ON public.news_suggestions;
CREATE POLICY news_suggestions_admin_delete ON public.news_suggestions
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admins WHERE user_id = auth.uid()));

-- A API do Supabase passa a conhecer a coluna e as tabelas novas na hora.
NOTIFY pgrst, 'reload schema';
