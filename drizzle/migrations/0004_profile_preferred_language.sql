ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferred_language text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_preferred_language_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_preferred_language_check CHECK (preferred_language IS NULL OR preferred_language IN ('en','am','om'));
COMMENT ON COLUMN public.profiles.preferred_language IS 'User interface language (en, am, om). NULL = never chosen; the app falls back to English.';