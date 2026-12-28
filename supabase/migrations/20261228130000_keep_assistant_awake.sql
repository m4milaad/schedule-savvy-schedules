-- Render puts the free NeMoX server to sleep after 15 minutes without a visitor. This visits it every 5 minutes.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('acadex-keep-assistant-awake', '*/5 * * * *',
      $job$SELECT net.http_get('https://schedule-savvy-schedules.onrender.com/health', timeout_milliseconds := 60000)$job$);
  END IF;
END $$;
