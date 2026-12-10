-- Merchant owner email addresses are private: only the owner (via their account) and admins may read them.
REVOKE SELECT ON public.merchants FROM anon, authenticated;
GRANT SELECT (id, owner_user_id, owner_name, categories, status, joined_at, approved, review_status, reviewed_at, review_round) ON public.merchants TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.merchants FROM anon;

CREATE OR REPLACE FUNCTION public.admin_merchant_emails()
 RETURNS TABLE(merchant_id text, email text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Administrator access required'; END IF;
  RETURN QUERY SELECT m.id, m.email FROM public.merchants m;
END $function$;
REVOKE ALL ON FUNCTION public.admin_merchant_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_merchant_emails() TO authenticated;