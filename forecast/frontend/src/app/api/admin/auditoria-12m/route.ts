import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseServer';
import { EXCHANGE_RATES } from '@/lib/exchangeRates';

export const dynamic = 'force-dynamic';

function getCountryCode(seller: any): string {
  const p = (seller.codigo_pais || seller.pais || seller.country || '').toUpperCase().trim();
  const name = (seller.nombre_seller || '').toUpperCase();
  if (p === 'CO' || p.includes('COLOMBIA') || name.includes('COLOMBIA')) return 'CO';
  if (p === 'CL' || p.includes('CHILE') || name.includes('CHILE')) return 'CL';
  if (p === 'MX' || p === 'MEX' || p.includes('MEXICO') || p.includes('MÉXICO') || name.includes('MEXICO') || name.includes('MÉXICO')) return 'MX';
  if (p === 'US' || p.includes('USA') || p.includes('ESTADOS UNIDOS') || name.includes('USA')) return 'US';
  return 'AR';
}

function getCurrentPeriodArg(): string {
  const dStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const [y, m] = dStr.split('-');
  return `${y}-${m}-01`;
}

async function fetchAllSnapshotsForPeriodo(periodo: string) {
  const all: any[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from('fact_proyecciones_diarias_12m')
      .select('fecha_corte, seller_id, periodo_proyectado, valor_proyectado, estado, moneda, es_api')
      .eq('periodo_proyectado', periodo)
      .order('fecha_corte', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function fetchAllSnapshotsForHorizonWindow(periodos: string[]) {
  if (periodos.length === 0) return [];
  const all: any[] = [];
  let from = 0;
  const pageSize = 1000;
  while (true) {
    const { data, error } = await supabaseAdmin
      .from('fact_proyecciones_diarias_12m')
      .select('fecha_corte, seller_id, periodo_proyectado, valor_proyectado, moneda, es_api')
      .in('periodo_proyectado', periodos)
      .order('fecha_corte', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const currentPeriod = getCurrentPeriodArg();
    const selectedPeriodo = searchParams.get('periodo') || currentPeriod;

    // 1. Sellers activos + todos los referenciados
    const { data: rawSellers, error: selErr } = await supabaseAdmin
      .from('dim_sellers')
      .select('id_seller, nombre_seller, pais, moneda, estado')
      .order('nombre_seller', { ascending: true });
    if (selErr) throw selErr;

    const sellers = (rawSellers || []).map((s: any) => ({
      seller_id: Number(s.id_seller),
      nombre: s.nombre_seller,
      pais: getCountryCode(s),
      moneda: (s.moneda || 'ARS').toUpperCase(),
      activo: Boolean(s.estado)
    }));

    // 2. Períodos disponibles en snapshots diarios (distintos)
    const { data: periodSample, error: perErr } = await supabaseAdmin
      .from('fact_proyecciones_diarias_12m')
      .select('periodo_proyectado')
      .order('periodo_proyectado', { ascending: true })
      .limit(2000);
    if (perErr) throw perErr;

    const availablePeriodos = Array.from(
      new Set((periodSample || []).map((r: any) => r.periodo_proyectado))
    ).sort();

    if (availablePeriodos.length > 0 && !availablePeriodos.includes(selectedPeriodo)) {
      // Si pidieron un período sin snapshots todavía, igualmente respondemos con lo disponible
    }

    // 3. Snapshots diarios del período seleccionado
    const snapshots = await fetchAllSnapshotsForPeriodo(selectedPeriodo);

    // 4. Multi-horizonte: primeros 4 períodos desde currentPeriod (T0..T+3) o alrededor del seleccionado
    const idxSel = availablePeriodos.indexOf(selectedPeriodo);
    const horizonPeriodos = idxSel >= 0
      ? availablePeriodos.slice(idxSel, idxSel + 4)
      : availablePeriodos.slice(0, 4);
    const multiHorizonRaw = await fetchAllSnapshotsForHorizonWindow(horizonPeriodos);

    // 5. Cierre REAL en public.facturacion para el período seleccionado (y para tracking signal histórico)
    const { data: realRows, error: realErr } = await supabaseAdmin
      .from('facturacion')
      .select('seller_id, valor_facturado, estado')
      .eq('periodo', selectedPeriodo)
      .eq('estado', 'REAL');
    if (realErr) throw realErr;

    const realBySeller: Record<number, number> = {};
    for (const r of realRows || []) {
      realBySeller[Number(r.seller_id)] = Number(r.valor_facturado || 0);
    }

    // 6. Tipos de cambio (DB + fallback estático)
    const { data: dbRates } = await supabaseAdmin
      .from('tipos_de_cambio')
      .select('periodo, ars, cop, clp, mxn, pen, usd');

    const rateByPeriodo: Record<string, Record<string, number>> = {};
    for (const r of EXCHANGE_RATES) {
      rateByPeriodo[r.periodo] = {
        ARS: Number(r.ars || 1),
        COP: Number(r.cop || 1),
        CLP: Number(r.clp || 1),
        MXN: Number(r.mxn || 1),
        PEN: Number(r.pen || 1),
        USD: 1
      };
    }
    for (const r of dbRates || []) {
      rateByPeriodo[r.periodo] = {
        ARS: Number(r.ars || rateByPeriodo[r.periodo]?.ARS || 1),
        COP: Number(r.cop || rateByPeriodo[r.periodo]?.COP || 1),
        CLP: Number(r.clp || rateByPeriodo[r.periodo]?.CLP || 1),
        MXN: Number(r.mxn || rateByPeriodo[r.periodo]?.MXN || 1),
        PEN: Number(r.pen || rateByPeriodo[r.periodo]?.PEN || 1),
        USD: 1
      };
    }

    return NextResponse.json({
      currentPeriod,
      selectedPeriodo,
      availablePeriodos,
      horizonPeriodos,
      sellers,
      snapshots,
      multiHorizonRaw,
      realBySeller,
      rateByPeriodo
    });
  } catch (err: any) {
    console.error('Error en GET /api/admin/auditoria-12m:', err);
    return NextResponse.json({ error: err.message || 'Error interno' }, { status: 500 });
  }
}
