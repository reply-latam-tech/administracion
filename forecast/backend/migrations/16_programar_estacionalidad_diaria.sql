CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 12:00 UTC / 09:00 de Argentina, una hora después del inicio de la ingesta.
SELECT cron.schedule(
    'recalibrar-estacionalidad-diaria',
    '0 12 * * *',
    $job$
    SET LOCAL statement_timeout = '120s';
    SELECT public.recalibrar_estacionalidad_diaria();
    $job$
);

SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobname = 'recalibrar-estacionalidad-diaria';
