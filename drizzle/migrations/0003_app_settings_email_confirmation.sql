CREATE TABLE IF NOT EXISTS public.app_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  require_email_confirmation boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT, UPDATE ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read app settings" ON public.app_settings FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admins update app settings" ON public.app_settings FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
INSERT INTO public.app_settings (id, require_email_confirmation) VALUES (true, false) ON CONFLICT (id) DO NOTHING;

-- Anyone (including signed-out visitors on the sign-up screen) may learn whether confirmation is required.
CREATE OR REPLACE FUNCTION public.signup_requires_email_confirmation()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT coalesce((SELECT require_email_confirmation FROM public.app_settings WHERE id), false) $$;
GRANT EXECUTE ON FUNCTION public.signup_requires_email_confirmation() TO anon, authenticated;