-- Extra permissions for selected admins. A user needs both user_roles.role = 'admin'
-- and a row here (permission = 'analytics') to open the Analytics tab.
-- RLS is on with no policies: only the server (service role) and the SQL editor can use this table.
CREATE TABLE IF NOT EXISTS public.admin_permissions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission)
);

ALTER TABLE public.admin_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_permissions FROM anon, authenticated;
GRANT ALL ON public.admin_permissions TO service_role;

-- The email is only used here to find the account. Access is checked by user_id.
INSERT INTO public.admin_permissions (user_id, permission)
SELECT id, 'analytics' FROM auth.users
WHERE lower(email) = 'sahilbajaj91@gmail.com'
ON CONFLICT DO NOTHING;

-- To allow another admin later (phone-signup accounts usually have no email in auth.users):
-- INSERT INTO public.admin_permissions (user_id, permission)
-- SELECT id, 'analytics' FROM auth.users WHERE phone = '91XXXXXXXXXX'
-- ON CONFLICT DO NOTHING;

-- To remove access:
-- DELETE FROM public.admin_permissions WHERE user_id = 'USER-UUID' AND permission = 'analytics';
