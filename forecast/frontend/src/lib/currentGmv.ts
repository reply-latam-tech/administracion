export type DailyGmv = {
  seller_id: number;
  fecha: string;
  currency_id: string;
  facturacion_acumulada_mes: number;
  promedio_diario: number;
  dias_transcurridos: number;
  proyeccion_fin_mes: number | null;
};

export type CurrentGmv = {
  period: string;
  bySeller: Record<string, DailyGmv>;
  closedBySeller: Record<string, number>;
};

export function currentGmvPeriod() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-01`;
}
