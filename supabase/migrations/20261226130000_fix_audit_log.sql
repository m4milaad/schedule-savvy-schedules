-- Changes to departments, schools, courses, sessions, venues, holidays and teachers were never logged:
-- the whole row was written into record_id, which only takes an id, and the error was only a warning.
CREATE OR REPLACE FUNCTION public.log_table_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_key text;
BEGIN
  -- Every profile save also rewrites the teacher row; log it only when something changed.
  IF v_old - 'updated_at' = v_new - 'updated_at' THEN RETURN NEW; END IF;

  SELECT a.attname INTO v_key
  FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
  WHERE i.indrelid = TG_RELID AND i.indisprimary;

  INSERT INTO audit_logs (user_id, user_type, action, table_name, record_id, old_data, new_data, description)
  VALUES (
    coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'),
    coalesce((SELECT user_type FROM profiles WHERE user_id = auth.uid()), 'system'),
    TG_OP, TG_TABLE_NAME, (coalesce(v_new, v_old) ->> v_key)::uuid, v_old, v_new,
    TG_TABLE_NAME || ' record ' || CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END
  );
  RETURN coalesce(NEW, OLD);
EXCEPTION
  WHEN OTHERS THEN
    -- Log error but don't block the operation
    RAISE WARNING '[log_table_changes] Failed to log % on table %: %', TG_OP, TG_TABLE_NAME, SQLERRM;
    RETURN coalesce(NEW, OLD);
END;
$$;

-- audit_enrollment_changes already logs enrollments; with both, each change would show twice.
DROP TRIGGER IF EXISTS on_enrollment_change ON public.student_enrollments;

-- The log named the profile's owner as the person who made the change, even when an admin did.
CREATE OR REPLACE FUNCTION public.log_profile_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_id uuid := coalesce(auth.uid(), NEW.user_id, OLD.user_id);
BEGIN
  INSERT INTO audit_logs (user_id, user_type, action, table_name, record_id, old_data, new_data, description)
  VALUES (
    v_user_id,
    coalesce((SELECT user_type FROM profiles WHERE user_id = v_user_id), NEW.user_type, OLD.user_type, 'unknown'),
    TG_OP, TG_TABLE_NAME, coalesce(NEW.id, OLD.id), to_jsonb(OLD), to_jsonb(NEW),
    'Profile ' || CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END
  );
  RETURN coalesce(NEW, OLD);
END;
$$;
