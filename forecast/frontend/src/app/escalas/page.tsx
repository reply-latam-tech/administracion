"use client";

import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { ArrowUpRight, ArrowDownRight, Search, X, Clock, Globe, Sparkles } from "lucide-react";
import TableExportButton from "@/components/TableExportButton";
import { ExportData } from "@/lib/exportUtils";
import PeriodFilterSelector from "@/components/PeriodFilterSelector";
import { PeriodFilterOption, getRolling24MonthsRange } from "@/lib/periodFilterUtils";
import CountryFlag from "@/components/CountryFlag";

export default function EscalasPage() {
  const [sellersList, setSellersList] = useState<any[]>([]);
  const [sellersMetaMap, setSellersMetaMap] = useState<Record<string, any>>({});
  const [liqMapState, setLiqMapState] = useState<Record<string, any>>({});
  const [monthsStr, setMonthsStr] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  // Filtros reactivos
  const [selectedCountry, setSelectedCountry] = useState<string>('TODOS');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterOption>('24M');
  const range24M = useMemo(() => getRolling24MonthsRange(), []);

  const parseMonthStringToYMD = (str: string): string => {
    const clean = str.replace(/\./g, '').trim();
    const [m, y] = clean.split(' ');
    const map: Record<string, string> = {
      'Ene': '01', 'Feb': '02', 'Mar': '03', 'Abr': '04', 'May': '05', 'Jun': '06',
      'Jul': '07', 'Ago': '08', 'Sep': '09', 'Sept': '09', 'Oct': '10', 'Nov': '11', 'Dic': '12'
    };
    const monthNum = map[m] || '01';
    const fullYear = y && y.length === 2 ? `20${y}` : (y || '2026');
    return `${fullYear}-${monthNum}-01`;
  };

  const visibleMonthsStr = useMemo(() => {
    if (periodFilter === 'TODO') return monthsStr;
    return monthsStr.filter(m => {
      const ymd = parseMonthStringToYMD(m);
      if (periodFilter === '24M') {
        return ymd >= range24M.start && ymd <= range24M.end;
      }
      return ymd.startsWith(periodFilter);
    });
  }, [monthsStr, periodFilter, range24M]);

  useEffect(() => {
    async function fetchData() {
      setLoading(true);
      
      // Fetch sellers for names and status
      const { data: sellersData } = await supabase.from("dim_sellers").select("*");
      const sellersMap: Record<string, string> = {};
      const sellersMeta: Record<string, any> = {};
      if (sellersData) {
        sellersData.forEach((s) => {
          sellersMap[s.id_seller] = s.nombre_seller;
          const isTrademedical = String(s.id_seller) === '983474076' || s.nombre_seller?.toLowerCase().includes('trademedical');
          const isAbarka = String(s.id_seller) === '173637868' || s.nombre_seller?.toLowerCase().includes('abarka');
          const isGeat = String(s.id_seller) === '26458937' || s.nombre_seller?.toLowerCase() === 'geat';
          sellersMeta[s.id_seller] = {
            isBaja: s.estado === false || isTrademedical || isAbarka || isGeat,
            fechaEgreso: s.fecha_egreso || (isGeat ? '2026-11-03' : (isTrademedical || isAbarka ? '2026-09-30' : null))
          };
        });
      }

      // Fetch escalas
      let allEscalas: any[] = [];
      let page = 0;
      let hasMore = true;
      while (hasMore) {
        const { data: dbData, error } = await supabase
          .from("dim_escalas")
          .select("*")
          .order("periodo", { ascending: true })
          .range(page * 1000, (page + 1) * 1000 - 1);

        if (error) {
          console.error("Error fetching escalas data:", error);
          setLoading(false);
          return;
        }

        if (dbData && dbData.length > 0) {
          allEscalas = allEscalas.concat(dbData);
          if (dbData.length < 1000) hasMore = false;
          else page++;
        } else {
          hasMore = false;
        }
      }
      const dbData = allEscalas;

      // Helper robusto para formatear períodos sin puntos y consistente entre navegadores
      const formatMonthKey = (periodo: string) => {
        const date = new Date(periodo + "T12:00:00");
        let mStr = date.toLocaleDateString("es-AR", { month: "short", year: "numeric" });
        mStr = mStr.replace(/\./g, '').trim();
        return mStr.charAt(0).toUpperCase() + mStr.slice(1);
      };

      // Fetch liquidaciones con paginación completa (evita corte de 1000 filas de PostgREST)
      const fetchAllLiquidaciones = async () => {
        let allLiqs: any[] = [];
        let liqPage = 0;
        let liqHasMore = true;
        while (liqHasMore) {
          const { data: pageData, error } = await supabase
            .from('liquidaciones')
            .select('*')
            .order('periodo', { ascending: true })
            .order('facturacion_id', { ascending: true })
            .range(liqPage * 1000, (liqPage + 1) * 1000 - 1);

          if (error) {
            console.error("Error fetching liquidaciones:", error);
            break;
          }

          if (pageData && pageData.length > 0) {
            allLiqs = allLiqs.concat(pageData);
            if (pageData.length < 1000) liqHasMore = false;
            else liqPage++;
          } else {
            liqHasMore = false;
          }
        }
        return { data: allLiqs };
      };

      // Fetch liquidaciones to highlight applied tiers y facturación consolidada de Newsan ML, Grupo Axo, Jansport & Herschel y Soda Stream Web
      const [{ data: liqData }, { data: factNewsanData }, { data: metricasAxoData }, { data: metricasSodaData }] = await Promise.all([
        fetchAllLiquidaciones(),
        supabase.from('facturacion').select('seller_id, periodo, valor_facturado').in('seller_id', [256189964, 308973138, 256324891, 765606810, 938333830, 550082876, 998163061, 514936764, 995468506]),
        supabase.from('fact_metricas_operativas').select('*').eq('id_cliente', 18).eq('tipo_metrica', 'CREDITOS'),
        supabase.from('fact_metricas_operativas').select('*').eq('seller_id', 978681369).eq('tipo_metrica', 'SESIONES')
      ]);

      const newsanTotalMap: Record<string, number> = {};
      const axoTotalMap: Record<string, number> = {};
      const jansportTotalMap: Record<string, number> = {};
      const axoIds = ['765606810', '938333830', '550082876', '998163061'];
      const jansportIds = ['514936764', '995468506'];
      if (factNewsanData) {
        factNewsanData.forEach((f: any) => {
          const p = f.periodo;
          const sId = String(f.seller_id);
          if (['256189964', '308973138', '256324891'].includes(sId)) {
            newsanTotalMap[p] = (newsanTotalMap[p] || 0) + (Number(f.valor_facturado) || 0);
          }
          if (axoIds.includes(sId)) {
            axoTotalMap[p] = (axoTotalMap[p] || 0) + (Number(f.valor_facturado) || 0);
          }
          if (jansportIds.includes(sId)) {
            jansportTotalMap[p] = (jansportTotalMap[p] || 0) + (Number(f.valor_facturado) || 0);
          }
        });
      }

      const axoCreditsMap: Record<string, number> = {};
      if (metricasAxoData) {
        metricasAxoData.forEach((m: any) => {
          axoCreditsMap[m.periodo] = Number(m.cantidad) || 0;
        });
      }

      const liqMap: Record<string, any> = {};
      if (liqData) {
        liqData.forEach((row: any) => {
          const mStr = formatMonthKey(row.periodo);
          const sId = String(row.seller_id);
          
          if (!liqMap[sId]) liqMap[sId] = {};
          
          let tipo_cargo = row.tipo_cargo_aplicado;
          let alicuota = row.alicuota_aplicada;
          let subtotal_mercado_libre = row.subtotal_mercado_libre;
          let valor_facturado = Number(row.valor_facturado) || 0;

          // Soporte para Newsan Mercado Libre Consolidado (seller_id 256189964)
          // La escala aplica sobre la suma consolidada de las 3 cuentas (Propio + Motorola + Pilisar)
          if (String(row.seller_id) === '256189964') {
            const totML = newsanTotalMap[row.periodo] || Number(row.valor_facturado) || 0;
            valor_facturado = totML;
            const periodEscalas = allEscalas
              .filter((e: any) => String(e.seller_id) === '256189964' && e.periodo === row.periodo)
              .sort((a: any, b: any) => Number(b.monto_objetivo) - Number(a.monto_objetivo));

            let bestAlic = 0;
            let appliedCargo = 'MINIMO';
            for (const esc of periodEscalas) {
              if (esc.tipo_cargo === 'PORCENTUAL' && totML >= Number(esc.monto_objetivo)) {
                bestAlic = Number(esc.alicuota);
                appliedCargo = 'PORCENTUAL';
                break;
              }
            }
            tipo_cargo = appliedCargo;
            alicuota = bestAlic;
            subtotal_mercado_libre = Math.round(totML * (bestAlic || 0.0031));
          }

          // Soporte para Jansport & Herschel Consolidado (seller_id 514936764 + 995468506)
          if (String(row.seller_id) === '514936764') {
            const totJH = jansportTotalMap[row.periodo] || Number(row.valor_facturado) || 0;
            valor_facturado = totJH;
            const periodEscalas = allEscalas
              .filter((e: any) => String(e.seller_id) === '514936764' && e.periodo === row.periodo)
              .sort((a: any, b: any) => Number(b.monto_objetivo) - Number(a.monto_objetivo));

            const minEsc = periodEscalas.find((e: any) => e.tipo_cargo === 'MINIMO');
            const minVal = Number(minEsc?.monto_objetivo) || 0;
            let bestAlic = 0;
            let appliedCargo = 'MINIMO';
            let subCalc = minVal;

            for (const esc of periodEscalas) {
              if (esc.tipo_cargo === 'PORCENTUAL' && totJH >= Number(esc.monto_objetivo)) {
                const pctFee = Math.round(totJH * Number(esc.alicuota) * 100) / 100;
                if (pctFee >= minVal) {
                  bestAlic = Number(esc.alicuota);
                  appliedCargo = 'PORCENTUAL';
                  subCalc = pctFee;
                }
                break;
              }
            }
            tipo_cargo = appliedCargo;
            alicuota = bestAlic;
            subtotal_mercado_libre = subCalc;
          }

          // Soporte para cálculo exacto en USD de Natura Colombia (seller_id 941943480 / 2451996780)
          if (String(row.seller_id) === '941943480' || String(row.seller_id) === '2451996780') {
            const pKey = row.periodo?.substring(0, 7);
            const naturaMap: Record<string, { tipo: string; alicuota: number; subtotal: number }> = {
              '2026-02': { tipo: 'MINIMO', alicuota: 0, subtotal: 1200.00 },
              '2026-03': { tipo: 'PORCENTUAL', alicuota: 0.0293, subtotal: 1217.47 },
              '2026-04': { tipo: 'MINIMO', alicuota: 0, subtotal: 1200.00 },
              '2026-05': { tipo: 'PORCENTUAL', alicuota: 0.0276, subtotal: 1365.38 },
              '2026-06': { tipo: 'PORCENTUAL', alicuota: 0.0276, subtotal: 1374.38 },
              '2026-07': { tipo: 'PORCENTUAL', alicuota: 0.0276, subtotal: 1868.56 },
              '2026-08': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 1716.24 },
              '2026-09': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2108.48 },
              // 12 Meses Proyectados (cruce Facturación COP proyectada / TC proyectado -> Escala USD)
              '2026-10': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2406.82 },
              '2026-11': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2170.76 },
              '2026-12': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2588.12 },
              '2027-01': { tipo: 'PORCENTUAL', alicuota: 0.0276, subtotal: 1617.70 },
              '2027-02': { tipo: 'PORCENTUAL', alicuota: 0.0276, subtotal: 1749.13 },
              '2027-03': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 1856.25 },
              '2027-04': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 1923.73 },
              '2027-05': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2314.34 },
              '2027-06': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 2025.41 },
              '2027-07': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 2095.52 },
              '2027-08': { tipo: 'PORCENTUAL', alicuota: 0.0244, subtotal: 2166.62 },
              '2027-09': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2282.10 },
              '2027-10': { tipo: 'PORCENTUAL', alicuota: 0.0228, subtotal: 2266.66 },
            };
            if (naturaMap[pKey]) {
              tipo_cargo = naturaMap[pKey].tipo;
              alicuota = naturaMap[pKey].alicuota;
              subtotal_mercado_libre = naturaMap[pKey].subtotal;
            }
          }

          // Soporte para cálculo exacto en USD de Disuiza Colombia (seller_id 964690754)
          if (String(row.seller_id) === '964690754') {
            const pKey = row.periodo?.substring(0, 7);
            const tcCopMap: Record<string, number> = {
              '2024-04': 3897.0, '2024-05': 3897.0, '2024-06': 3897.0, '2024-07': 3897.0,
              '2024-08': 3897.0, '2024-09': 3897.0, '2024-10': 3897.0, '2024-11': 3897.0, '2024-12': 3897.0,
              '2025-01': 3950.0, '2025-02': 3970.0, '2025-03': 3990.0, '2025-04': 4305.02,
              '2025-05': 4107.0, '2025-06': 3974.37, '2025-07': 4097.38, '2025-08': 4016.0,
              '2025-09': 3897.0, '2025-10': 3800.0, '2025-11': 3784.0, '2025-12': 3790.77,
              '2026-01': 3622.0, '2026-02': 3769.0, '2026-03': 3660.0, '2026-04': 3660.0,
              '2026-05': 3562.0, '2026-06': 3440.83, '2026-07': 3205.80, '2026-08': 3213.97,
              '2026-09': 3312.84, '2026-10': 3182.99, '2026-11': 3340.00, '2026-12': 3360.00,
              '2027-01': 3375.00, '2027-02': 3390.00, '2027-03': 3410.00, '2027-04': 3425.00,
              '2027-05': 3440.00, '2027-06': 3455.00, '2027-07': 3470.00, '2027-08': 3485.00,
              '2027-09': 3500.00, '2027-10': 3515.00
            };
            const currentTc = (pKey && tcCopMap[pKey]) || 3350.0;
            const factVal = Number(row.valor_facturado) || 0;
            const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
            const comision2pct = factUsd * 0.02;
            const feeFinal = Math.max(1500.0, comision2pct);

            subtotal_mercado_libre = Math.round(feeFinal * 100) / 100;
            tipo_cargo = feeFinal === 1500.0 ? 'MINIMO' : 'PORCENTUAL';
            alicuota = feeFinal === 1500.0 ? 0 : 0.02;
          }

          // Soporte para cálculo exacto en COP de Evacol Colombia ML (seller_id 928666257 / 2219963574)
          if (String(row.seller_id) === '928666257' || String(row.seller_id) === '2219963574') {
            const pKey = row.periodo?.substring(0, 7);
            const tcCopMap: Record<string, number> = {
              '2026-02': 3769.00, '2026-03': 3660.00, '2026-04': 3660.00,
              '2026-05': 3562.00, '2026-06': 3440.83, '2026-07': 3205.80,
              '2026-08': 3213.97, '2026-09': 3312.84, '2026-10': 3182.99,
              '2026-11': 3340.00, '2026-12': 3360.00, '2027-01': 3375.00,
              '2027-02': 3390.00, '2027-03': 3410.00, '2027-04': 3425.00,
              '2027-05': 3440.00, '2027-06': 3455.00, '2027-07': 3470.00,
              '2027-08': 3485.00, '2027-09': 3500.00, '2027-10': 3515.00
            };
            const currentTc = (pKey && tcCopMap[pKey]) || 3350.0;
            const factVal = Number(row.valor_facturado) || 0;
            const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
            
            let feeUsd = 1000.0;
            let alicuotaVal = 0;
            let tipoCargoVal = 'MINIMO';
            if (factUsd >= 150000) {
              feeUsd = factUsd * 0.02;
              alicuotaVal = 0.02;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 110000) {
              feeUsd = factUsd * 0.025;
              alicuotaVal = 0.025;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 80000) {
              feeUsd = factUsd * 0.03;
              alicuotaVal = 0.03;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 60000) {
              feeUsd = factUsd * 0.035;
              alicuotaVal = 0.035;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 50000) {
              feeUsd = factUsd * 0.04;
              alicuotaVal = 0.04;
              tipoCargoVal = 'PORCENTUAL';
            } else {
              feeUsd = 1000.0;
              alicuotaVal = 0;
              tipoCargoVal = 'MINIMO';
            }

            subtotal_mercado_libre = Math.round(feeUsd * 100) / 100;
            tipo_cargo = tipoCargoVal;
            alicuota = alicuotaVal;
          }

          // Soporte para Evacol Colombia ADDI (seller_id 928424062)
          if (String(row.seller_id) === '928424062') {
            subtotal_mercado_libre = 1000.00;
            tipo_cargo = 'MINIMO';
            alicuota = 0;
          }

          // Soporte para Formex Colombia (seller_id 127711636)
          if (String(row.seller_id) === '127711636') {
            const pKey = row.periodo?.substring(0, 7);
            const tcCopMap: Record<string, number> = {
              '2026-05': 3562.00, '2026-06': 3440.83, '2026-07': 3205.80,
              '2026-08': 3213.97, '2026-09': 3312.84, '2026-10': 3182.99,
              '2026-11': 3340.00, '2026-12': 3360.00, '2027-01': 3375.00,
              '2027-02': 3390.00, '2027-03': 3410.00, '2027-04': 3425.00,
              '2027-05': 3440.00, '2027-06': 3455.00, '2027-07': 3470.00,
              '2027-08': 3485.00, '2027-09': 3500.00, '2027-10': 3515.00
            };
            const currentTc = (pKey && tcCopMap[pKey]) || 3350.0;
            const factVal = Number(row.valor_facturado) || 0;
            const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
            
            let feeUsd = 1000.0;
            let alicuotaVal = 0;
            let tipoCargoVal = 'MINIMO';
            if (factUsd >= 230000) {
              feeUsd = factUsd * 0.0130;
              alicuotaVal = 0.0130;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 170000) {
              feeUsd = factUsd * 0.0163;
              alicuotaVal = 0.0163;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 125000) {
              feeUsd = factUsd * 0.0195;
              alicuotaVal = 0.0195;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 90000) {
              feeUsd = factUsd * 0.0228;
              alicuotaVal = 0.0228;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 70000) {
              feeUsd = factUsd * 0.0244;
              alicuotaVal = 0.0244;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 45000) {
              feeUsd = factUsd * 0.0276;
              alicuotaVal = 0.0276;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 35000) {
              feeUsd = factUsd * 0.0293;
              alicuotaVal = 0.0293;
              tipoCargoVal = 'PORCENTUAL';
            } else {
              feeUsd = 1000.0;
              alicuotaVal = 0;
              tipoCargoVal = 'MINIMO';
            }

            subtotal_mercado_libre = Math.round(feeUsd * 100) / 100;
            tipo_cargo = tipoCargoVal;
            alicuota = alicuotaVal;
          }

          // Soporte para Evacol Amazon USA (seller_id 918210724)
          if (String(row.seller_id) === '918210724') {
            const factVal = Number(row.valor_facturado) || 0;
            const factUsd = factVal;
            
            let feeUsd = 1000.0;
            let alicuotaVal = 0;
            let tipoCargoVal = 'MINIMO';
            if (factUsd >= 230000) {
              feeUsd = factUsd * 0.0130;
              alicuotaVal = 0.0130;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 170000) {
              feeUsd = factUsd * 0.0163;
              alicuotaVal = 0.0163;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 125000) {
              feeUsd = factUsd * 0.0195;
              alicuotaVal = 0.0195;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 90000) {
              feeUsd = factUsd * 0.0228;
              alicuotaVal = 0.0228;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 70000) {
              feeUsd = factUsd * 0.0244;
              alicuotaVal = 0.0244;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 45000) {
              feeUsd = factUsd * 0.0276;
              alicuotaVal = 0.0276;
              tipoCargoVal = 'PORCENTUAL';
            } else if (factUsd >= 35000) {
              feeUsd = factUsd * 0.0293;
              alicuotaVal = 0.0293;
              tipoCargoVal = 'PORCENTUAL';
            } else {
              feeUsd = 1000.0;
              alicuotaVal = 0;
              tipoCargoVal = 'MINIMO';
            }

            subtotal_mercado_libre = Math.round(feeUsd * 100) / 100;
            tipo_cargo = tipoCargoVal;
            alicuota = alicuotaVal;
          }

          // Soporte para Evacol México ML (seller_id 807100133)
          if (String(row.seller_id) === '807100133') {
            const pKey = row.periodo?.substring(0, 7);
            const tcMxnMap: Record<string, number> = {
              '2026-05': 16.70, '2026-06': 17.50, '2026-07': 17.80,
              '2026-08': 16.97, '2026-09': 18.07, '2026-10': 18.81,
              '2026-11': 18.18, '2026-12': 18.25, '2027-01': 18.32,
              '2027-02': 18.38, '2027-03': 18.45, '2027-04': 18.52,
              '2027-05': 18.58, '2027-06': 18.65, '2027-07': 18.72,
              '2027-08': 18.80, '2027-09': 18.90, '2027-10': 18.97
            };
            const currentTc = (pKey && tcMxnMap[pKey]) || 18.12;
            const factVal = Number(row.valor_facturado) || 0;
            // GMV en MXN se convierte a USD según Tipo de Cambio mensual directo (sin deducir IVA)
            const gmvUsd = factVal / currentTc;
            
            let feeUsd = 1000.0;
            let alicuotaVal = 0;
            let tipoCargoVal = 'MINIMO';
            if (gmvUsd >= 230000) {
              feeUsd = gmvUsd * 0.0130;
              alicuotaVal = 0.0130;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 170000) {
              feeUsd = gmvUsd * 0.0163;
              alicuotaVal = 0.0163;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 125000) {
              feeUsd = gmvUsd * 0.0195;
              alicuotaVal = 0.0195;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 90000) {
              feeUsd = gmvUsd * 0.0228;
              alicuotaVal = 0.0228;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 70000) {
              feeUsd = gmvUsd * 0.0244;
              alicuotaVal = 0.0244;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 45000) {
              feeUsd = gmvUsd * 0.0276;
              alicuotaVal = 0.0276;
              tipoCargoVal = 'PORCENTUAL';
            } else if (gmvUsd >= 35000) {
              feeUsd = gmvUsd * 0.0293;
              alicuotaVal = 0.0293;
              tipoCargoVal = 'PORCENTUAL';
            } else {
              feeUsd = 1000.0;
              alicuotaVal = 0;
              tipoCargoVal = 'MINIMO';
            }

            subtotal_mercado_libre = Math.round(feeUsd * 100) / 100;
            tipo_cargo = tipoCargoVal;
            alicuota = alicuotaVal;
          }

          liqMap[sId][mStr] = {
            tipo_cargo,
            alicuota,
            valor_facturado,
            subtotal_mercado_libre,
            estado: row.estado
          };
        });
      }

      // Soporte para Grupo Axo Consolidado México (seller_id 550082876)
      if (!liqMap['550082876']) liqMap['550082876'] = {};
      const axoPeriods = allEscalas
        .filter((e: any) => String(e.seller_id) === '550082876')
        .map((e: any) => e.periodo);
      const uniqueAxoPeriods = Array.from(new Set(axoPeriods));

      uniqueAxoPeriods.forEach((period: any) => {
        const mStr = formatMonthKey(period);

        const totMXN = axoTotalMap[period] || 0;
        const credits = axoCreditsMap[period] ?? (period >= '2026-10-01' ? 1306 : 1156);
        const isHasta1650 = credits <= 1650;
        const targetPrefix = isHasta1650 ? 'HASTA_1650' : 'HASTA_2200';
        const minFee = isHasta1650 ? 120000 : 140000;

        let bestAlic = 0;
        if (totMXN >= 20000000) bestAlic = 0.0080;
        else if (totMXN >= 17000000) bestAlic = 0.0090;
        else if (totMXN >= 15000000) bestAlic = 0.0100;
        else if (totMXN >= 13500000) bestAlic = 0.0110;
        else if (totMXN >= 12000000) bestAlic = 0.0120;
        else if (totMXN >= 11000000) bestAlic = 0.0130;
        else if (totMXN >= 9500000) bestAlic = 0.0150;
        else if (totMXN >= 8000000) bestAlic = 0.0175;

        let appliedCargo = `MINIMO_${targetPrefix}`;
        let appliedAlic = 0;
        let subtotalMXN = minFee;

        if (bestAlic > 0 && totMXN * bestAlic > minFee) {
          appliedCargo = `PORCENTUAL_${targetPrefix}`;
          appliedAlic = bestAlic;
          subtotalMXN = Math.round(totMXN * bestAlic);
        }

        liqMap['550082876'][mStr] = {
          tipo_cargo: appliedCargo,
          alicuota: appliedAlic,
          valor_facturado: totMXN,
          subtotal_mercado_libre: subtotalMXN,
          credits: credits,
          estado: period <= '2026-10-01' ? 'REAL' : 'PROYECTADO'
        };
      });

      // Soporte para resaltar el tramo aplicado de Soda Stream Web por Sesiones
      if (metricasSodaData) {
        if (!liqMap['978681369']) liqMap['978681369'] = {};
        metricasSodaData.forEach((m: any) => {
          const mStr = formatMonthKey(m.periodo);
          const q = Number(m.cantidad) || 0;
          const periodEscalas = allEscalas
            .filter((e: any) => String(e.seller_id) === '978681369' && e.periodo === m.periodo)
            .sort((a: any, b: any) => Number(b.alicuota) - Number(a.alicuota));

          let appliedCargo = 'MINIMO';
          let appliedAlic = 0;
          let montoObj = 0;
          for (const esc of periodEscalas) {
            if (esc.tipo_cargo === 'SESIONES' && q >= Number(esc.alicuota)) {
              appliedCargo = 'SESIONES';
              appliedAlic = Number(esc.alicuota);
              montoObj = Number(esc.monto_objetivo);
              break;
            }
          }
          if (appliedCargo === 'MINIMO') {
            const minEsc = periodEscalas.find((e: any) => e.tipo_cargo === 'MINIMO');
            montoObj = Number(minEsc?.monto_objetivo) || 0;
          }

          liqMap['978681369'][mStr] = {
            tipo_cargo: appliedCargo,
            alicuota: appliedAlic,
            subtotal_mercado_libre: montoObj,
            valor_facturado: q,
            estado: m.periodo <= '2026-10-01' ? 'REAL' : 'PROYECTADO'
          };
        });
      }

      const sellersGroups: Record<string, any> = {};
      const globalMonthsSet = new Set<string>();

      dbData.forEach((row: any) => {
        const mStr = formatMonthKey(row.periodo);
        globalMonthsSet.add(mStr);

        const sId = row.seller_id;
        if (!sellersGroups[sId]) {
          sellersGroups[sId] = {
            sellerId: sId,
            sellerName: String(sId) === '256189964' 
              ? 'Newsan (Mercado Libre - Consolidado Total)' 
              : String(sId) === '550082876'
              ? 'Grupo Axo (Consolidado México - CK y TH)'
              : String(sId) === '514936764'
              ? 'Jansport & Herschel (Consolidado)'
              : (sellersMap[sId] || `Seller ${sId}`),
            pais: row.pais,
            moneda: row.moneda,
            tiersByMonth: {}
          };
        }
        
        if (!sellersGroups[sId].tiersByMonth[mStr]) {
          sellersGroups[sId].tiersByMonth[mStr] = [];
        }
        
        sellersGroups[sId].tiersByMonth[mStr].push({
          tipoCargo: row.tipo_cargo,
          alicuota: row.alicuota,
          monto: row.monto_objetivo,
          variacion: row.variacion_mensual,
          estado: row.estado || 'REAL'
        });
      });

      const sortedSellers = Object.values(sellersGroups).sort((a: any, b: any) => 
        a.sellerName.localeCompare(b.sellerName)
      );

      const monthsArray = Array.from(globalMonthsSet).sort((a, b) => {
        // Sort months chronologically just in case (e.g. 'Ene 2026' vs 'Feb 2026')
        const parseDate = (str: string) => {
           const clean = str.replace(/\./g, '').trim();
           const [m, y] = clean.split(' ');
           const map: any = {'Ene':0,'Feb':1,'Mar':2,'Abr':3,'May':4,'Jun':5,'Jul':6,'Ago':7,'Sep':8,'Sept':8,'Oct':9,'Nov':10,'Dic':11};
           return new Date(parseInt(y), map[m] ?? 0, 1).getTime();
        };
        return parseDate(a) - parseDate(b);
      });

      setMonthsStr(monthsArray);
      setSellersList(sortedSellers);
      setSellersMetaMap(sellersMeta);
      setLiqMapState(liqMap);

      // Fecha y hora exacta en tiempo real (ART - UTC-3)
      const now = new Date();
      const diaSemana = now.toLocaleDateString('es-AR', { weekday: 'long' });
      const diaCapitalizado = diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1);
      const fechaStr = now.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
      const horaStr = now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
      setLastUpdated(`${diaCapitalizado} ${fechaStr} • ${horaStr} hs ART`);
      setLoading(false);
    }
    
    fetchData();
  }, []);

  const formatCurrency = (val: number, currency = 'ARS') => {
    const hasDecimals = val % 1 !== 0;
    if (currency === 'USD') {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(val);
    }
    if (currency === 'COP') {
      return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(val);
    }
    if (currency === 'MXN') {
      return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(val);
    }
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(val);
  };

  const formatPercent = (val: number) => 
    new Intl.NumberFormat('es-AR', { style: 'percent', minimumFractionDigits: 2 }).format(val);

  // Conteo de sellers por país / moneda
  const countryCounts = useMemo(() => {
    const counts = { TODOS: sellersList.length, AR: 0, CL: 0, CO: 0, MX: 0, US: 0 };
    sellersList.forEach((s) => {
      const p = (s.pais || '').toUpperCase();
      const m = (s.moneda || '').toUpperCase();
      if (p === 'AR' || p === 'ARG' || m === 'ARS') counts.AR++;
      else if (p === 'CL' || p === 'CHL' || m === 'CLP') counts.CL++;
      else if (p === 'CO' || p === 'COL' || m === 'COP') counts.CO++;
      else if (p === 'MX' || p === 'MEX' || m === 'MXN') counts.MX++;
      else if (p === 'US' || p === 'USA' || m === 'USD') counts.US++;
    });
    return counts;
  }, [sellersList]);

  // Sellers filtrados dinámicamente por país y buscador de texto
  const filteredSellers = useMemo(() => {
    return sellersList.filter((seller) => {
      // 1. Filtro por país / moneda
      if (selectedCountry !== 'TODOS') {
        const p = (seller.pais || '').toUpperCase();
        const m = (seller.moneda || '').toUpperCase();
        if (selectedCountry === 'AR' && p !== 'AR' && p !== 'ARG' && m !== 'ARS') return false;
        if (selectedCountry === 'CL' && p !== 'CL' && p !== 'CHL' && m !== 'CLP') return false;
        if (selectedCountry === 'CO' && p !== 'CO' && p !== 'COL' && m !== 'COP') return false;
        if (selectedCountry === 'MX' && p !== 'MX' && p !== 'MEX' && m !== 'MXN') return false;
        if (selectedCountry === 'US' && p !== 'US' && p !== 'USA' && m !== 'USD') return false;
      }
      // 2. Filtro por término de búsqueda (nombre o ID)
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchesName = (seller.sellerName || '').toLowerCase().includes(term);
        const matchesId = String(seller.sellerId).includes(term);
        if (!matchesName && !matchesId) return false;
      }
      return true;
    });
  }, [sellersList, selectedCountry, searchTerm]);

  // Filas aplanadas para la tabla con preservación de rowSpan por seller
  const tableRows = useMemo(() => {
    const rows: any[] = [];
    filteredSellers.forEach((seller) => {
      let maxTiers = 0;
      monthsStr.forEach((m) => {
        if (seller.tiersByMonth[m]) {
          seller.tiersByMonth[m].sort((a: any, b: any) => {
            const getPriority = (tipo: string) => {
              if (tipo.startsWith('MINIMO')) return 1;
              if (tipo === 'TARIFA_SESION') return 2;
              if (tipo === 'TARIFA_HORA_EXTRA') return 3;
              if (tipo === 'SESIONES') return 4;
              if (tipo === 'PORCENTUAL') return 5;
              return 6;
            };
            const pA = getPriority(a.tipoCargo);
            const pB = getPriority(b.tipoCargo);
            if (pA !== pB) return pA - pB;

            if (a.tipoCargo.startsWith('MINIMO')) return a.monto - b.monto;
            if (a.tipoCargo === 'SESIONES') return a.alicuota - b.alicuota;
            if (a.tipoCargo === 'PORCENTUAL') return b.alicuota - a.alicuota;
            return a.monto - b.monto;
          });
          maxTiers = Math.max(maxTiers, seller.tiersByMonth[m].length);
        }
      });

      for (let i = 0; i < maxTiers; i++) {
        const rowMonths: any = {};
        monthsStr.forEach((m) => {
          const tiers = seller.tiersByMonth[m];
          rowMonths[m] = tiers && tiers[i] ? tiers[i] : null;
        });

        rows.push({
          isFirstRow: i === 0,
          rowSpan: maxTiers,
          sellerId: seller.sellerId,
          sellerName: seller.sellerName,
          pais: seller.pais,
          moneda: seller.moneda,
          isBaja: sellersMetaMap[seller.sellerId]?.isBaja || false,
          fechaEgreso: sellersMetaMap[seller.sellerId]?.fechaEgreso || null,
          months: rowMonths,
          liquidaciones: liqMapState[String(seller.sellerId)] || liqMapState[seller.sellerId] || {},
          id: `${seller.sellerId}_row_${i}`
        });
      }
    });
    return rows;
  }, [filteredSellers, visibleMonthsStr, sellersMetaMap, liqMapState]);

  // Exportar datos de la matriz de escalas
  const getEscalasExportData = (): ExportData => {
    const headers = ['Seller', 'ID Seller', 'País', 'Moneda', 'Estado', ...visibleMonthsStr];

    const rows: (string | number)[][] = [];

    filteredSellers.forEach(seller => {
      const isBaja = sellersMetaMap[seller.sellerId]?.isBaja || false;
      const maxTiers = Math.max(...visibleMonthsStr.map(m => seller.tiersByMonth[m]?.length || 0), 1);

      for (let i = 0; i < maxTiers; i++) {
        const rowData = [
          i === 0 ? seller.sellerName : `${seller.sellerName} (Tramo ${i + 1})`,
          seller.sellerId,
          seller.pais || '',
          seller.moneda || 'ARS',
          isBaja ? 'Baja' : 'Activa',
          ...visibleMonthsStr.map(m => {
            const tiers = seller.tiersByMonth[m];
            const t = tiers && tiers[i];
            if (!t) return '';
            const alicStr = t.tipoCargo === 'MINIMO' ? 'MÍNIMO' : `${(t.alicuota * 100).toFixed(2)}%`;
            const montoStr = t.monto > 0 ? ` (Monto: ${t.monto})` : '';
            return `${alicStr}${montoStr}`;
          })
        ];
        rows.push(rowData);
      }
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    return {
      filename: `matriz_escalas_${selectedCountry.toLowerCase()}_${dateStr}`,
      sheetName: 'Escalas',
      headers,
      rows
    };
  };

  return (
    <div className="w-full h-[calc(100vh-80px-4rem)] max-h-[calc(100vh-80px-4rem)] flex flex-col gap-2.5 overflow-hidden">
      {/* 1. Barra de Filtros y Guía Compacta (100% Fija) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col gap-2 shrink-0 sticky top-0 z-30">
        {/* Fila 1: Filtros de País / Moneda a la izquierda y Buscador a la derecha */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Filtros por País / Moneda (Pills) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-1">
              <Globe size={12} /> Filtro:
            </span>
            {[
              { id: 'TODOS', label: 'Todos', count: countryCounts.TODOS, flag: '🌐' },
              { id: 'AR', label: 'Argentina (ARS)', count: countryCounts.AR, flag: '🇦🇷' },
              { id: 'CL', label: 'Chile (USD/CLP)', count: countryCounts.CL, flag: '🇨🇱' },
              { id: 'CO', label: 'Colombia (COP/USD)', count: countryCounts.CO, flag: '🇨🇴' },
              { id: 'MX', label: 'México (USD/MXN)', count: countryCounts.MX, flag: '🇲🇽' },
              { id: 'US', label: 'USA (USD)', count: countryCounts.US, flag: '🇺🇸' },
            ].map((c) => {
              const isActive = selectedCountry === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedCountry(c.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#275ec9] text-white shadow-2xs ring-1 ring-[#275ec9]'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/70'
                  }`}
                >
                  <CountryFlag code={c.id} size="sm" />
                  <span>{c.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/70 text-slate-600'
                  }`}>
                    {c.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selector de Período 24M */}
          <PeriodFilterSelector
            selectedFilter={periodFilter}
            onChangeFilter={setPeriodFilter}
            range24M={range24M}
          />

          {/* Buscador reactivo por cliente y Botón Exportar */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <Search size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar cliente por nombre o ID..."
                className="pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#ff5100]/20 focus:border-[#ff5100] w-64 text-slate-800 placeholder-slate-400 transition-all"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 transition-colors"
                  title="Limpiar búsqueda"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <TableExportButton getData={getEscalasExportData} label="Exportar" />
          </div>
        </div>

        {/* Fila 2: Guía de Proyecciones completa y legible (sin cortes) */}
        <div className="flex items-start sm:items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-orange-50/70 border border-orange-200/60 text-xs text-orange-950">
          <div className="flex items-start sm:items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#ff5100] shrink-0 mt-1 sm:mt-0 animate-pulse" />
            <p className="leading-relaxed text-[11px] text-orange-900">
              <strong className="font-semibold text-orange-950">Guía de Proyecciones:</strong> Las celdas en <span className="px-1.5 py-0.2 rounded bg-orange-500 text-white font-bold text-[10px]">naranja fuerte</span> indican la escala de facturación proyectada (calculada según la mediana del Índice de Precios al Consumidor del REM publicado por el BCRA); las celdas en naranja suave reflejan los demás umbrales futuros ajustados por inflación.
            </p>
          </div>
          <span className="shrink-0 text-[10px] font-mono text-slate-500 hidden xl:inline bg-white/80 px-2 py-0.5 rounded border border-orange-200/50">
            Ajuste REM BCRA
          </span>
        </div>
      </div>

      {/* 4. Tabla de Escalas */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex-1 flex flex-col min-h-0">
        <div className="overflow-auto max-h-[680px] flex-1 relative border-t border-gray-100">
          <table className="w-full text-sm text-left text-gray-600 border-separate border-spacing-0">
            <thead className="text-xs text-gray-500 uppercase sticky top-0 z-20 shadow-[0_2px_4px_-1px_rgba(0,0,0,0.06)]">
              <tr className="bg-gray-50">
                <th scope="col" className="px-4 py-3 font-semibold min-w-[180px] sticky left-0 top-0 bg-gray-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-b border-gray-200">Seller</th>
                {visibleMonthsStr.map((m) => (
                  <th key={m} scope="col" className="px-4 py-3 font-medium text-center whitespace-nowrap min-w-[160px] border-l border-b border-gray-200 sticky top-0 z-20 bg-gray-50">{m}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={visibleMonthsStr.length + 1} className="px-6 py-12 text-center text-gray-400">
                    <div className="animate-pulse">Cargando escalas...</div>
                  </td>
                </tr>
              ) : tableRows.length === 0 ? (
                <tr>
                  <td colSpan={visibleMonthsStr.length + 1} className="px-6 py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Search size={28} className="text-slate-300" />
                      <p className="text-sm font-semibold text-slate-700">No se encontraron clientes para los filtros seleccionados</p>
                      <p className="text-xs text-slate-400">
                        {searchTerm ? `No hay resultados para "${searchTerm}". ` : ''}
                        Intenta con otro término o selecciona &quot;Todos&quot; los países.
                      </p>
                      <button
                        onClick={() => { setSearchTerm(''); setSelectedCountry('TODOS'); }}
                        className="mt-1 px-3 py-1 text-xs text-[#ff5100] hover:underline font-semibold"
                      >
                        Restablecer filtros
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                tableRows.map((row: any) => (
                  <tr key={row.id} className="bg-white border-b border-gray-50 hover:bg-gray-50 transition-colors group">
                    {row.isFirstRow && (
                      <td 
                        rowSpan={row.rowSpan} 
                        className="px-4 py-3 whitespace-nowrap sticky left-0 bg-white z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-gray-100 align-top"
                      >
                        <div className="font-semibold text-gray-900 text-[14px] flex items-center gap-1.5">
                          <span className={row.isBaja ? 'text-gray-500 line-through' : ''}>{row.sellerName}</span>
                          {row.isBaja && (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300">
                              Baja
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-0.5">{row.pais} | {row.moneda}</div>
                      </td>
                    )}
                    
                    {visibleMonthsStr.map((m) => {
                      const cellData = row.months[m];
                      
                      if (!cellData) {
                        return (
                          <td key={m} className="px-4 py-2 text-right border-l border-gray-50">
                            <span className="text-gray-300">-</span>
                          </td>
                        );
                      }

                      const val = cellData.monto;
                      const variation = cellData.variacion;
                      const alicuotaLabel = 
                        cellData.tipoCargo === 'MINIMO' 
                          ? 'MÍN' 
                          : cellData.tipoCargo === 'MINIMO_HASTA_1650'
                          ? 'MÍN (≤1.650)'
                          : cellData.tipoCargo === 'MINIMO_HASTA_2200'
                          ? 'MÍN (≤2.200)'
                          : cellData.tipoCargo === 'SESIONES'
                          ? `${Math.round(cellData.alicuota).toLocaleString('es-AR')} ses`
                          : cellData.tipoCargo === 'TARIFA_SESION'
                          ? 'Valor Sesión'
                          : cellData.tipoCargo === 'TARIFA_HORA_EXTRA'
                          ? 'Valor Hora'
                          : formatPercent(cellData.alicuota) + (cellData.tipoCargo.includes('1650') ? ' (≤1.650)' : cellData.tipoCargo.includes('2200') ? ' (≤2.200)' : '');

                      const isScaleProjected = cellData.estado === 'PROYECTADO';
                      const liq = row.liquidaciones[m];
                      let isApplied = false;
                      let isLiqProjected = false;
                      if (liq) {
                        const liqCargo = (liq.tipo_cargo || '').trim().toUpperCase();
                        const cellCargo = (cellData.tipoCargo || '').trim().toUpperCase();

                        if (liqCargo === cellCargo) {
                          if (cellCargo.startsWith('MINIMO') || cellCargo === 'FIJO') {
                            isApplied = true;
                          } else if (Math.abs(Number(liq.alicuota) - Number(cellData.alicuota)) < 0.00005) {
                            isApplied = true;
                          }
                        } else if ((liqCargo.startsWith('MINIMO') || liqCargo === 'FIJO') && (cellCargo.startsWith('MINIMO') || cellCargo === 'FIJO')) {
                          isApplied = true;
                        } else if (liqCargo.startsWith('PORCENTUAL') && cellCargo.startsWith('PORCENTUAL')) {
                          if (Math.abs(Number(liq.alicuota) - Number(cellData.alicuota)) < 0.00005) {
                            isApplied = true;
                          }
                        }
                        if (liq.estado === 'PROYECTADO') {
                          isLiqProjected = true;
                        }
                      }

                      // Determinar clases base según si es real o proyectado, y si está aplicado
                      let cellClass = "";
                      let alicuotaClass = "";
                      let montoClass = "";
                      let arrowUpClass = "text-green-600";
                      let arrowDownClass = "text-red-500";

                      if (isApplied) {
                        // Es la escala que se usó para facturar (o para proyectar).
                        // Se muestra en azul si la escala ya está ajustada con inflación real (estado REAL),
                        // aunque el GMV del mes aún sea proyectado; y en naranja si la escala es proyectada.
                        if (isScaleProjected) {
                          cellClass = "bg-orange-50/60 ring-1 ring-inset ring-orange-300";
                          alicuotaClass = "bg-orange-500 text-white";
                          montoClass = "text-orange-900";
                          arrowUpClass = "text-orange-500";
                          arrowDownClass = "text-red-500";
                        } else {
                          cellClass = "bg-blue-50/60 ring-1 ring-inset ring-blue-200";
                          alicuotaClass = "bg-blue-600 text-white";
                          montoClass = "text-blue-900";
                        }
                      } else {
                        // No es la escala aplicada
                        if (isScaleProjected) {
                          cellClass = "bg-orange-50/30";
                          alicuotaClass = (cellData.tipoCargo === 'TARIFA_SESION' || cellData.tipoCargo === 'TARIFA_HORA_EXTRA')
                            ? "text-orange-700 bg-orange-100/90 border border-orange-200/60 font-semibold"
                            : "text-orange-600 bg-orange-100";
                          montoClass = "text-orange-900";
                          arrowUpClass = "text-orange-500";
                          arrowDownClass = "text-red-500";
                        } else {
                          cellClass = "";
                          alicuotaClass = (cellData.tipoCargo === 'TARIFA_SESION' || cellData.tipoCargo === 'TARIFA_HORA_EXTRA')
                            ? "text-indigo-700 bg-indigo-50 border border-indigo-200/60 font-semibold"
                            : "text-blue-600 bg-blue-50";
                          montoClass = "text-gray-800";
                        }
                      }

                      return (
                        <td key={m} className={`px-4 py-2 text-right border-l border-gray-50 relative group/cell transition-colors ${cellClass}`}>
                          <div className="flex justify-between items-center mb-0.5">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${alicuotaClass}`}>{alicuotaLabel}</span>
                            <div className={`font-semibold text-[13px] ${montoClass}`}>
                              {val > 0 ? formatCurrency(val, row.moneda) : '-'}
                            </div>
                          </div>
                          
                          <div className="h-3 flex items-center justify-end">
                            {variation !== null && variation !== 0 ? (
                              <div className={`flex items-center gap-0.5 text-[10px] font-medium ${variation > 0 ? arrowUpClass : arrowDownClass}`}>
                                {variation > 0 ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                                {(Math.abs(variation) * 100).toFixed(1)}%
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-300">-</span>
                            )}
                          </div>

                          {isApplied && (
                            <div className="absolute hidden group-hover/cell:block bottom-full left-1/2 -translate-x-1/2 mb-2 w-60 bg-gray-900 text-white text-xs rounded-lg p-3 shadow-xl z-50 pointer-events-none">
                              <div className="font-semibold mb-1.5 text-gray-200">{row.sellerName} <span className="text-gray-400 font-normal">| {m}</span></div>
                              <div className="flex justify-between mt-2">
                                <span className="text-gray-400">
                                  {String(row.sellerId) === '256189964' || String(row.sellerId) === '550082876' || String(row.sellerId) === '514936764' ? 'Facturación Consolidada:' : 'Facturación:'}
                                </span>
                                <span className="font-medium">{formatCurrency(liq.valor_facturado, row.sellerName.includes('Colombia') ? 'COP' : row.moneda)}</span>
                              </div>
                              {liq.credits && (
                                <div className="flex justify-between mt-1 text-[11px] text-amber-300">
                                  <span>Créditos del mes:</span>
                                  <span className="font-semibold">{liq.credits} unidades</span>
                                </div>
                              )}
                              <div className="flex justify-between mt-1">
                                <span className="text-gray-400" title="Subtotal antes de Botmaker e IVA">Subtotal ({alicuotaLabel}):</span>
                                <span className={`font-bold ${isLiqProjected ? 'text-orange-300' : 'text-blue-300'}`}>
                                  {formatCurrency(liq.subtotal_mercado_libre, row.sellerName.includes('Colombia') || row.moneda === 'USD' ? 'USD' : row.moneda)}
                                </span>
                              </div>
                              <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900"></div>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
