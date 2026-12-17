-- ==============================================================================
-- MIGRACIÓN 17: TABLA DE SNAPSHOTS DIARIOS DE PROYECCIONES A 12 MESES (T0..T+11)
-- ==============================================================================
-- Guarda una foto diaria de la proyección de GMV de TODAS las cuentas activas
-- (con y sin conexión API) para los 12 meses vigentes (T0 + T+1..T+11),
-- permitiendo analizar la evolución diaria tanto del mes corriente como de
-- los meses subsiguientes tras el recálculo diario de estacionalidad.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.fact_proyecciones_diarias_12m (
    id BIGSERIAL PRIMARY KEY,
    fecha_corte DATE NOT NULL,                          -- Fecha diaria de corte (ART), ej. '2026-12-17'
    seller_id BIGINT NOT NULL REFERENCES public.dim_sellers(id_seller) ON DELETE CASCADE,
    periodo_proyectado DATE NOT NULL,                   -- Mes proyectado (T0..T+11), ej. '2026-12-01'..'2027-11-01'
    valor_proyectado NUMERIC(16, 2) NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'PROYECTADO',
    moneda VARCHAR(5) NOT NULL DEFAULT 'ARS',
    es_api BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unq_proy_diaria_12m UNIQUE (fecha_corte, seller_id, periodo_proyectado)
);

CREATE INDEX IF NOT EXISTS idx_proy_diarias_12m_fecha ON public.fact_proyecciones_diarias_12m(fecha_corte);
CREATE INDEX IF NOT EXISTS idx_proy_diarias_12m_seller ON public.fact_proyecciones_diarias_12m(seller_id);
CREATE INDEX IF NOT EXISTS idx_proy_diarias_12m_periodo ON public.fact_proyecciones_diarias_12m(periodo_proyectado);

-- RLS
ALTER TABLE public.fact_proyecciones_diarias_12m ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura autenticados proy diarias 12m" ON public.fact_proyecciones_diarias_12m;
CREATE POLICY "Lectura autenticados proy diarias 12m"
    ON public.fact_proyecciones_diarias_12m FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Escritura service_role y propietario proy diarias 12m" ON public.fact_proyecciones_diarias_12m;
CREATE POLICY "Escritura service_role y propietario proy diarias 12m"
    ON public.fact_proyecciones_diarias_12m FOR ALL
    TO authenticated, service_role
    USING (
        auth.role() = 'service_role'
        OR auth.jwt()->>'email' = 'matias.molesini@replylatam.com'
        OR auth.jwt()->'app_metadata'->>'role' = 'propietario'
    )
    WITH CHECK (
        auth.role() = 'service_role'
        OR auth.jwt()->>'email' = 'matias.molesini@replylatam.com'
        OR auth.jwt()->'app_metadata'->>'role' = 'propietario'
    );

COMMIT;
