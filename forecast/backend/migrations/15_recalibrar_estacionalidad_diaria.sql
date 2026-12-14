CREATE OR REPLACE FUNCTION public.recalibrar_estacionalidad_diaria()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_hoy date := (CURRENT_TIMESTAMP AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
    v_desde date := (date_trunc('month', v_hoy::timestamp) - interval '12 months')::date;
    v_filas integer;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('public.recalibrar_estacionalidad_diaria'));

    WITH gmv_diario AS MATERIALIZED (
        SELECT o.seller_id,
               (o.date_created AT TIME ZONE 'America/Argentina/Buenos_Aires')::date AS dia,
               o.currency_id,
               sum(o.total_amount)::numeric AS gmv
        FROM public.ordenes o
        JOIN public.dim_sellers s ON s.id_seller = o.seller_id
        WHERE s.estado IS TRUE
          AND o.status = 'paid'
          AND o.total_amount > 0
          AND o.currency_id IS NOT NULL
          AND o.date_created >= (v_desde::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
          AND o.date_created < (v_hoy::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')
        GROUP BY 1, 2, 3
    ), cobertura AS (
        SELECT seller_id, min(dia) AS primer_dia
        FROM gmv_diario
        GROUP BY seller_id
        HAVING max(dia) >= v_hoy - 30
           AND v_hoy - min(dia) >= 60
           AND count(DISTINCT currency_id) = 1
    ), calendario AS (
        SELECT c.seller_id, c.primer_dia + n AS dia, coalesce(g.gmv, 0) AS gmv
        FROM cobertura c
        CROSS JOIN LATERAL generate_series(0, v_hoy - c.primer_dia - 1) AS dias(n)
        LEFT JOIN gmv_diario g ON g.seller_id = c.seller_id AND g.dia = c.primer_dia + n
    ), normalizado AS (
        SELECT seller_id, dia,
               gmv / nullif(avg(gmv) OVER por_mes, 0) AS relativo,
               count(*) OVER por_mes AS dias_observados
        FROM calendario
        WINDOW por_mes AS (PARTITION BY seller_id, date_trunc('month', dia::timestamp))
    ), pesos AS MATERIALIZED (
        SELECT n.seller_id, grupo.tipo, grupo.llave,
               round(avg(n.relativo), 6) AS indice_peso
        FROM normalizado n
        CROSS JOIN LATERAL (VALUES
            ('DIA_SEMANA', extract(isodow FROM n.dia)::integer),
            ('DIA_MES', extract(day FROM n.dia)::integer)
        ) AS grupo(tipo, llave)
        WHERE n.relativo IS NOT NULL AND n.dias_observados >= 14
        GROUP BY n.seller_id, grupo.tipo, grupo.llave
    ), actualizados AS (
        UPDATE public.estacionalidad_diaria e
        SET indice_peso = p.indice_peso
        FROM pesos p
        WHERE (e.seller_id, e.tipo::text, e.llave) = (p.seller_id, p.tipo, p.llave)
        RETURNING e.seller_id, e.tipo::text AS tipo, e.llave
    ), insertados AS (
        INSERT INTO public.estacionalidad_diaria (seller_id, tipo, llave, indice_peso)
        SELECT r.seller_id, r.tipo, r.llave, r.indice_peso
        FROM pesos p
        CROSS JOIN LATERAL jsonb_populate_record(NULL::public.estacionalidad_diaria, to_jsonb(p)) r
        WHERE NOT EXISTS (
            SELECT 1 FROM actualizados a
            WHERE (a.seller_id, a.tipo, a.llave) = (p.seller_id, p.tipo, p.llave)
        )
        RETURNING 1
    )
    SELECT (SELECT count(*) FROM actualizados) + (SELECT count(*) FROM insertados)
    INTO v_filas;

    RETURN jsonb_build_object('filas', v_filas, 'datos_hasta', v_hoy - 1);
END;
$$;

REVOKE ALL ON FUNCTION public.recalibrar_estacionalidad_diaria() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recalibrar_estacionalidad_diaria() TO service_role;
