'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type DailyGmv = {
  seller_id: number;
  fecha: string;
  currency_id: string;
  facturacion_acumulada_mes: number;
  promedio_diario: number;
  dias_transcurridos: number;
  proyeccion_fin_mes: number | null;
};

function currentPeriod() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-01`;
}

export function useCurrentGmv(supabase: SupabaseClient, enabled = true) {
  const [snapshot, setSnapshot] = useState(() => ({
    period: currentPeriod(), bySeller: {} as Record<string, DailyGmv>, closedBySeller: {} as Record<string, number>
  }));

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;

    async function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      const period = currentPeriod();
      try {
        const next = new Date(`${period}T00:00:00Z`);
        next.setUTCMonth(next.getUTCMonth() + 1);
        const bySeller: Record<string, DailyGmv> = {};
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await supabase.from('seguimiento_diario_proyecciones')
            .select('seller_id, fecha, currency_id, facturacion_acumulada_mes, promedio_diario, dias_transcurridos, proyeccion_fin_mes')
            .gte('fecha', period).lt('fecha', next.toISOString().slice(0, 10))
            .not('proyeccion_fin_mes', 'is', null)
            .order('fecha', { ascending: false }).order('seller_id')
            .range(offset, offset + 999);
          if (error) throw error;
          for (const row of data) bySeller[String(row.seller_id)] ??= row;
          if (data.length < 1000) break;
        }
        const { data: closed, error } = await supabase.from('facturacion')
          .select('seller_id, valor_facturado').eq('periodo', period).eq('estado', 'REAL');
        if (error) throw error;
        const closedBySeller: Record<string, number> = {};
        for (const row of closed) {
          const id = String(row.seller_id);
          delete bySeller[id];
          closedBySeller[id] = Number(row.valor_facturado);
        }
        if (active) setSnapshot({ period, bySeller, closedBySeller });
      } catch (error) {
        console.error('Error al consultar la proyección diaria de GMV:', error);
        if (active) setSnapshot(previous => previous.period === period ? previous : { period, bySeller: {}, closedBySeller: {} });
      } finally {
        pending = false;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [supabase, enabled]);

  return snapshot;
}
