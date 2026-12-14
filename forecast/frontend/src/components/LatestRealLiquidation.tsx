type Detail = {
  moneda?: string;
  gmvCurrency?: string;
  facturacion: number;
  fee: number | string | null;
  montoServicio: number;
  descuento?: number;
  botmaker: number;
  subtotal: number;
  iva: number;
  total: number;
  tc?: number;
  factUsd?: number;
  sodaDetails?: { montoAtencionML: number; montoWeb: number; sesiones: number };
};

export default function LatestRealLiquidation({ loading, error, period, detail }: {
  loading: boolean;
  error: boolean;
  period?: string;
  detail?: Detail;
}) {
  if (loading) return <p role="status">Cargando liquidación…</p>;
  if (error) return <p role="alert">No se pudo cargar la liquidación. Volvé a abrir la pestaña para reintentar.</p>;
  if (!period || !detail) return <p>No hay una liquidación real disponible para esta cuenta.</p>;

  const month = new Intl.DateTimeFormat('es-AR', {
    month: 'long', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(`${period}-01T00:00:00Z`));
  const money = (value: number, currency = detail.moneda) => currency
    ? new Intl.NumberFormat('es-AR', { style: 'currency', currency, currencyDisplay: 'code' }).format(value)
    : new Intl.NumberFormat('es-AR').format(value);
  const fee = detail.fee != null && Number.isFinite(Number(detail.fee))
    ? `${(Number(detail.fee) * 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })} %`
    : detail.fee ?? 'Sin dato';
  const serviceRows = detail.sodaDetails
    ? [['Atención Mercado Libre', detail.sodaDetails.montoAtencionML], ['Atención web', detail.sodaDetails.montoWeb]] as const
    : [['Honorarios por servicio', detail.montoServicio]] as const;

  return (
    <section className="space-y-4">
      <h3 className="text-base font-bold capitalize text-slate-900">{month}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-slate-500">Ventas del cliente (GMV)</p>
          <p className="mt-1 text-sm font-bold">{money(detail.facturacion, detail.gmvCurrency)}</p>
        </div>
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
          <p className="text-slate-500">Cargo aplicado</p>
          <p className="mt-1 text-sm font-bold">{fee}</p>
        </div>
      </div>
      <dl className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {[
          ...serviceRows, ['Descuento', -(detail.descuento || 0)], ['Botmaker', detail.botmaker],
          ['Subtotal neto', detail.subtotal], ['IVA', detail.iva], ['Total liquidado', detail.total]
        ].map(([label, value]) => (
          <div key={label} className={`flex justify-between gap-3 px-4 py-3 ${label === 'Total liquidado' ? 'bg-slate-50 font-bold' : ''}`}>
            <dt>{label}</dt><dd className="tabular-nums">{money(Number(value) || 0)}</dd>
          </div>
        ))}
      </dl>
      {detail.tc != null && <p>Tipo de cambio aplicado: {detail.tc.toLocaleString('es-AR')}</p>}
      {detail.factUsd != null && <p>Base convertida: {money(detail.factUsd, 'USD')}</p>}
    </section>
  );
}
