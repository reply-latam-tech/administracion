import { supabaseAdmin } from '@/lib/supabaseServer';
import { currentGmvPeriod, type CurrentGmv } from '@/lib/currentGmv';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return Response.json({ error: 'Sesión requerida.' }, { status: 401 });
  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) return Response.json({ error: 'Sesión inválida.' }, { status: 401 });
  if (!user.email?.trim().toLowerCase().endsWith('@replylatam.com')) {
    return Response.json({ error: 'Acceso restringido a Reply Latam.' }, { status: 403 });
  }

  const period = currentGmvPeriod();
  const next = new Date(`${period}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const nextPeriod = next.toISOString().slice(0, 10);
  const snapshot: CurrentGmv = { period, bySeller: {}, closedBySeller: {} };

  try {
    for (let offset = 0; ; offset += 1000) {
      let pageData: any[] | null = null;
      let lastError: any = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const { data, error } = await supabaseAdmin.from('seguimiento_diario_proyecciones')
          .select('seller_id, fecha, currency_id, facturacion_acumulada_mes, promedio_diario, dias_transcurridos, proyeccion_fin_mes')
          .gte('fecha', period).lt('fecha', nextPeriod).not('proyeccion_fin_mes', 'is', null)
          .order('fecha', { ascending: false }).order('seller_id')
          .range(offset, offset + 999);
        if (!error) {
          pageData = data || [];
          break;
        }
        lastError = error;
        if (attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      if (!pageData) throw lastError;
      for (const row of pageData) snapshot.bySeller[String(row.seller_id)] ??= row;
      if (pageData.length < 1000) break;
    }

    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabaseAdmin.from('facturacion')
        .select('seller_id, valor_facturado').eq('periodo', period).eq('estado', 'REAL')
        .order('seller_id').range(offset, offset + 999);
      if (error) throw error;
      for (const row of data) {
        const id = String(row.seller_id);
        delete snapshot.bySeller[id];
        snapshot.closedBySeller[id] = Number(row.valor_facturado);
      }
      if (data.length < 1000) break;
    }
  } catch (error) {
    console.error('Error consultando el GMV del mes corriente:', error);
    return Response.json({ error: 'Proyección diaria temporalmente no disponible.' }, { status: 503 });
  }

  return Response.json(snapshot, { headers: { 'Cache-Control': 'private, no-store' } });
}
