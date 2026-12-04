BEGIN;
CREATE TABLE IF NOT EXISTS public.reelmind_api_quota (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL,
 minute_start timestamptz NOT NULL,
 day_start timestamptz NOT NULL,
 minute_count integer NOT NULL CHECK (minute_count >= 0),
 day_count integer NOT NULL CHECK (day_count >= 0),
 PRIMARY KEY(user_id, endpoint)
);
ALTER TABLE public.reelmind_api_quota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reelmind_api_quota FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.reelmind_api_quota TO service_role;
CREATE OR REPLACE FUNCTION public.consume_reelmind_api_quota(p_user uuid,p_endpoint text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE m integer; d integer; t timestamptz := clock_timestamp(); ms timestamptz; ds timestamptz; accepted boolean;
BEGIN
 IF p_user IS NULL THEN RETURN false; END IF;
 CASE p_endpoint
 WHEN 'classify-video' THEN m:=10; d:=100;
 WHEN 'classify-document' THEN m:=5; d:=50;
 WHEN 'fetch-video-title' THEN m:=30; d:=300;
 WHEN 'fetch-instagram-metadata' THEN m:=30; d:=200;
 ELSE RETURN false;
 END CASE;
 ms:=date_trunc('minute',t,'UTC'); ds:=date_trunc('day',t,'UTC');
 INSERT INTO public.reelmind_api_quota AS q VALUES(p_user,p_endpoint,ms,ds,1,1)
 ON CONFLICT(user_id,endpoint) DO UPDATE SET
 minute_start=GREATEST(q.minute_start,EXCLUDED.minute_start),
 day_start=GREATEST(q.day_start,EXCLUDED.day_start),
 minute_count=CASE WHEN q.minute_start < EXCLUDED.minute_start THEN 1 ELSE q.minute_count+1 END,
 day_count=CASE WHEN q.day_start < EXCLUDED.day_start THEN 1 ELSE q.day_count+1 END
 WHERE (q.minute_start < EXCLUDED.minute_start OR q.minute_count < m)
 AND (q.day_start < EXCLUDED.day_start OR q.day_count < d)
 RETURNING true INTO accepted;
 RETURN COALESCE(accepted,false);
END; $$;
REVOKE ALL ON FUNCTION public.consume_reelmind_api_quota(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_reelmind_api_quota(uuid,text) TO service_role;
COMMIT;
