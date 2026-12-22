'use client';

import React, { useEffect, useState, useMemo, Suspense, Fragment } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { 
  BarChart3, 
  Table, 
  TrendingUp, 
  Wallet, 
  Calendar, 
  Globe, 
  Filter, 
  Sparkles, 
  CheckCircle2, 
  Layers, 
  ArrowUpRight, 
  ArrowDownRight,
  Search,
  DollarSign,
  Coins,
  Percent,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Minus
} from 'lucide-react';
import CountryFlag from '@/components/CountryFlag';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ReferenceLine, 
  Cell 
} from 'recharts';
import { getRateToUSD, formatMoney, convertCurrency } from '@/lib/exchangeRates';
import { useCurrentGmv } from '@/lib/useCurrentGmv';
import CurrentGmvNotice from '@/components/CurrentGmvNotice';
import LatestRealLiquidation from '@/components/LatestRealLiquidation';
import { useExchangeRates } from '@/context/ExchangeRateContext';
import TableExportButton from '@/components/TableExportButton';
import { ExportData } from '@/lib/exportUtils';
import PeriodFilterSelector from '@/components/PeriodFilterSelector';
import { PeriodFilterOption, getRolling24MonthsRange, filterPeriodosList } from '@/lib/periodFilterUtils';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

interface MonthMeta {
  key: string;           // "2026-03"
  periodoDate: string;   // "2026-03-01"
  label: string;         // "Marzo 2026"
  shortLabel: string;    // "Mar 26"
  isProjected: boolean;
}

interface CountryMeta {
  code: string;
  name: string;
  flag: string;
  currency: string;
  gmvCurrency?: string;
  symbol: string;
  isBaja?: boolean;
}

function MetasFacturacionContent({ directorySellerId }: { directorySellerId?: string }) {
  const { period: currentPeriod, bySeller: dailyGmv, error: gmvError } = useCurrentGmv(!directorySellerId);
  const [currentScales, setCurrentScales] = useState<any[]>([]);
  const [loadError, setLoadError] = useState(false);
  const { rates } = useExchangeRates();
  const searchParams = useSearchParams();
  const router = useRouter();
  
  // Pestaña activa sincronizada con la URL (?view=subtotales o ?view=detallado)
  const viewParam = searchParams.get('view');
  const countryParam = searchParams.get('country');
  const activeTab = viewParam === 'detallado' ? 'detallado' : 'subtotales';

  // Filtro de país / moneda activo (inicializado desde URL o 'AR' por defecto)
  const [selectedCountry, setSelectedCountry] = useState<string>(countryParam || 'AR');

  // Vista multimoneda: 'ORIGINAL' (moneda corriente de cada cuenta/país) | 'USD' | 'ARS'
  const [currencyView, setCurrencyView] = useState<'ORIGINAL' | 'USD' | 'ARS'>('ORIGINAL');

  // Estado de colapso de secciones por país cuando se visualiza 'ALL' (Todos los mercados)
  const [collapsedCountries, setCollapsedCountries] = useState<Record<string, boolean>>({});

  const toggleCountryCollapse = (countryCode: string) => {
    setCollapsedCountries(prev => ({
      ...prev,
      [countryCode]: !prev[countryCode]
    }));
  };

  // Si cambia el query param country en la URL, sincronizar estado local
  useEffect(() => {
    if (countryParam && countryParam !== selectedCountry) {
      setSelectedCountry(countryParam);
    }
  }, [countryParam]);

  const handleTabChange = (tab: 'subtotales' | 'detallado') => {
    router.replace(`/liquidaciones?view=${tab}&country=${selectedCountry}`);
  };

  // Cliente seleccionado en la tabla para dinamizar el gráfico y cards (null = todos)
  const [selectedSellerId, setSelectedSellerId] = useState<string | null>(null);
  
  // Modo de variación porcentual: 'mensual' (MoM), 'diaria' (Run-rate diario), 'anual' (YoY), 'none' (ocultar)
  const [variationMode, setVariationMode] = useState<'mensual' | 'diaria' | 'anual' | 'none'>('mensual');

  // Filtro temporal: "LAST_12" (6 reales + 6 proyectados), "2026", "REAL_ONLY", "ALL"
  const [timelineFilter, setTimelineFilter] = useState<PeriodFilterOption>('24M');
  const range24M = useMemo(() => getRolling24MonthsRange(), []);
  
  // Búsqueda de cliente
  const [searchTerm, setSearchTerm] = useState('');

  // Altura maximizada/expandida de tabla principal
  const [isTableExpanded, setIsTableExpanded] = useState<boolean>(false);

  // Sub-vista de Detalle por Concepto: 'historico' (tabla matriz general) | 'cards' (tarjetas por cliente mensual)
  const [conceptSubView, setConceptSubView] = useState<'historico' | 'cards'>('historico');
  const [selectedCardMonth, setSelectedCardMonth] = useState<string>('');

  // Si cambia el país, sincronizar con URL y resetear cliente seleccionado
  const handleCountryChange = (countryCode: string) => {
    setSelectedCountry(countryCode);
    setSelectedSellerId(null);
    router.replace(`/liquidaciones?view=${activeTab}&country=${countryCode}`);
  };

  // Función para obtener la cantidad de días del mes
  const getDaysInMonth = (monthKey: string) => {
    if (!monthKey) return 30;
    const parts = monthKey.split('-');
    const year = Number(parts[0]) || 2026;
    const month = Number(parts[1]) || 1;
    return new Date(year, month, 0).getDate();
  };

  // Función para calcular la variación porcentual entre dos valores según el modo seleccionado
  const calculateVariation = (
    currentVal: number,
    prevVal: number,
    currentMonthKey: string,
    prevMonthKey: string,
    mode: 'mensual' | 'diaria' | 'anual' | 'none'
  ): number | null => {
    if (mode === 'none') return null;
    if (!prevVal || prevVal <= 0 || !currentVal || currentVal <= 0) return null;

    if (mode === 'mensual' || mode === 'anual') {
      return (currentVal - prevVal) / prevVal;
    }

    // Variación diaria: normalizada por días en cada mes
    const currentDays = getDaysInMonth(currentMonthKey);
    const prevDays = getDaysInMonth(prevMonthKey);
    const currentDaily = currentVal / currentDays;
    const prevDaily = prevVal / prevDays;

    if (prevDaily <= 0) return null;
    return (currentDaily - prevDaily) / prevDaily;
  };

  // Helper para resolver el valor y período de comparación según el modo (mensual/diaria vs anual YoY)
  const getComparisonData = (
    mKey: string,
    mode: 'mensual' | 'diaria' | 'anual' | 'none',
    monthsRecord: Record<string, any> | undefined,
    monthsListRef: MonthMeta[]
  ): { compVal: number; compKey: string } => {
    if (mode === 'none' || !monthsRecord) return { compVal: 0, compKey: '' };

    if (mode === 'anual') {
      const [year, month] = mKey.split('-').map(Number);
      const yoyKey = `${year - 1}-${String(month).padStart(2, '0')}`;
      const item = monthsRecord[yoyKey];
      const compVal = typeof item === 'number' ? item : (item?.subtotal || 0);
      return { compVal, compKey: yoyKey };
    }

    const curIdx = monthsListRef.findIndex(x => x.key === mKey);
    const prevMonth = curIdx > 0 ? monthsListRef[curIdx - 1] : null;
    const compKey = prevMonth?.key || '';
    const item = prevMonth ? monthsRecord[compKey] : null;
    const compVal = typeof item === 'number' ? item : (item?.subtotal || 0);
    return { compVal, compKey };
  };

  const [loading, setLoading] = useState(true);
  const [rawLiquidaciones, setRawLiquidaciones] = useState<any[]>([]);
  const [sellersMap, setSellersMap] = useState<Record<string, any>>({});
  const [monthsList, setMonthsList] = useState<MonthMeta[]>([]);
  const [storedSubAccounts, setNewsanSubAccounts] = useState<Record<string, Record<string, number>>>({});
  const [newsanMetricas, setNewsanMetricas] = useState<Record<string, { sesiones: number; horas: number }>>({});
  const [sodaEscalas, setSodaEscalas] = useState<any[]>([]);
  const [sodaMetricas, setSodaMetricas] = useState<Record<string, number>>({});
  const [axoCredits, setAxoCredits] = useState<Record<string, number>>({});
  const [newsanChileExpanded, setNewsanChileExpanded] = useState<boolean>(true);
  const [evacolExpanded, setEvacolExpanded] = useState<boolean>(true);
  const [newsanEscalas, setNewsanEscalas] = useState<any[]>([]);
  const [jansportEscalas, setJansportEscalas] = useState<any[]>([]);

  // 1. Cargar datos de Supabase
  useEffect(() => {
    async function fetchData() {
      setLoading(true);

      // Fetch all liquidaciones con paginación completa (evita corte de 1000 filas de PostgREST)
      const fetchAllLiquidaciones = async () => {
        let allLiqs: any[] = [];
        let liqPage = 0;
        let liqHasMore = true;
        let liqError = null;
        while (liqHasMore) {
          const { data: pageData, error } = await supabase
            .from('liquidaciones')
            .select('*')
            .order('periodo', { ascending: true })
            .order('nombre_seller', { ascending: true })
            .range(liqPage * 1000, (liqPage + 1) * 1000 - 1);

          if (error) {
            console.error("Error fetching liquidaciones:", error);
            liqError = error;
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
        return { data: allLiqs, error: liqError };
      };

      const [liqsRes, sellersRes, metricasRes, facturacionSubRes, escalasNewsanRes, escalasJansportRes, metricasAxoRes, sodaMetricasRes, sodaEscalasRes] = await Promise.all([
        fetchAllLiquidaciones(),
        supabase
          .from('dim_sellers')
          .select('id_seller, nombre_seller, pais, moneda, estado')
          .limit(1000),
        supabase
          .from('fact_metricas_operativas')
          .select('*')
          .eq('seller_id', 989595440)
          .limit(1000),
        supabase
          .from('facturacion')
          .select('*')
          .in('seller_id', [256189964, 308973138, 256324891, 942368053, 977559914, 962651791, 919428720, 978106559, 936492429, 765606810, 938333830, 550082876, 998163061, 2539005925, 2539005926, 514936764, 995468506])
          .limit(5000),
        supabase
          .from('dim_escalas')
          .select('*')
          .eq('seller_id', 256189964)
          .order('monto_objetivo', { ascending: false }),
        supabase
          .from('dim_escalas')
          .select('*')
          .eq('seller_id', 514936764)
          .order('monto_objetivo', { ascending: false }),
        supabase
          .from('fact_metricas_operativas')
          .select('*')
          .eq('id_cliente', 18)
          .eq('tipo_metrica', 'CREDITOS'),
        supabase
          .from('fact_metricas_operativas')
          .select('*')
          .eq('seller_id', 978681369)
          .eq('tipo_metrica', 'SESIONES'),
        supabase
          .from('dim_escalas')
          .select('*')
          .eq('seller_id', 978681369)
          .order('alicuota', { ascending: false })
      ]);

      if (escalasNewsanRes?.data) {
        setNewsanEscalas(escalasNewsanRes.data);
      }
      if (escalasJansportRes?.data) {
        setJansportEscalas(escalasJansportRes.data);
      }

      if (liqsRes.error) {
        console.error('Error fetching liquidaciones:', liqsRes.error);
        setLoadError(true);
        setLoading(false);
        return;
      }

      // Parsear métricas de Tienda Web (Sesiones y Horas Extras)
      const metMap: Record<string, { sesiones: number; horas: number }> = {};
      if (metricasRes.data) {
        metricasRes.data.forEach((m: any) => {
          const d = new Date(m.periodo + 'T12:00:00');
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const key = `${yyyy}-${mm}`;
          if (!metMap[key]) metMap[key] = { sesiones: 0, horas: 0 };
          if (m.tipo_metrica === 'SESIONES') metMap[key].sesiones = Number(m.cantidad) || 0;
          if (m.tipo_metrica === 'HORAS_EXTRAS') metMap[key].horas = Number(m.cantidad) || 0;
        });
      }
      setNewsanMetricas(metMap);

      // Parsear métricas de Grupo Axo (Créditos mensuales)
      const axoCredMap: Record<string, number> = {};
      if (metricasAxoRes.data) {
        metricasAxoRes.data.forEach((m: any) => {
          const d = new Date(m.periodo + 'T12:00:00');
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          axoCredMap[`${yyyy}-${mm}`] = Number(m.cantidad) || 0;
        });
      }
      setAxoCredits(axoCredMap);

      // Parsear métricas de Soda Stream Web (Sesiones) y Escalas
      const sodaMetMap: Record<string, number> = {};
      if (sodaMetricasRes?.data) {
        sodaMetricasRes.data.forEach((m: any) => {
          const d = new Date(m.periodo + 'T12:00:00');
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const key = `${yyyy}-${mm}`;
          sodaMetMap[key] = Number(m.cantidad) || 0;
          sodaMetMap[m.periodo] = Number(m.cantidad) || 0;
        });
      }
      setSodaMetricas(sodaMetMap);

      if (sodaEscalasRes?.data) {
        setSodaEscalas(sodaEscalasRes.data);
      }

      // Parsear facturación individual de subcuentas ML y México Axo
      const subMap: Record<string, Record<string, number>> = {};
      if (facturacionSubRes.data) {
        facturacionSubRes.data.forEach((f: any) => {
          const sid = String(f.seller_id);
          const d = new Date(f.periodo + 'T12:00:00');
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const key = `${yyyy}-${mm}`;
          if (!subMap[sid]) subMap[sid] = {};
          subMap[sid][key] = Number(f.valor_facturado) || 0;
        });
      }
      setNewsanSubAccounts(subMap);

      const sellersMeta: Record<string, CountryMeta> = {};
      if (sellersRes.data) {
        sellersRes.data.forEach((s: any) => {
          const p = (s.pais || '').toUpperCase();
          const m = (s.moneda || '').toUpperCase();
          
          let countryCode = 'AR';
          let countryName = 'Argentina';
          let flag = '🇦🇷';
          let currency = 'ARS';
          let symbol = '$';

          if (p === 'MEX' || p === 'MX' || m === 'MXN') {
            countryCode = 'MX';
            countryName = 'México';
            flag = '🇲🇽';
            currency = 'USD';
            symbol = 'US$';
          } else if (p === 'CL' || m === 'CLP') {
            countryCode = 'CL';
            countryName = 'Chile';
            flag = '🇨🇱';
            currency = 'USD';
            symbol = 'US$';
          } else if (p === 'CO' || m === 'COP') {
            countryCode = 'CO';
            countryName = 'Colombia';
            flag = '🇨🇴';
            currency = 'COP';
            symbol = '$';
          } else if (p === 'US' || m === 'USD') {
            countryCode = 'US';
            countryName = 'Estados Unidos';
            flag = '🇺🇸';
            currency = 'USD';
            symbol = 'US$';
          }

          const isTrademedical = String(s.id_seller) === '983474076' || s.nombre_seller?.toLowerCase().includes('trademedical');
          const isAbarka = String(s.id_seller) === '173637868' || s.nombre_seller?.toLowerCase().includes('abarka');
          const isGeat = String(s.id_seller) === '26458937' || s.nombre_seller?.toLowerCase() === 'geat';
          const isBaja = s.estado === false || isTrademedical || isAbarka || isGeat;

          sellersMeta[s.id_seller] = {
            code: countryCode,
            name: countryName,
            flag,
            currency,
            gmvCurrency: m || undefined,
            symbol,
            isBaja
          };
        });
      }
      setSellersMap(sellersMeta);

      const liqsData = liqsRes.data || [];
      setRawLiquidaciones(liqsData);

      // Extraer y ordenar meses cronológicamente
      const monthMap = new Map<string, MonthMeta>();
      liqsData.forEach((row: any) => {
        if (!row.periodo) return;
        const d = new Date(row.periodo + 'T12:00:00');
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const key = `${yyyy}-${mm}`;

        if (!monthMap.has(key)) {
          let label = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
          label = label.charAt(0).toUpperCase() + label.slice(1);
          
          let shortLabel = d.toLocaleDateString('es-AR', { month: 'short', year: '2-digit' });
          shortLabel = shortLabel.charAt(0).toUpperCase() + shortLabel.slice(1).replace('.', '');

          monthMap.set(key, {
            key,
            periodoDate: row.periodo,
            label,
            shortLabel,
            isProjected: row.estado === 'PROYECTADO'
          });
        } else {
          // Si encontramos al menos una fila REAL, podemos verificar
          const current = monthMap.get(key)!;
          if (row.estado === 'REAL') {
            current.isProjected = false;
          }
        }
      });

      const sortedMonths = Array.from(monthMap.values()).sort((a, b) => 
        a.key.localeCompare(b.key)
      );

      setMonthsList(sortedMonths);
      setLoading(false);
    }

    fetchData();
  }, []);

  // Función para obtener tarifas históricas de Tienda Newsan Web
  const getNewsanWebTarifas = (monthKey: string) => {
    // Proyecciones 2027 con ajuste trimestral por inflación oficial (REM)
    if (monthKey >= '2027-07') {
      return { valorSesion: 1031.56, minGarantizado: 7491390.14, valorHora: 17384.23 };
    }
    if (monthKey >= '2027-04') {
      return { valorSesion: 989.42, minGarantizado: 7185360.30, valorHora: 16674.07 };
    }
    if (monthKey >= '2027-01') {
      return { valorSesion: 942.48, minGarantizado: 6844475.63, valorHora: 15883.03 };
    }
    // Q4 2026 (Octubre, Noviembre, Diciembre)
    if (monthKey >= '2026-10') {
      return { valorSesion: 896.00, minGarantizado: 6506954.09, valorHora: 15099.79 };
    }
    if (monthKey >= '2026-09') {
      return { valorSesion: 846.49, minGarantizado: 6506954.09, valorHora: 14270.86 };
    }
    if (monthKey >= '2026-07') {
      return { valorSesion: 846.49, minGarantizado: 5567742.83, valorHora: 14270.86 };
    }
    if (monthKey >= '2026-04') {
      return { valorSesion: 793.00, minGarantizado: 5567742.83, valorHora: 13369.12 };
    }
    if (monthKey >= '2026-01') {
      return { valorSesion: 0, minGarantizado: 5165193.00, valorHora: 12211.01 };
    }
    if (monthKey >= '2025-10') {
      return { valorSesion: 0, minGarantizado: 4872057.93, valorHora: 11328.15 };
    }
    if (monthKey >= '2025-07') {
      return { valorSesion: 0, minGarantizado: 4595783.68, valorHora: 10685.25 };
    }
    if (monthKey >= '2025-04') {
      return { valorSesion: 0, minGarantizado: 4234771.39, valorHora: 10079.33 };
    }
    if (monthKey >= '2025-01') {
      return { valorSesion: 0, minGarantizado: 3920930.34, valorHora: 9287.57 };
    }
    if (monthKey >= '2024-10') {
      return { valorSesion: 0, minGarantizado: 3495809.18, valorHora: 8599.27 };
    }
    if (monthKey >= '2024-07') {
      return { valorSesion: 0, minGarantizado: 3495809.18, valorHora: 7666.90 };
    }
    if (monthKey >= '2024-04') {
      return { valorSesion: 0, minGarantizado: 2947945.29, valorHora: 6465.34 };
    }
    return { valorSesion: 0, minGarantizado: 1945372.20, valorHora: 4266.53 };
  };

  // Función para obtener tarifa por volumen de sesiones de Soda Stream Web
  const getSodaWebFee = (monthKey: string, sesiones: number) => {
    const periodStr = `${monthKey}-01`;
    const periodEscalas = sodaEscalas
      .filter((e: any) => e.periodo === periodStr)
      .sort((a: any, b: any) => Number(b.alicuota) - Number(a.alicuota));

    let fee = 0;
    let appliedCargo = 'MINIMO';
    let appliedAlic: number = 0;

    for (const t of periodEscalas) {
      if (t.tipo_cargo === 'SESIONES' && sesiones >= Number(t.alicuota)) {
        fee = Number(t.monto_objetivo);
        appliedCargo = 'SESIONES';
        appliedAlic = Number(t.alicuota);
        break;
      }
    }

    if (!fee) {
      const minTier = periodEscalas.find((t: any) => t.tipo_cargo === 'MINIMO');
      fee = Number(minTier?.monto_objetivo) || 0;
      appliedCargo = 'MINIMO';
      appliedAlic = 0;
    }

    return { fee, appliedCargo, appliedAlic };
  };

  // Formateadores de moneda
  const formatCurrency = (val: number, currency = 'ARS') => {
    if (val === 0 || !val) return '$ 0';
    try {
      const hasDecimals = val % 1 !== 0;
      if (currency === 'MXN') {
        return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(val);
      }
      if (currency === 'USD') {
        return `US$ ${val.toLocaleString('en-US', { minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 })}`;
      }
      if (currency === 'COP') {
        return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(val);
      }
      return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 }).format(val);
    } catch {
      return `$ ${Math.round(val).toLocaleString()}`;
    }
  };

  const formatShortCurrency = (val: number, currency = 'ARS') => {
    if (!val || val === 0) return '0';
    const prefix = currency === 'USD' ? 'US$' : '$';
    if (Math.abs(val) >= 1_000_000) {
      return `${prefix}${(val / 1_000_000).toFixed(1)}M`;
    }
    if (Math.abs(val) >= 1_000) {
      return `${prefix}${(val / 1_000).toFixed(0)}K`;
    }
    return `${prefix}${Math.round(val)}`;
  };

  const formatPercent = (val: number | string | null) => {
    if (val === 'MÍNIMO') return 'MÍNIMO';
    return val !== null && typeof val === 'number' 
      ? new Intl.NumberFormat('es-AR', { style: 'percent', minimumFractionDigits: 2 }).format(val) 
      : '-';
  };

  // Filtrado de meses según selector de temporalidad
  const filteredMonths = useMemo(() => {
    const periodosKeys = monthsList.map(m => m.periodoDate || (m.key.length === 7 ? `${m.key}-01` : m.key));
    const filteredSet = new Set(filterPeriodosList(periodosKeys, timelineFilter, range24M));
    return monthsList.filter(m => {
      const pDate = m.periodoDate || (m.key.length === 7 ? `${m.key}-01` : m.key);
      return filteredSet.has(pDate);
    });
  }, [monthsList, timelineFilter, range24M]);

  // Último mes con valores reales (no proyectados) por defecto para la vista en Cards
  const lastRealMonthKey = useMemo(() => {
    const real = monthsList.filter(m => !m.isProjected);
    return real.length > 0 ? real[real.length - 1].key : (monthsList[monthsList.length - 1]?.key || '2026-10');
  }, [monthsList]);

  // Mes activo para la vista en Cards
  const activeCardMonthKey = selectedCardMonth || lastRealMonthKey;

  // Mes de comparación para la vista en Cards (mes anterior real más próximo)
  const prevRealMonthKey = useMemo(() => {
    const curIdx = monthsList.findIndex(m => m.key === activeCardMonthKey);
    if (curIdx <= 0) return null;
    for (let i = curIdx - 1; i >= 0; i--) {
      if (!monthsList[i].isProjected) return monthsList[i].key;
    }
    return monthsList[curIdx - 1]?.key || null;
  }, [monthsList, activeCardMonthKey]);

  // Lista de países únicos detectados (con opción consolidada 'ALL')
  const availableCountries = useMemo(() => {
    const set = new Set<string>();
    rawLiquidaciones.forEach(row => {
      const meta = sellersMap[row.seller_id];
      const code = meta?.code || 'AR';
      set.add(code);
    });
    const countryLabels: Record<string, { label: string; flag: string; currency: string }> = {
      'AR': { label: 'Argentina (ARS)', flag: '🇦🇷', currency: 'ARS' },
      'MX': { label: 'México (USD)', flag: '🇲🇽', currency: 'USD' },
      'CL': { label: 'Chile (USD)', flag: '🇨🇱', currency: 'USD' },
      'CO': { label: 'Colombia (USD)', flag: '🇨🇴', currency: 'USD' },
      'US': { label: 'USA (USD)', flag: '🇺🇸', currency: 'USD' }
    };
    const preferredOrder = ['AR', 'CL', 'CO', 'MX', 'US'];
    const list = preferredOrder
      .filter(code => set.has(code))
      .map(c => ({
        code: c,
        label: countryLabels[c]?.label || c,
        flag: countryLabels[c]?.flag || '🌐',
        currency: countryLabels[c]?.currency || 'ARS'
      }));

    return [
      { code: 'ALL', label: 'Todos (Consolidado)', flag: '🌐', currency: 'USD' },
      ...list
    ];
  }, [rawLiquidaciones, sellersMap]);

  useEffect(() => {
    if (directorySellerId) return;
    let active = true;
    async function loadScales() {
      const rows = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from('dim_escalas')
          .select('seller_id, moneda, tipo_cargo, monto_objetivo, alicuota')
          .eq('periodo', currentPeriod).order('seller_id').order('monto_objetivo')
          .range(offset, offset + 999);
        if (error) {
          console.error('Error al cargar las escalas del mes:', error);
          return;
        }
        rows.push(...data);
        if (data.length < 1000) break;
      }
      if (active) setCurrentScales(rows);
    }
    setCurrentScales([]);
    void loadScales();
    return () => { active = false; };
  }, [currentPeriod, directorySellerId]);

  const newsanSubAccounts = useMemo(() => {
    const values = { ...storedSubAccounts };
    for (const [id, daily] of Object.entries(dailyGmv)) {
      if (values[id] && daily.proyeccion_fin_mes != null) {
        values[id] = { ...values[id], [currentPeriod.slice(0, 7)]: Math.round(daily.proyeccion_fin_mes) };
      }
    }
    return values;
  }, [storedSubAccounts, currentPeriod, dailyGmv]);

  // Agrupamiento estructurado por País -> Clientes -> Meses (Subtotales)
  const groupedData = useMemo(() => {
    const countriesMap: Record<string, {
      country: CountryMeta;
      sellersMap: Record<string, {
        id: string;
        name: string;
        isBaja?: boolean;
        months: Record<string, {
          subtotal: number;
          originalSubtotal?: number;
          isProjected: boolean;
          estado: string;
          moneda?: string;
          originalMoneda?: string;
          gmvCurrency?: string;
          facturacion: number;
          originalFacturacion?: number;
          fee: any;
          botmaker: number;
          originalBotmaker?: number;
          descuento?: number;
          originalDescuento?: number;
          montoServicio: number;
          originalMontoServicio?: number;
          iva: number;
          originalIva?: number;
          total: number;
          originalTotal?: number;
          tc?: number;
          factUsd?: number;
          feeUsd?: number;
          sodaDetails?: any;
        }>;
        totalRow: number;
      }>;
      monthlyTotals: Record<string, number>;
      grandTotal: number;
    }> = {};

    const scalesBySeller = new Map<string, any[]>();
    for (const tier of currentScales) {
      const id = String(tier.seller_id);
      if (!scalesBySeller.has(id)) scalesBySeller.set(id, []);
      scalesBySeller.get(id)?.push(tier);
    }
    const effectiveGmv = (row: any) => {
      const daily = dailyGmv[String(row.seller_id)];
      return row.periodo === currentPeriod && row.estado === 'PROYECTADO' && daily?.proyeccion_fin_mes != null
        ? Math.round(daily.proyeccion_fin_mes)
        : Number(row.valor_facturado) || 0;
    };

    // Precomputar GMV consolidado en COP de Evacol Colombia por mes
    const evacolTotalGmvCopByMonth: Record<string, number> = {};
    rawLiquidaciones.forEach((row: any) => {
      const sId = String(row.seller_id);
      const sName = row.nombre_seller || '';
      const meta = sellersMap[sId] || { code: 'AR', currency: 'ARS' };
      const isEvacolCO = ['2219963574', '928666257', '928424062', '928424063'].includes(sId) || (sName.toLowerCase().includes('evacol') && (meta.code === 'CO'));
      if (isEvacolCO && row.periodo) {
        const d = new Date(row.periodo + 'T12:00:00');
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const mKey = `${yyyy}-${mm}`;
        evacolTotalGmvCopByMonth[mKey] = (evacolTotalGmvCopByMonth[mKey] || 0) + effectiveGmv(row);
      }
    });

    // 1. Precomputar Botmaker calculado para Octubre 2026 (última facturación real)
    // para repetirlo idéntico en todos los períodos proyectados (>= 2026-11)
    const sellerOctBotmaker: Record<string, number> = {};
    rawLiquidaciones.forEach((row: any) => {
      const d = new Date(row.periodo + 'T12:00:00');
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const mKey = `${yyyy}-${mm}`;
      if (mKey !== '2026-10') return;

      const sId = String(row.seller_id);
      const sName = row.nombre_seller || '';
      const meta = sellersMap[sId] || { code: 'AR', currency: 'ARS' };
      const cCode = meta.code;
      const rowCurrency = row.moneda || meta.currency;
      const isExterior = cCode !== 'AR' || rowCurrency === 'USD';

      const isCafeMartinez = sId === '1088146491' || sName.toLowerCase().includes('cafe martinez');
      const isPinturasOnline = sId === '484050606' || sName.toLowerCase().includes('pinturas online');
      const isAlmaNativa = sId === '414078026' || sName.toLowerCase().includes('alma nativa');
      const isForbasse = sId === '3693335392' || sName.toLowerCase().includes('forbasse');
      const isNaturaML = sId === '2539005925' || (sName.toLowerCase().includes('natura') && cCode === 'MX' && !sName.toLowerCase().includes('amazon'));
      const isNaturaAmazon = sId === '2539005926' || (sName.toLowerCase().includes('natura') && cCode === 'MX' && sName.toLowerCase().includes('amazon'));
      const isAvon = sId === '901000001' || sName.toLowerCase().includes('avon');

      let bm = Number(row.botmaker) || 0;

      if (isCafeMartinez || isPinturasOnline || isAlmaNativa || row.cobrar_botmaker === false) {
        bm = 0;
      } else if (isForbasse) {
        bm = 206750.0;
      } else if (isNaturaML || isAvon) {
        bm = 200.0;
      } else if (isNaturaAmazon) {
        bm = 0.0;
      } else if (isExterior) {
        if (bm > 0) {
          const tcArs = getRateToUSD('ARS', '2026-10') || 1550.0;
          const origBm = Number(row.botmaker_original) || 0;
          let bmArs = bm;
          if (origBm > 0) {
            bmArs = origBm * 1.25;
          } else if (bm > 0) {
            bmArs = (bm / 1.20) * 1.25;
          }
          const botmakerUSD = tcArs > 0 ? (bmArs / tcArs) : 0;
          bm = Math.round(Math.max(190.0, botmakerUSD) * 100) / 100;
        } else {
          bm = 0;
        }
      } else {
        // Cuentas locales de Argentina (ARS)
        const origBm = Number(row.botmaker_original) || 0;
        if (origBm > 0) {
          bm = Math.round(origBm * 1.25 * 100) / 100;
        } else if (bm > 0) {
          bm = Math.round((bm / 1.20) * 1.25 * 100) / 100;
        }
      }

      sellerOctBotmaker[sId] = bm;
    });

    rawLiquidaciones.forEach((row: any) => {
      const sId = String(row.seller_id);
      // Soda Stream Web (978681369) se consolida dentro de Soda Stream (430009374)
      if (sId === '978681369') return;
      let sName = row.nombre_seller;
      if (sId === '430009374') {
        sName = 'Soda Stream';
      } else if (sId === '514936764') {
        sName = 'Jansport & Herschel';
      }
      const meta = sellersMap[sId] || {
        code: 'AR',
        name: 'Argentina',
        flag: '🇦🇷',
        currency: 'ARS',
        symbol: '$'
      };

      const cCode = meta.code;
      if (!countriesMap[cCode]) {
        let countryCur = meta.currency;
        let countrySym = meta.symbol;
        if (cCode === 'MX') { countryCur = 'USD'; countrySym = 'US$'; }
        else if (cCode === 'CO') { countryCur = 'USD'; countrySym = 'US$'; }
        else if (cCode === 'US') { countryCur = 'USD'; countrySym = 'US$'; }
        else if (cCode === 'CL') { countryCur = 'USD'; countrySym = 'US$'; }
        else if (cCode === 'AR') { countryCur = 'ARS'; countrySym = '$'; }

        countriesMap[cCode] = {
          country: {
            ...meta,
            currency: countryCur,
            symbol: countrySym
          },
          sellersMap: {},
          monthlyTotals: {},
          grandTotal: 0
        };
      }

      if (!countriesMap[cCode].sellersMap[sId]) {
        countriesMap[cCode].sellersMap[sId] = {
          id: sId,
          name: sName,
          isBaja: meta.isBaja || false,
          months: {},
          totalRow: 0
        };
      }

      const d = new Date(row.periodo + 'T12:00:00');
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const mKey = `${yyyy}-${mm}`;

      let subtotalVal = Number(row.subtotal) || 0;
      let montoServicio = Number(row.subtotal_mercado_libre) || 0;
      let ivaVal = Number(row.iva) || 0;
      let totalVal = Number(row.total_factura) || 0;
      let feeVal = row.tipo_cargo_aplicado === 'MINIMO' ? 'MÍNIMO' : row.alicuota_aplicada;
      let factVal = effectiveGmv(row);
      let rowCurrency = row.moneda || meta.currency;
      let extraTc: number | undefined = undefined;
      let extraFactUsd: number | undefined = undefined;
      let extraFeeUsd: number | undefined = undefined;

      // Soporte para cuentas de Chile (Newsan Chile) - Cobro en USD sin IVA (normalizar moneda antes de calcular liveService)
      if (meta.code === 'CL' || cCode === 'CL') {
        rowCurrency = 'USD';
        ivaVal = 0;
      }

      // Soporte para cuentas de México (Evacol México / Natura México) - Cobro en USD/MXN sin IVA
      if (meta.code === 'MX' || cCode === 'MX') {
        rowCurrency = row.moneda || 'USD';
        ivaVal = 0;
        totalVal = subtotalVal;
      }

      const live = row.periodo === currentPeriod && row.estado === 'PROYECTADO' ? dailyGmv[sId] : undefined;
      let liveService: number | undefined;
      if (live?.proyeccion_fin_mes != null) {
        const tiers = scalesBySeller.get(sId) || [];
        const scaleCurrency = tiers[0]?.moneda || live.currency_id;
        const baseGmv = convertCurrency(factVal, live.currency_id, scaleCurrency, mKey);
        const percentage = tiers.filter(t => t.tipo_cargo === 'PORCENTUAL' && t.moneda === tiers[0]?.moneda)
          .sort((a, b) => Number(b.monto_objetivo) - Number(a.monto_objetivo))
          .find(t => baseGmv >= Number(t.monto_objetivo));
        const minimum = tiers.find(t => t.tipo_cargo === 'MINIMO' && t.moneda === tiers[0]?.moneda);
        if (percentage || minimum) {
          const fee = percentage ? baseGmv * Number(percentage.alicuota) : Number(minimum.monto_objetivo);
          liveService = Math.round(convertCurrency(fee, scaleCurrency, rowCurrency, mKey) * 100) / 100;
          montoServicio = liveService;
          feeVal = percentage ? Number(percentage.alicuota) : 'MÍNIMO';
        }
      }

      // Soporte para cuentas con escala en USD (Natura Colombia - seller_id 941943480 / 2451996780)
      if (sId === '941943480' || sId === '2451996780') {
        rowCurrency = 'USD';
        ivaVal = 0;
        // Cruce exacto: Facturación COP / TC oficial COP -> Facturación USD -> Escala USD
        const naturaFeeMap: Record<string, { fee: number; alicuota: any }> = {
          '2026-02': { fee: 1200.00, alicuota: 'MÍNIMO' },
          '2026-03': { fee: 1217.47, alicuota: 0.0293 },
          '2026-04': { fee: 1200.00, alicuota: 'MÍNIMO' },
          '2026-05': { fee: 1365.38, alicuota: 0.0276 },
          '2026-06': { fee: 1374.38, alicuota: 0.0276 },
          '2026-07': { fee: 1868.56, alicuota: 0.0276 },
          '2026-08': { fee: 1716.24, alicuota: 0.0244 },
          '2026-09': { fee: 2108.48, alicuota: 0.0228 },
          // 12 Meses Proyectados (cruce Facturación COP proyectada / TC proyectado -> Escala USD)
          '2026-10': { fee: 2406.82, alicuota: 0.0228 },
          '2026-11': { fee: 2760.93, alicuota: 0.0195 }, // Real Nov 26: COP 472.897.402 / 3.340 = USD 141.586,05 * 1,95%
          '2026-12': { fee: 2588.12, alicuota: 0.0228 },
          '2027-01': { fee: 1617.70, alicuota: 0.0276 },
          '2027-02': { fee: 1749.13, alicuota: 0.0276 },
          '2027-03': { fee: 1856.25, alicuota: 0.0244 },
          '2027-04': { fee: 1923.73, alicuota: 0.0244 },
          '2027-05': { fee: 2314.34, alicuota: 0.0228 },
          '2027-06': { fee: 2025.41, alicuota: 0.0244 },
          '2027-07': { fee: 2095.52, alicuota: 0.0244 },
          '2027-08': { fee: 2166.62, alicuota: 0.0244 },
          '2027-09': { fee: 2282.10, alicuota: 0.0228 },
          '2027-10': { fee: 2266.66, alicuota: 0.0228 },
        };
        if (naturaFeeMap[mKey] && liveService === undefined) {
          montoServicio = naturaFeeMap[mKey].fee;
          subtotalVal = naturaFeeMap[mKey].fee;
          totalVal = naturaFeeMap[mKey].fee;
          feeVal = naturaFeeMap[mKey].alicuota;
        }
      }

      // Soporte para cuentas con escala en USD (Disuiza Colombia - seller_id 964690754)
      if (sId === '964690754') {
        rowCurrency = 'USD';
        ivaVal = 0;
        // Facturación en COP / TC COP -> Facturación USD -> Comisión = USD * 0.02 -> Fee = MAX(1500, Comisión)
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
        const currentTc = tcCopMap[mKey] || 3350.0;
        const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
        const comision2pct = factUsd * 0.02;
        const feeFinal = Math.max(1500.0, comision2pct);
        
        montoServicio = Math.round(feeFinal * 100) / 100;
        subtotalVal = montoServicio;
        totalVal = montoServicio;
        feeVal = feeFinal === 1500.0 ? 'MÍNIMO' : 0.02;
      }


      // Soporte para Newsan Mercado Libre Consolidado (seller_id 256189964)
      // Facturación Consolidada ML = Newsan Propio + Newsan Motorola + Pilisar
      // La escala comercial y alícuota se evalúan sobre la suma consolidada de las 3 cuentas
      if (sId === '256189964') {
        const propio = newsanSubAccounts['256189964']?.[mKey] ?? factVal;
        const moto = newsanSubAccounts['308973138']?.[mKey] || 0;
        const pili = newsanSubAccounts['256324891']?.[mKey] || 0;
        const totML = propio + moto + pili;
        factVal = totML;

        // Evaluar en escalas de Newsan ML
        const periodStr = `${mKey}-01`;
        const tramos = newsanEscalas.filter((e: any) => e.periodo === periodStr);
        let bestAlic = 0.0031;

        for (const t of tramos) {
          if (t.tipo_cargo === 'PORCENTUAL' && totML >= Number(t.monto_objetivo)) {
            bestAlic = Number(t.alicuota);
            break;
          }
        }

        montoServicio = Math.round(totML * bestAlic);
        subtotalVal = montoServicio + (Number(row.botmaker) || 0);
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = subtotalVal + ivaVal;
        feeVal = bestAlic;
      }

      // Soporte para Jansport & Herschel Consolidado (seller_id 514936764 + 995468506)
      // Facturación Consolidada ML = Jansport Argentina + Herschel Argentina
      // Escala comercial trimestral (Abr/Jul/Oct/Ene) iniciada en Feb 2026. Sin cobro de Botmaker.
      if (sId === '514936764') {
        const jansportVal = newsanSubAccounts['514936764']?.[mKey] ?? factVal;
        const herschelVal = newsanSubAccounts['995468506']?.[mKey] || 0;
        const totJH = jansportVal + herschelVal;
        factVal = totJH;

        const periodStr = `${mKey}-01`;
        const tramos = jansportEscalas.filter((e: any) => e.periodo === periodStr);
        const minEsc = tramos.find((e: any) => e.tipo_cargo === 'MINIMO');
        const minVal = Number(minEsc?.monto_objetivo) || montoServicio;

        let appliedFee: any = 'MÍNIMO';
        let calcSrv = minVal;

        for (const t of tramos) {
          if (t.tipo_cargo === 'PORCENTUAL' && totJH >= Number(t.monto_objetivo)) {
            const pctFee = Math.round(totJH * Number(t.alicuota) * 100) / 100;
            if (pctFee >= minVal) {
              appliedFee = Number(t.alicuota);
              calcSrv = pctFee;
            }
            break;
          }
        }

        montoServicio = calcSrv;
        subtotalVal = montoServicio;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;
        feeVal = appliedFee;
      }


      // Soporte para Formex Colombia (seller_id 127711636)
      // Facturación bruta en COP -> Convertir a USD -> Cruce con Escala USD (Mínimo $1.000 USD o 2,93% a 1,30%) -> Cobro en USD
      if (sId === '127711636') {
        rowCurrency = 'USD';
        ivaVal = 0;
        const tcCopMap: Record<string, number> = {
          '2026-05': 3562.00, '2026-06': 3440.83, '2026-07': 3205.80,
          '2026-08': 3213.97, '2026-09': 3312.84, '2026-10': 3182.99,
          '2026-11': 3340.00, '2026-12': 3360.00, '2027-01': 3375.00,
          '2027-02': 3390.00, '2027-03': 3410.00, '2027-04': 3425.00,
          '2027-05': 3440.00, '2027-06': 3455.00, '2027-07': 3470.00,
          '2027-08': 3485.00, '2027-09': 3500.00, '2027-10': 3515.00
        };
        const currentTc = tcCopMap[mKey] || 3350.0;
        const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
        
        let feeUsd = 1000.0;
        let alicuotaVal: any = 'MÍNIMO';
        if (factUsd >= 230000) {
          feeUsd = factUsd * 0.0130;
          alicuotaVal = 0.0130;
        } else if (factUsd >= 170000) {
          feeUsd = factUsd * 0.0163;
          alicuotaVal = 0.0163;
        } else if (factUsd >= 125000) {
          feeUsd = factUsd * 0.0195;
          alicuotaVal = 0.0195;
        } else if (factUsd >= 90000) {
          feeUsd = factUsd * 0.0228;
          alicuotaVal = 0.0228;
        } else if (factUsd >= 70000) {
          feeUsd = factUsd * 0.0244;
          alicuotaVal = 0.0244;
        } else if (factUsd >= 45000) {
          feeUsd = factUsd * 0.0276;
          alicuotaVal = 0.0276;
        } else if (factUsd >= 35000) {
          feeUsd = factUsd * 0.0293;
          alicuotaVal = 0.0293;
        } else {
          feeUsd = 1000.0;
          alicuotaVal = 'MÍNIMO';
        }

        montoServicio = Math.round(feeUsd * 100) / 100;
        subtotalVal = montoServicio;
        totalVal = montoServicio;
        feeVal = alicuotaVal;
      }

      // Soporte para Evacol Amazon USA (seller_id 918210724)
      // Facturación en USD -> Cruce con Escala USD (Mínimo $1.000 USD o 2,93% a 1,30%) -> Cobro en USD sin IVA
      if (sId === '918210724') {
        rowCurrency = 'USD';
        ivaVal = 0;
        const factUsd = factVal; // Ya está expresado en USD
        
        let feeUsd = 1000.0;
        let alicuotaVal: any = 'MÍNIMO';
        if (factUsd >= 230000) {
          feeUsd = factUsd * 0.0130;
          alicuotaVal = 0.0130;
        } else if (factUsd >= 170000) {
          feeUsd = factUsd * 0.0163;
          alicuotaVal = 0.0163;
        } else if (factUsd >= 125000) {
          feeUsd = factUsd * 0.0195;
          alicuotaVal = 0.0195;
        } else if (factUsd >= 90000) {
          feeUsd = factUsd * 0.0228;
          alicuotaVal = 0.0228;
        } else if (factUsd >= 70000) {
          feeUsd = factUsd * 0.0244;
          alicuotaVal = 0.0244;
        } else if (factUsd >= 45000) {
          feeUsd = factUsd * 0.0276;
          alicuotaVal = 0.0276;
        } else if (factUsd >= 35000) {
          feeUsd = factUsd * 0.0293;
          alicuotaVal = 0.0293;
        } else {
          feeUsd = 1000.0;
          alicuotaVal = 'MÍNIMO';
        }

        montoServicio = Math.round(feeUsd * 100) / 100;
        subtotalVal = montoServicio;
        totalVal = montoServicio;
        feeVal = alicuotaVal;
      }

      // Soporte para Evacol México ML (seller_id 807100133)
      // Facturación registrada en MXN. Se pasa a USD mediante el tipo de cambio del mes.
      // Se cruza el saldo en USD con la escala en USD sin IVA.
      // Si el saldo en USD no llega al mínimo de $35.000 USD, se aplica el fee mínimo de $1.000 USD.
      // Reply factura y cobra siempre en DÓLARES (USD), no se reconvierte a pesos mexicanos.
      // Cuentas de México: sin IVA (IVA = 0).
      if (sId === '807100133') {
        rowCurrency = 'USD';
        const tcMxnMap: Record<string, number> = {
          '2026-05': 16.70, '2026-06': 17.50, '2026-07': 17.80,
          '2026-08': 16.97, '2026-09': 18.07, '2026-10': 18.81,
          '2026-11': 18.18, '2026-12': 18.25, '2027-01': 18.32,
          '2027-02': 18.38, '2027-03': 18.45, '2027-04': 18.52,
          '2027-05': 18.58, '2027-06': 18.65, '2027-07': 18.72,
          '2027-08': 18.80, '2027-09': 18.90, '2027-10': 18.97
        };
        const currentTc = tcMxnMap[mKey] || 18.12;
        // Facturación en MXN convertida a USD
        const gmvUsd = factVal / currentTc;

        let feeUsd = 1000.0;
        let alicuotaVal: any = 'MÍNIMO';
        if (gmvUsd >= 230000) {
          feeUsd = gmvUsd * 0.0130;
          alicuotaVal = 0.0130;
        } else if (gmvUsd >= 170000) {
          feeUsd = gmvUsd * 0.0163;
          alicuotaVal = 0.0163;
        } else if (gmvUsd >= 125000) {
          feeUsd = gmvUsd * 0.0195;
          alicuotaVal = 0.0195;
        } else if (gmvUsd >= 90000) {
          feeUsd = gmvUsd * 0.0228;
          alicuotaVal = 0.0228;
        } else if (gmvUsd >= 70000) {
          feeUsd = gmvUsd * 0.0244;
          alicuotaVal = 0.0244;
        } else if (gmvUsd >= 45000) {
          feeUsd = gmvUsd * 0.0276;
          alicuotaVal = 0.0276;
        } else if (gmvUsd >= 35000) {
          feeUsd = gmvUsd * 0.0293;
          alicuotaVal = 0.0293;
        } else {
          feeUsd = 1000.0;
          alicuotaVal = 'MÍNIMO';
        }

        // Reply factura y cobra en USD directamente
        const feeUsdFinal = Math.round(feeUsd * 100) / 100;
        montoServicio = feeUsdFinal;
        subtotalVal = feeUsdFinal;
        ivaVal = 0; // Cero IVA para cuentas de México
        totalVal = feeUsdFinal;
        feeVal = alicuotaVal;
      }

      // Soporte para Natura Colombia (seller_id 2451996780 / 941943480)
      // Facturación en COP -> Convertida a USD vía TC oficial -> Escala en USD (Mínimo $1.200 USD o 2,93% a 1,30%) -> Cobro en USD sin IVA
      if (sId === '2451996780' || sId === '941943480' || (sName.toLowerCase().includes('natura') && cCode === 'CO')) {
        rowCurrency = 'USD';
        ivaVal = 0;
        const currentTc = getRateToUSD('COP', mKey) || 3182.99;
        const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;

        let feeUsd = 1200.0;
        let alicuotaVal: any = 'MÍNIMO';
        if (factUsd >= 230000) {
          feeUsd = factUsd * 0.0130;
          alicuotaVal = 0.0130;
        } else if (factUsd >= 170000) {
          feeUsd = factUsd * 0.0163;
          alicuotaVal = 0.0163;
        } else if (factUsd >= 125000) {
          feeUsd = factUsd * 0.0195;
          alicuotaVal = 0.0195;
        } else if (factUsd >= 90000) {
          feeUsd = factUsd * 0.0228;
          alicuotaVal = 0.0228;
        } else if (factUsd >= 70000) {
          feeUsd = factUsd * 0.0244;
          alicuotaVal = 0.0244;
        } else if (factUsd >= 45000) {
          feeUsd = factUsd * 0.0276;
          alicuotaVal = 0.0276;
        } else if (factUsd >= 35000) {
          feeUsd = factUsd * 0.0293;
          alicuotaVal = 0.0293;
        } else {
          feeUsd = 1200.0;
          alicuotaVal = 'MÍNIMO';
        }

        montoServicio = Math.round(feeUsd * 100) / 100;
        subtotalVal = montoServicio;
        totalVal = montoServicio;
        feeVal = alicuotaVal;
      }

      // Soporte para Evacol Colombia Multicanal (ML: 2219963574, ADDI: 928424062, DAFITTI: 928424063)
      // Facturación en COP -> Convertida a USD vía TC oficial -> Escala en USD
      // Los 3 canales se agrupan entre sí desde Oct/26 inclusive para determinar el tramo sobre el GMV total en USD.
      // Honorarios se liquidan y cobran en Pesos Colombianos (COP) reconvirtiendo el fee en USD por el TC oficial mensual sin IVA
      if (['2219963574', '928666257', '928424062', '928424063'].includes(sId) || (sName.toLowerCase().includes('evacol') && (cCode === 'CO' || meta.code === 'CO'))) {
        rowCurrency = 'COP';
        ivaVal = 0;
        const currentTc = getRateToUSD('COP', mKey) || 3182.99;
        const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;

        let feeUsd = 1000.0;
        let alicuotaVal: any = 'MÍNIMO';

        if (mKey >= '2026-10') {
          // Nueva escala comercial unificada desde Octubre 2026 inclusive:
          // Las 3 cuentas se agrupan entre sí para determinar el volumen consolidado en USD
          const totGmvCop = evacolTotalGmvCopByMonth[mKey] || factVal;
          const totGmvUsd = currentTc > 0 ? (totGmvCop / currentTc) : factUsd;

          const isML = sId === '2219963574' || sId === '928666257' || sName.toLowerCase().includes('ml') || sName.toLowerCase().includes('mercado libre');

          let rate = 0;
          let tierMinUsd = isML ? 1500.0 : 500.0;

          if (totGmvUsd >= 230000) {
            rate = isML ? 0.0200 : 0.0065;
          } else if (totGmvUsd >= 170000) {
            rate = isML ? 0.0250 : 0.0082;
          } else if (totGmvUsd >= 125000) {
            rate = isML ? 0.0300 : 0.0098;
          } else if (totGmvUsd >= 90000) {
            rate = isML ? 0.0350 : 0.0114;
          } else if (totGmvUsd >= 70000) {
            rate = isML ? 0.0375 : 0.0122;
          } else if (totGmvUsd >= 45000) {
            rate = isML ? 0.0425 : 0.0138;
          } else if (totGmvUsd >= 35000) {
            rate = isML ? 0.0450 : 0.0147;
          } else {
            rate = 0;
          }

          if (rate > 0) {
            const feeCalculado = factUsd * rate;
            feeUsd = Math.max(tierMinUsd, feeCalculado);
            alicuotaVal = feeCalculado >= tierMinUsd ? rate : 'MÍNIMO';
          } else {
            feeUsd = tierMinUsd;
            alicuotaVal = 'MÍNIMO';
          }
        } else {
          // Histórico previo a Octubre 2026 (escala individual con base $1.000 USD)
          if (factUsd >= 150000) {
            feeUsd = factUsd * 0.0200;
            alicuotaVal = 0.0200;
          } else if (factUsd >= 110000) {
            feeUsd = factUsd * 0.0250;
            alicuotaVal = 0.0250;
          } else if (factUsd >= 80000) {
            feeUsd = factUsd * 0.0300;
            alicuotaVal = 0.0300;
          } else if (factUsd >= 60000) {
            feeUsd = factUsd * 0.0350;
            alicuotaVal = 0.0350;
          } else if (factUsd >= 50000) {
            feeUsd = factUsd * 0.0400;
            alicuotaVal = 0.0400;
          } else {
            feeUsd = 1000.0;
            alicuotaVal = 'MÍNIMO';
          }
        }

        const feeCop = Math.round(feeUsd * currentTc);
        montoServicio = feeCop;
        subtotalVal = feeCop;
        totalVal = feeCop;
        feeVal = alicuotaVal;

        extraTc = currentTc;
        extraFactUsd = Math.round(factUsd);
        extraFeeUsd = feeUsd;
      }

      // Soporte para Disuiza Colombia (seller_id 964690754)
      // Cobro en USD sin IVA (Mínimo $1.500 USD o 2% sobre GMV en USD)
      if (sId === '964690754') {
        rowCurrency = 'USD';
        ivaVal = 0;
        const currentTc = getRateToUSD('COP', mKey) || 3182.99;
        const factUsd = currentTc > 0 ? (factVal / currentTc) : 0;
        const feeCalculado = factUsd * 0.0200;
        const feeFinal = Math.max(1500.0, feeCalculado);
        montoServicio = Math.round(feeFinal * 100) / 100;
        subtotalVal = montoServicio;
        totalVal = montoServicio;
        feeVal = feeCalculado >= 1500.0 ? 0.0200 : 'MÍNIMO';
      }

      // Soporte para Natura México (ML: 2539005925, Amazon: 2539005926), Go Avance (seller_id 1181954123) y Avon México (seller_id 901000001)
      // Facturación en MXN cruzada con escala MXN (Mínimo MXN $30.000 para ML / Go Avance / Avon y MXN $24.000 para Amazon, o 4,50% a 2,00%)
      // Para Natura México la escala se evalúa sobre la suma consolidada de todos sus marketplaces (MELI + Amazon)
      const isNaturaML = sId === '2539005925' || (sName.toLowerCase().includes('natura') && cCode === 'MX' && !sName.toLowerCase().includes('amazon'));
      const isNaturaAmazon = sId === '2539005926' || (sName.toLowerCase().includes('natura') && cCode === 'MX' && sName.toLowerCase().includes('amazon'));
      const isGoAvance = sId === '1181954123' || sName.toLowerCase().includes('go advance') || sName.toLowerCase().includes('go avance');
      const isAvon = sId === '901000001' || (sName.toLowerCase().includes('avon') && (cCode === 'MX' || meta.code === 'MX'));

      if (isNaturaML || isNaturaAmazon || isGoAvance || isAvon) {
        rowCurrency = 'USD';
        ivaVal = 0;

        let baseFactParaEscala = factVal;
        if (isNaturaML || isNaturaAmazon) {
          const mlVal = newsanSubAccounts['2539005925']?.[mKey] ?? (isNaturaML ? factVal : 0);
          const amzVal = newsanSubAccounts['2539005926']?.[mKey] ?? (isNaturaAmazon ? factVal : 0);
          baseFactParaEscala = mlVal + amzVal;
        }

        let alicuotaVal: any = 'MÍNIMO';
        let alicNum = 0.0450;
        if (baseFactParaEscala >= 8000000) {
          alicNum = 0.0200;
          alicuotaVal = 0.0200;
        } else if (baseFactParaEscala >= 6000000) {
          alicNum = 0.0250;
          alicuotaVal = 0.0250;
        } else if (baseFactParaEscala >= 4500000) {
          alicNum = 0.0275;
          alicuotaVal = 0.0275;
        } else if (baseFactParaEscala >= 3500000) {
          alicNum = 0.0300;
          alicuotaVal = 0.0300;
        } else if (baseFactParaEscala >= 2500000) {
          alicNum = 0.0325;
          alicuotaVal = 0.0325;
        } else if (baseFactParaEscala >= 1800000) {
          alicNum = 0.0350;
          alicuotaVal = 0.0350;
        } else if (baseFactParaEscala >= 1250000) {
          alicNum = 0.0375;
          alicuotaVal = 0.0375;
        } else if (baseFactParaEscala >= 800000) {
          alicNum = 0.0425;
          alicuotaVal = 0.0425;
        } else if (baseFactParaEscala >= 700000) {
          alicNum = 0.0450;
          alicuotaVal = 0.0450;
        } else {
          alicNum = 0.0450;
          alicuotaVal = 'MÍNIMO';
        }

        // Mínimo de MX$ 30.000 para MELI (Avon / Go Avance / Natura ML) y MX$ 24.000 para Amazon
        const minMxn = isNaturaAmazon ? 24000.0 : 30000.0;
        const feeMxn = Math.max(minMxn, factVal * alicNum);

        const tcMxn = getRateToUSD('MXN', mKey) || 18.0;
        const feeUsd = tcMxn > 0 ? Math.round((feeMxn / tcMxn) * 100) / 100 : 0;
        montoServicio = feeUsd;
        subtotalVal = feeUsd;
        totalVal = feeUsd;
        feeVal = (factVal * alicNum >= minMxn) ? alicNum : 'MÍNIMO';
      }

      // Reglas comerciales Botmaker, Cuentas del Exterior y Café Martínez
      let botmakerVal = Number(row.botmaker) || 0;
      let descuentoVal = 0;
      const isCafeMartinez = sId === '1088146491' || sName.toLowerCase().includes('cafe martinez');
      const isPinturasOnline = sId === '484050606' || sName.toLowerCase().includes('pinturas online');
      const isAlmaNativa = sId === '414078026' || sName.toLowerCase().includes('alma nativa');
      const isForbasse = sId === '3693335392' || sName.toLowerCase().includes('forbasse');
      const isExterior = cCode !== 'AR' || rowCurrency === 'USD';

      // Proyección Botmaker: Para el proyectado (>= 2026-12) repitamos el monto de la última facturación disponible si no hay datos reales en DB
      if (mKey >= '2026-12' && (!row.botmaker && !row.botmaker_original) && sellerOctBotmaker[sId] !== undefined) {
        botmakerVal = sellerOctBotmaker[sId];
      }

      // 1. Cuentas del exterior (CO, MX, CL, US o facturadas en USD):
      if (isExterior) {
        if (isNaturaML || isAvon) {
          // Botmaker costo fijo de USD 200 por marca (se cobra por Marca Avon México / Natura México, no por marketplace)
          botmakerVal = 200.0;
        } else if (isNaturaAmazon) {
          // Cuenta adicional: no duplica el costo de Botmaker de la marca
          botmakerVal = 0.0;
        } else {
          if (botmakerVal > 0) {
            const tcArs = getRateToUSD('ARS', mKey) || 1550.0;
            // Markup del 25% sobre la base de Botmaker a partir de Octubre 2026
            const origBm = Number(row.botmaker_original) || 0;
            let bmArs = botmakerVal;
            if (mKey >= '2026-10') {
              if (origBm > 0) {
                bmArs = origBm * 1.25;
              } else if (botmakerVal > 0) {
                bmArs = (botmakerVal / 1.20) * 1.25;
              }
            }
            const botmakerUSD = tcArs > 0 ? (bmArs / tcArs) : 0;

            // Regla comercial oficial para cuentas del exterior:
            // Hasta Septiembre 2026 (< 2026-10) si la facturación de botmaker convertida a USD es <= USD 170, se cobra USD 170 (piso mínimo).
            // A partir de Octubre 2026 (>= 2026-10) el piso mínimo es USD 190. Si supera el piso, se cobra lo que dio.
            const minExteriorUSD = mKey >= '2026-10' ? 190.0 : 170.0;
            botmakerVal = Math.round(Math.max(minExteriorUSD, botmakerUSD) * 100) / 100;
          } else {
            botmakerVal = 0;
          }
        }

        // Subtotal (Ingreso Reply) = Monto Servicio - Descuento + Botmaker
        subtotalVal = Math.round(((montoServicio - descuentoVal) + botmakerVal) * 100) / 100;
        ivaVal = 0; // Cuentas del exterior no pagan IVA argentino (exportación de servicios)
        totalVal = subtotalVal;
      } else {
        // Cuentas locales de Argentina (ARS):
        if (mKey >= '2026-10') {
          if (isCafeMartinez || isPinturasOnline || isAlmaNativa || sId === '514936764') {
            botmakerVal = 0;
          } else if (isForbasse && mKey === '2026-10') {
            // Forbasse Octubre 2026: Facturar exactamente $206.750
            botmakerVal = 206750.0;
          } else {
            const origBm = Number(row.botmaker_original) || 0;
            if (origBm > 0) {
              botmakerVal = Math.round(origBm * 1.25 * 100) / 100;
            } else if (botmakerVal > 0) {
              botmakerVal = Math.round((botmakerVal / 1.20) * 1.25 * 100) / 100;
            }
          }
        } else if (mKey < '2026-10') {
          if (isCafeMartinez || isPinturasOnline || isAlmaNativa || sId === '514936764') {
            botmakerVal = 0;
          }
        }

        if (isCafeMartinez) {
          botmakerVal = 0;
          descuentoVal = Math.round(montoServicio * 0.20 * 100) / 100;
        }

        // Subtotal (Ingreso Reply) = Monto Servicio - Descuento + Botmaker
        subtotalVal = Math.round(((montoServicio - descuentoVal) + botmakerVal) * 100) / 100;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;
      }

      // 3. Reglas comerciales oficiales para Café Martínez:
      // - "No se le cobra Botmaker" (botmakerVal = 0 bajo toda circunstancia)
      // - "Se le debe realizar un descuento del 20% todos los meses" sobre el subtotal
      if (isCafeMartinez) {
        botmakerVal = 0;
        const subtotalBruto = montoServicio;
        descuentoVal = Math.round(subtotalBruto * 0.20 * 100) / 100;
        subtotalVal = subtotalBruto - descuentoVal;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = subtotalVal + ivaVal;
      }

      // 4. Regla comercial oficial para Pinturas Online (seller_id 484050606):
      // - "A Pinturas Online No se le cobra botmaker"
      if (isPinturasOnline || (row.cobrar_botmaker === false && !isAlmaNativa)) {
        botmakerVal = 0;
        subtotalVal = Math.round((montoServicio - descuentoVal) * 100) / 100;
        if (cCode === 'AR' && rowCurrency === 'ARS') {
          ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
          totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;
        } else {
          ivaVal = 0;
          totalVal = subtotalVal;
        }
      }

      // 5. Regla comercial oficial para Alma Nativa Argentina (seller_id 414078026):
      // - "No se le cobra Botmaker" (botmakerVal = 0 para todo el histórico y proyectado)
      // - "El IVA de este cliente no se factura sobre la base. La base es el monto a facturar, por lo que se calcula el IVA de forma inversa"
      //   Monto Servicio / Total Factura = montoServicio (cerrado con IVA incluido para todo el histórico y proyectado)
      //   Subtotal (Base Imponible Neta Reply) = Math.round((montoServicio / 1.21) * 100) / 100
      //   IVA (21% Débito Fiscal) = Math.round((montoServicio - subtotalVal) * 100) / 100
      //   Total Factura = montoServicio
      if (isAlmaNativa) {
        botmakerVal = 0;
        descuentoVal = 0;
        totalVal = montoServicio;
        subtotalVal = Math.round((montoServicio / 1.21) * 100) / 100;
        ivaVal = Math.round((montoServicio - subtotalVal) * 100) / 100;
      }

      // 6. Descuentos comerciales puntuales por mes ('YYYY-MM' -> porcentaje sobre Monto Servicio):
      // Se definen mes por mes explícitamente para permitir variar % o activar/desactivar por período.
      const MONTHLY_COMMERCIAL_DISCOUNTS: Record<string, Record<string, number>> = {
        // Violetta Cosméticos (seller_id 1397861779)
        '1397861779': {
          '2026-08': 0.50,
          '2026-09': 0.70,
          '2026-10': 0.50,
        },
        // La Espumería (seller_id 425901767): 35% sobre monto del servicio de Nov 2026 a Feb 2027
        '425901767': {
          '2026-11': 0.35,
          '2026-12': 0.35,
          '2027-01': 0.35,
          '2027-02': 0.35,
        },
      };

      const discountSellerKey =
        MONTHLY_COMMERCIAL_DISCOUNTS[sId]
          ? sId
          : sName.toLowerCase().includes('violetta')
          ? '1397861779'
          : (sName.toLowerCase().includes('espumeria') || sName.toLowerCase().includes('espumería'))
          ? '425901767'
          : null;

      const monthlyDiscountRate = discountSellerKey ? (MONTHLY_COMMERCIAL_DISCOUNTS[discountSellerKey]?.[mKey] || 0) : 0;
      if (monthlyDiscountRate > 0) {
        const subtotalBruto = montoServicio;
        descuentoVal = Math.round(subtotalBruto * monthlyDiscountRate * 100) / 100;
        subtotalVal = Math.round(((subtotalBruto - descuentoVal) + botmakerVal) * 100) / 100;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;
      }

      // 6.B Regla comercial oficial para Newsan (Tienda Web - seller_id 989595440):
      // Sesiones (con mínimo garantizado) + Horas Extras
      if (sId === '989595440') {
        const q = newsanMetricas[mKey]?.sesiones || 0;
        const hs = newsanMetricas[mKey]?.horas || 0;
        const tar = getNewsanWebTarifas(mKey);
        const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
        const montoHs = hs * tar.valorHora;
        montoServicio = Math.round((montoSes + montoHs) * 100) / 100;
        botmakerVal = 0;
        descuentoVal = 0;
        subtotalVal = montoServicio;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;
      }

      // 7. Regla comercial oficial para Soda Stream Argentina (seller_id 430009374 - Soda Stream ML + Web + Botmaker):
      // Factura unificada Reply: 50% Fee ML + Fee Atención Web (por sesiones) + Botmaker
      const isSodaStream = sId === '430009374' || sName.toLowerCase().includes('soda stream');
      let sodaDetailsData: any = null;
      if (isSodaStream) {
        const feeML = liveService ?? (Number(row.subtotal_mercado_libre) || 0);
        const montoAtencionML = Math.round((feeML / 2) * 100) / 100;

        const qSes = sodaMetricas[mKey] ?? (sodaMetricas[`${mKey}-01`] || 0);
        const webTar = getSodaWebFee(mKey, qSes);
        const montoWeb = webTar.fee;

        let bm = sellerOctBotmaker[sId] !== undefined ? sellerOctBotmaker[sId] : (Number(row.botmaker) || 0);
        if (mKey >= '2026-10') bm = 410000;

        botmakerVal = bm;
        descuentoVal = 0;
        montoServicio = montoAtencionML + montoWeb;
        subtotalVal = Math.round((montoServicio + botmakerVal) * 100) / 100;
        ivaVal = Math.round(subtotalVal * 0.21 * 100) / 100;
        totalVal = Math.round((subtotalVal + ivaVal) * 100) / 100;

        sodaDetailsData = {
          montoAtencionML,
          feeML,
          sesiones: qSes,
          montoWeb,
          appliedWebCargo: webTar.appliedCargo,
          appliedWebAlic: webTar.appliedAlic,
          botmaker: botmakerVal
        };
      }

      const isProj = row.estado === 'PROYECTADO';

      // Conversión dinámica de visualización según currencyView para TODOS los conceptos
      let displaySubtotal = subtotalVal;
      let displayFacturacion = factVal;
      let displayMontoServicio = montoServicio;
      let displayDescuento = descuentoVal;
      let displayBotmaker = botmakerVal;
      let displayIva = ivaVal;
      let displayTotal = totalVal;
      let displayCurrency = rowCurrency;

      if (currencyView === 'USD') {
        displaySubtotal = convertCurrency(subtotalVal, rowCurrency, 'USD', mKey);
        displayFacturacion = convertCurrency(factVal, rowCurrency, 'USD', mKey);
        displayMontoServicio = convertCurrency(montoServicio, rowCurrency, 'USD', mKey);
        displayDescuento = convertCurrency(descuentoVal, rowCurrency, 'USD', mKey);
        displayBotmaker = convertCurrency(botmakerVal, rowCurrency, 'USD', mKey);
        displayIva = convertCurrency(ivaVal, rowCurrency, 'USD', mKey);
        displayTotal = convertCurrency(totalVal, rowCurrency, 'USD', mKey);
        displayCurrency = 'USD';
      } else if (currencyView === 'ARS') {
        displaySubtotal = convertCurrency(subtotalVal, rowCurrency, 'ARS', mKey);
        displayFacturacion = convertCurrency(factVal, rowCurrency, 'ARS', mKey);
        displayMontoServicio = convertCurrency(montoServicio, rowCurrency, 'ARS', mKey);
        displayDescuento = convertCurrency(descuentoVal, rowCurrency, 'ARS', mKey);
        displayBotmaker = convertCurrency(botmakerVal, rowCurrency, 'ARS', mKey);
        displayIva = convertCurrency(ivaVal, rowCurrency, 'ARS', mKey);
        displayTotal = convertCurrency(totalVal, rowCurrency, 'ARS', mKey);
        displayCurrency = 'ARS';
      }

      countriesMap[cCode].sellersMap[sId].months[mKey] = {
        subtotal: displaySubtotal,
        originalSubtotal: subtotalVal,
        isProjected: isProj,
        estado: row.estado || 'REAL',
        moneda: displayCurrency,
        originalMoneda: rowCurrency,
        gmvCurrency: live?.currency_id || meta.gmvCurrency,
        facturacion: displayFacturacion,
        originalFacturacion: factVal,
        fee: feeVal,
        botmaker: displayBotmaker,
        originalBotmaker: botmakerVal,
        descuento: displayDescuento,
        originalDescuento: descuentoVal,
        montoServicio: displayMontoServicio,
        originalMontoServicio: montoServicio,
        iva: displayIva,
        originalIva: ivaVal,
        total: displayTotal,
        originalTotal: totalVal,
        tc: extraTc,
        factUsd: extraFactUsd,
        feeUsd: extraFeeUsd,
        sodaDetails: sodaDetailsData
      };

      countriesMap[cCode].sellersMap[sId].totalRow += displaySubtotal;
      countriesMap[cCode].monthlyTotals[mKey] = (countriesMap[cCode].monthlyTotals[mKey] || 0) + displaySubtotal;
      countriesMap[cCode].grandTotal += displaySubtotal;
    });

    // Inyección de Grupo Axo Consolidado México (Calvin Klein & Tommy Hilfiger)
    if (!countriesMap['MX']) {
      countriesMap['MX'] = {
        country: { code: 'MX', name: 'México', flag: '🇲🇽', currency: 'USD', symbol: 'US$' },
        sellersMap: {},
        monthlyTotals: {},
        grandTotal: 0
      };
    }

    // Remover vendedores individuales de Axo si existen en sellersMap para evitar duplicados
    ['765606810', '938333830', '550082876', '998163061'].forEach(id => {
      delete countriesMap['MX'].sellersMap[id];
    });

    const axoCK = {
      id: 'axo_ck',
      name: 'Grupo Axo - Calvin Klein',
      pais: 'MX',
      moneda: 'USD',
      totalRow: 0,
      months: {} as Record<string, any>
    };

    const axoTH = {
      id: 'axo_th',
      name: 'Grupo Axo - Tommy Hilfiger',
      pais: 'MX',
      moneda: 'USD',
      totalRow: 0,
      months: {} as Record<string, any>
    };

    monthsList.forEach(m => {
      const mKey = m.key;
      const ckML = newsanSubAccounts['765606810']?.[mKey] || 0;
      const ckLVP = newsanSubAccounts['938333830']?.[mKey] || 0;
      const thML = newsanSubAccounts['550082876']?.[mKey] || 0;
      const thLVP = newsanSubAccounts['998163061']?.[mKey] || 0;
      const totMXN = ckML + ckLVP + thML + thLVP;

      const credits = axoCredits[mKey] ?? (mKey >= '2026-10' ? 1306 : 1156);
      const isHasta1650 = credits <= 1650;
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

      let feeMXN = minFee;
      let feeAppliedDesc: any = 'MÍNIMO';
      if (bestAlic > 0 && totMXN * bestAlic > minFee) {
        feeMXN = Math.round(totMXN * bestAlic * 100) / 100;
        feeAppliedDesc = bestAlic;
      }

      const tc = getRateToUSD('MXN', mKey) || 18.0;
      const feeMXN_CK = feeMXN * 0.50;
      const feeMXN_TH = feeMXN * 0.50;

      const feeUSD_CK = tc > 0 ? (feeMXN_CK / tc) : 0;
      const feeUSD_TH = tc > 0 ? (feeMXN_TH / tc) : 0;
      const botmakerUSD = mKey >= '2026-10' ? 190.0 : 170.0;

      const totalUSD_CK = Math.round((feeUSD_CK + botmakerUSD) * 100) / 100;
      const totalUSD_TH = Math.round((feeUSD_TH + botmakerUSD) * 100) / 100;
      const totalUSD_Axo = Math.round((totalUSD_CK + totalUSD_TH) * 100) / 100;

      const isProj = m.isProjected;

      let dispCK = totalUSD_CK;
      let dispTH = totalUSD_TH;
      let dispCur = 'USD';
      if (currencyView === 'ARS') {
        dispCK = convertCurrency(totalUSD_CK, 'USD', 'ARS', mKey);
        dispTH = convertCurrency(totalUSD_TH, 'USD', 'ARS', mKey);
        dispCur = 'ARS';
      }

      axoCK.months[mKey] = {
        subtotal: Math.round(feeUSD_CK * 100) / 100,
        originalSubtotal: Math.round(feeUSD_CK * 100) / 100,
        isProjected: isProj,
        estado: isProj ? 'PROYECTADO' : 'REAL',
        moneda: dispCur,
        originalMoneda: 'USD',
        facturacion: ckML + ckLVP,
        fee: feeAppliedDesc,
        botmaker: botmakerUSD,
        descuento: 0,
        montoServicio: Math.round(feeUSD_CK * 100) / 100,
        iva: 0,
        total: totalUSD_CK
      };
      axoCK.totalRow += Math.round(feeUSD_CK * 100) / 100;

      axoTH.months[mKey] = {
        subtotal: Math.round(feeUSD_TH * 100) / 100,
        originalSubtotal: Math.round(feeUSD_TH * 100) / 100,
        isProjected: isProj,
        estado: isProj ? 'PROYECTADO' : 'REAL',
        moneda: dispCur,
        originalMoneda: 'USD',
        facturacion: thML + thLVP,
        fee: feeAppliedDesc,
        botmaker: botmakerUSD,
        descuento: 0,
        montoServicio: Math.round(feeUSD_TH * 100) / 100,
        iva: 0,
        total: totalUSD_TH
      };
      axoTH.totalRow += Math.round(feeUSD_TH * 100) / 100;

      let dispTotalAxo = totalUSD_Axo;
      if (currencyView === 'ARS') {
        dispTotalAxo = convertCurrency(totalUSD_Axo, 'USD', 'ARS', mKey);
      }
      countriesMap['MX'].monthlyTotals[mKey] = (countriesMap['MX'].monthlyTotals[mKey] || 0) + dispTotalAxo;
      countriesMap['MX'].grandTotal += dispTotalAxo;
    });

    countriesMap['MX'].sellersMap['axo_ck'] = axoCK;
    countriesMap['MX'].sellersMap['axo_th'] = axoTH;

    // Construcción de la entrada consolidada 'ALL' (Todos los mercados / Latam)
    const allMonthlyTotals: Record<string, number> = {};
    let allGrandTotal = 0;
    const allSellersMap: Record<string, any> = {};
    const targetConsolidatedCur = currencyView === 'ARS' ? 'ARS' : 'USD';

    Object.entries(countriesMap).forEach(([cCode, cData]) => {
      if (cCode === 'ALL') return;
      Object.entries(cData.sellersMap).forEach(([sId, seller]) => {
        const consolidatedSellerMonths: Record<string, any> = {};

        Object.entries(seller.months).forEach(([mKey, mData]: [string, any]) => {
          const fromCur = mData.originalMoneda || 'USD';
          const subtotalConv = currencyView === 'USD' ? mData.subtotal : convertCurrency(mData.originalSubtotal ?? mData.subtotal, fromCur, targetConsolidatedCur, mKey);
          const factConv = currencyView === 'USD' ? mData.facturacion : convertCurrency(mData.originalFacturacion ?? mData.facturacion, fromCur, targetConsolidatedCur, mKey);
          const montoConv = currencyView === 'USD' ? mData.montoServicio : convertCurrency(mData.originalMontoServicio ?? mData.montoServicio, fromCur, targetConsolidatedCur, mKey);
          const descConv = currencyView === 'USD' ? (mData.descuento || 0) : convertCurrency((mData.originalDescuento ?? mData.descuento) || 0, fromCur, targetConsolidatedCur, mKey);
          const bmConv = currencyView === 'USD' ? mData.botmaker : convertCurrency(mData.originalBotmaker ?? mData.botmaker, fromCur, targetConsolidatedCur, mKey);
          const ivaConv = currencyView === 'USD' ? mData.iva : convertCurrency(mData.originalIva ?? mData.iva, fromCur, targetConsolidatedCur, mKey);
          const totalConv = currencyView === 'USD' ? mData.total : convertCurrency(mData.originalTotal ?? mData.total, fromCur, targetConsolidatedCur, mKey);

          consolidatedSellerMonths[mKey] = {
            ...mData,
            moneda: targetConsolidatedCur,
            subtotal: subtotalConv,
            facturacion: factConv,
            montoServicio: montoConv,
            descuento: descConv,
            botmaker: bmConv,
            iva: ivaConv,
            total: totalConv
          };

          allMonthlyTotals[mKey] = (allMonthlyTotals[mKey] || 0) + subtotalConv;
          allGrandTotal += subtotalConv;
        });

        allSellersMap[sId] = {
          ...seller,
          months: consolidatedSellerMonths
        };
      });
    });

    countriesMap['ALL'] = {
      country: {
        code: 'ALL',
        name: 'Todos los Mercados (Consolidado)',
        flag: '🌐',
        currency: targetConsolidatedCur,
        symbol: targetConsolidatedCur === 'ARS' ? '$' : 'US$'
      },
      sellersMap: allSellersMap,
      monthlyTotals: allMonthlyTotals,
      grandTotal: allGrandTotal
    };

    return countriesMap;
  }, [rawLiquidaciones, sellersMap, currencyView, newsanSubAccounts, newsanEscalas, newsanMetricas, jansportEscalas, monthsList, axoCredits, sodaEscalas, sodaMetricas, currentPeriod, dailyGmv, currentScales]);

  // Obtener el cliente seleccionado si existe
  const selectedSellerObj = useMemo(() => {
    if (!selectedSellerId) return null;
    return groupedData[selectedCountry]?.sellersMap[selectedSellerId] || groupedData['ALL']?.sellersMap[selectedSellerId] || null;
  }, [groupedData, selectedCountry, selectedSellerId]);

  // Datos para el Gráfico de Barras superior (según país o cliente seleccionado)
  const chartData = useMemo(() => {
    const activeCountryData = groupedData[selectedCountry];
    if (!activeCountryData) return [];

    return filteredMonths.map(m => {
      // Si hay un cliente seleccionado, usamos su subtotal; si no, el total del país
      const subtotal = selectedSellerObj 
        ? (selectedSellerObj.months[m.key]?.subtotal || 0)
        : (activeCountryData.monthlyTotals[m.key] || 0);
      
      // Top 3 clientes contribuyentes en este mes (solo si no hay un cliente individual)
      const sellerContributions = !selectedSellerObj 
        ? Object.values(activeCountryData.sellersMap)
            .map(s => ({
              name: s.name,
              amount: s.months[m.key]?.subtotal || 0
            }))
            .filter(s => s.amount > 0)
            .sort((a, b) => b.amount - a.amount)
        : [];

      return {
        key: m.key,
        label: m.shortLabel,
        fullLabel: m.label,
        isProjected: m.isProjected,
        subtotal: subtotal,
        isSellerSelected: !!selectedSellerObj,
        sellerName: selectedSellerObj?.name || null,
        activeSellersCount: sellerContributions.length,
        topSellers: sellerContributions.slice(0, 3)
      };
    });
  }, [groupedData, selectedCountry, filteredMonths, selectedSellerObj]);

  // Métricas ejecutivas en cards (dinámicas: cliente seleccionado o total país)
  const executiveKPIs = useMemo(() => {
    const activeCountryData = groupedData[selectedCountry];
    if (!activeCountryData) return null;

    // Último mes real
    const realMonths = monthsList.filter(m => !m.isProjected);
    const lastRealMonth = realMonths[realMonths.length - 1];
    const prevRealMonth = realMonths[realMonths.length - 2];

    const lastRealSubtotal = selectedSellerObj
      ? (selectedSellerObj.months[lastRealMonth?.key]?.subtotal || 0)
      : (lastRealMonth ? (activeCountryData.monthlyTotals[lastRealMonth.key] || 0) : 0);

    const prevRealSubtotal = selectedSellerObj
      ? (selectedSellerObj.months[prevRealMonth?.key]?.subtotal || 0)
      : (prevRealMonth ? (activeCountryData.monthlyTotals[prevRealMonth.key] || 0) : 0);

    let momGrowth = 0;
    if (lastRealMonth) {
      if (variationMode === 'diaria') {
        if (prevRealSubtotal > 0 && prevRealMonth) {
          const curD = getDaysInMonth(lastRealMonth.key);
          const preD = getDaysInMonth(prevRealMonth.key);
          momGrowth = (((lastRealSubtotal / curD) - (prevRealSubtotal / preD)) / (prevRealSubtotal / preD)) * 100;
        }
      } else if (variationMode === 'anual') {
        const [y, mon] = lastRealMonth.key.split('-').map(Number);
        const yoyKey = `${y - 1}-${String(mon).padStart(2, '0')}`;
        const yoySubtotal = selectedSellerObj
          ? (selectedSellerObj.months[yoyKey]?.subtotal || 0)
          : (activeCountryData.monthlyTotals[yoyKey] || 0);
        if (yoySubtotal > 0) {
          momGrowth = ((lastRealSubtotal - yoySubtotal) / yoySubtotal) * 100;
        }
      } else {
        if (prevRealSubtotal > 0 && prevRealMonth) {
          momGrowth = ((lastRealSubtotal - prevRealSubtotal) / prevRealSubtotal) * 100;
        }
      }
    }

    // Mes en curso / primer mes proyectado
    const projMonths = monthsList.filter(m => m.isProjected);
    const firstProjMonth = projMonths[0];
    const firstProjSubtotal = selectedSellerObj
      ? (selectedSellerObj.months[firstProjMonth?.key]?.subtotal || 0)
      : (firstProjMonth ? (activeCountryData.monthlyTotals[firstProjMonth.key] || 0) : 0);

    // Promedio de meses reales
    let sumReal = 0;
    realMonths.forEach(m => {
      const val = selectedSellerObj 
        ? (selectedSellerObj.months[m.key]?.subtotal || 0)
        : (activeCountryData.monthlyTotals[m.key] || 0);
      sumReal += val;
    });
    const avgReal = realMonths.length > 0 ? sumReal / realMonths.length : 0;

    return {
      isSellerSelected: !!selectedSellerObj,
      sellerName: selectedSellerObj?.name || null,
      sellerTotalAccumulated: selectedSellerObj?.totalRow || 0,
      lastRealMonthName: lastRealMonth?.label || 'Último Real',
      lastRealSubtotal,
      momGrowth,
      variationMode,
      firstProjMonthName: firstProjMonth?.label || 'Proyección Octubre',
      firstProjSubtotal,
      avgReal,
      activeClientsCount: Object.keys(activeCountryData.sellersMap).length,
      currency: activeCountryData.country.currency
    };
  }, [groupedData, selectedCountry, monthsList, selectedSellerObj, variationMode]);

  // Tooltip personalizado para el gráfico de barras
  const CustomBarTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-slate-900 text-white p-3.5 rounded-xl shadow-xl border border-slate-700 min-w-[220px] text-xs">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
            <span className="font-bold text-sm text-slate-100">{data.fullLabel}</span>
            {data.isProjected ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/20 text-[#ff5100] border border-orange-500/40">
                PROYECTADO
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-[#4981fb] border border-blue-500/40">
                REAL (CERRADO)
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">
                {data.isSellerSelected ? `Subtotal ${data.sellerName}:` : 'Ingreso Neto Reply:'}
              </span>
              <span className="font-extrabold text-sm text-emerald-400">
                {formatCurrency(data.subtotal, executiveKPIs?.currency)}
              </span>
            </div>
            {!data.isSellerSelected && (
              <div className="flex items-center justify-between text-slate-400">
                <span>Clientes activos:</span>
                <span className="font-medium text-slate-200">{data.activeSellersCount}</span>
              </div>
            )}
          </div>
          {data.topSellers && data.topSellers.length > 0 && (
            <div className="mt-2.5 pt-2 border-t border-slate-800">
              <p className="text-[10px] uppercase font-semibold text-slate-400 mb-1">Top Contribuyentes:</p>
              {data.topSellers.map((item: any, idx: number) => (
                <div key={idx} className="flex justify-between text-[11px] py-0.5 text-slate-300">
                  <span className="truncate max-w-[130px]">{item.name}</span>
                  <span className="font-semibold text-slate-100">{formatShortCurrency(item.amount, executiveKPIs?.currency)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  // Lista ordenada de sellers para el país y filtro de búsqueda seleccionado
  const allSellers = useMemo(() => {
    return Object.values(groupedData[selectedCountry]?.sellersMap || {})
      .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [groupedData, selectedCountry, searchTerm]);

  // Totales consolidados detallados por concepto para el país seleccionado
  const detailedCountryTotals = useMemo(() => {
    const result: Record<string, {
      gmv: number;
      montoServicio: number;
      botmaker: number;
      descuento: number;
      subtotal: number;
      iva: number;
      total: number;
    }> = {};

    filteredMonths.forEach(m => {
      let gmv = 0;
      let montoServicio = 0;
      let botmaker = 0;
      let descuento = 0;
      let subtotal = 0;
      let iva = 0;
      let total = 0;

      const sellers = Object.values(groupedData[selectedCountry]?.sellersMap || {});

      if (selectedCountry === 'CL') {
        const CHILE_CHANNEL_IDS = ['977559914', '942368053', '978106559', '919428720', '962651791', '936492429'];
        const totalCLP = CHILE_CHANNEL_IDS.reduce((sum, id) => sum + (newsanSubAccounts[id]?.[m.key] || 0), 0);
        const tc = getRateToUSD('CLP', m.key) || 950.0;
        const totalUSD = totalCLP / tc;
        const feeConsolidado = Math.max(4000.0, totalUSD * 0.01);

        gmv += totalUSD;
        montoServicio += feeConsolidado;
        subtotal += feeConsolidado;
        total += feeConsolidado;

        // Si Newsan Chile ML tiene Botmaker (en USD), sumarlo al botmaker y total de Chile
        const newsanML = sellers.find(x => x.name.toLowerCase().includes('newsan chile ml') || x.id === '942368053');
        const bmNewsanChile = newsanML?.months[m.key]?.botmaker || 0;
        if (bmNewsanChile > 0) {
          botmaker += bmNewsanChile;
          total += bmNewsanChile;
        }

        sellers.forEach(s => {
          if (!s.name.toLowerCase().includes('newsan')) {
            const mData = s.months[m.key];
            if (mData) {
              gmv += (mData.facturacion || 0) / tc;
              montoServicio += mData.montoServicio || 0;
              botmaker += mData.botmaker || 0;
              descuento += (mData as any)?.descuento || 0;
              subtotal += mData.subtotal || 0;
              iva += mData.iva || 0;
              total += mData.total || 0;
            }
          }
        });
      } else if (selectedCountry === 'AR') {
        let hasNewsanARCalculated = false;
        const hasSodaMainAR = sellers.some(x => x.id === '430009374');
        sellers.forEach(s => {
          if (s.id === '978681369' && hasSodaMainAR) return;
          const isNewsan = s.name.toLowerCase().includes('newsan');
          if (isNewsan) {
            if (!hasNewsanARCalculated) {
              hasNewsanARCalculated = true;
              const mlSeller = sellers.find(x => x.name.toLowerCase().includes('mercado libre') || x.id === '256189964');
              const montoML = mlSeller?.months[m.key]?.montoServicio || 0;
              const factML = mlSeller?.months[m.key]?.facturacion || 0;
              const q = newsanMetricas[m.key]?.sesiones || 0;
              const hs = newsanMetricas[m.key]?.horas || 0;
              const tar = getNewsanWebTarifas(m.key);
              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
              const montoHs = hs * tar.valorHora;
              const subtotalNewsan = montoML + montoSes + montoHs;
              const totalConIVA = subtotalNewsan * 1.21;
              const ivaNewsan = subtotalNewsan * 0.21;

              gmv += factML;
              montoServicio += subtotalNewsan;
              subtotal += subtotalNewsan;
              iva += ivaNewsan;
              total += totalConIVA;
            }
          } else {
            const mData = s.months[m.key];
            if (mData) {
              gmv += mData.facturacion || 0;
              montoServicio += mData.montoServicio || 0;
              botmaker += mData.botmaker || 0;
              descuento += (mData as any)?.descuento || 0;
              subtotal += mData.subtotal || 0;
              iva += mData.iva || 0;
              total += mData.total || 0;
            }
          }
        });
      } else if (selectedCountry === 'MX') {
        const tc = getRateToUSD('MXN', m.key) || 18.0;
        sellers.forEach(s => {
          const mData = s.months[m.key];
          if (mData) {
            const isAxoSeller = s.id === 'axo_ck' || s.id === 'axo_th';
            const factGmvUsd = isAxoSeller && tc > 0 ? ((mData.facturacion || 0) / tc) : (mData.facturacion || 0);
            gmv += factGmvUsd;
            montoServicio += mData.montoServicio || 0;
            botmaker += mData.botmaker || 0;
            descuento += (mData as any)?.descuento || 0;
            subtotal += mData.subtotal || 0;
            iva += mData.iva || 0;
            total += mData.total || 0;
          }
        });
      } else if (selectedCountry === 'CO') {
        const tc = getRateToUSD('COP', m.key) || 3182.99;
        sellers.forEach(s => {
          const mData = s.months[m.key];
          if (mData) {
            const isEvacol = s.name.toLowerCase().includes('evacol');
            // Para Evacol, los honorarios en la base están en COP reconvertidos.
            // Para la consolidación en USD de Colombia (executiveKPIs = USD), sumamos el fee en USD (USD 1.000 c/u):
            const srvUSD = isEvacol && tc > 0 ? (mData.montoServicio / tc) : (mData.montoServicio || 0);
            const subUSD = isEvacol && tc > 0 ? (mData.subtotal / tc) : (mData.subtotal || 0);
            const totUSD = isEvacol && tc > 0 ? (mData.total / tc) : (mData.total || 0);

            gmv += mData.facturacion || 0;
            montoServicio += srvUSD;
            botmaker += mData.botmaker || 0;
            descuento += (mData as any)?.descuento || 0;
            subtotal += subUSD;
            iva += mData.iva || 0;
            total += totUSD;
          }
        });
      } else {
        sellers.forEach(s => {
          const mData = s.months[m.key];
          if (mData) {
            gmv += mData.facturacion || 0;
            montoServicio += mData.montoServicio || 0;
            botmaker += mData.botmaker || 0;
            descuento += (mData as any)?.descuento || 0;
            subtotal += mData.subtotal || 0;
            iva += mData.iva || 0;
            total += mData.total || 0;
          }
        });
      }

      result[m.key] = { gmv, montoServicio, botmaker, descuento, subtotal, iva, total };
    });

    return result;
  }, [filteredMonths, selectedCountry, groupedData, newsanSubAccounts, newsanMetricas]);

  // Exportar datos de la tabla de Resumen de Subtotales
  const getLiquidacionesResumenExportData = (): ExportData => {
    const headers = [
      'Cliente / Seller',
      'ID Seller',
      'País',
      'Moneda',
      ...filteredMonths.map(m => `${m.shortLabel} (${m.isProjected ? 'PROY' : 'REAL'})`),
      'Total Acumulado'
    ];

    const rows = allSellers.map(seller => {
      const sAny = seller as any;
      const cCur = currencyView === 'ORIGINAL' 
        ? (sAny.moneda || groupedData[selectedCountry]?.country?.currency || 'USD') 
        : currencyView;
      const totalAcum = filteredMonths.reduce((sum, m) => sum + (seller.months[m.key]?.subtotal || 0), 0);

      return [
        seller.name,
        seller.id,
        sAny.countryCode || selectedCountry,
        cCur,
        ...filteredMonths.map(m => seller.months[m.key]?.subtotal ?? 0),
        totalAcum
      ];
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    return {
      filename: `ingresos_subtotales_${selectedCountry.toLowerCase()}_${dateStr}`,
      sheetName: 'Subtotales',
      headers,
      rows
    };
  };

  // Exportar datos de la tabla de Detalle por Concepto
  const getLiquidacionesConceptosExportData = (): ExportData => {
    const headers = [
      'Cliente / Seller',
      'ID Seller',
      'Concepto',
      ...filteredMonths.map(m => `${m.shortLabel} (${m.isProjected ? 'PROY' : 'REAL'})`)
    ];

    const rows: (string | number)[][] = [];
    const hasSodaMain = allSellers.some(s => s.id === '430009374');

    allSellers.forEach(seller => {
      // Evitar duplicar Soda Stream Web (978681369) cuando ya está consolidado en Soda Stream (430009374)
      if (seller.id === '978681369' && hasSodaMain) return;

      const isNewsanWeb = seller.id === '989595440';
      const displayName = seller.id === '430009374' ? 'Soda Stream (Consolidado)' : seller.name;

      const getMonthField = (mKey: string, field: 'facturacion' | 'montoServicio' | 'botmaker' | 'subtotal' | 'iva' | 'total') => {
        if (isNewsanWeb) {
          const q = newsanMetricas[mKey]?.sesiones || 0;
          const hs = newsanMetricas[mKey]?.horas || 0;
          const tar = getNewsanWebTarifas(mKey);
          const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
          const montoHs = hs * tar.valorHora;
          const sub = Math.round((montoSes + montoHs) * 100) / 100;
          const iva = Math.round(sub * 0.21 * 100) / 100;
          const tot = Math.round((sub + iva) * 100) / 100;
          if (field === 'facturacion') return 0;
          if (field === 'botmaker') return 0;
          if (field === 'montoServicio' || field === 'subtotal') return sub;
          if (field === 'iva') return iva;
          return tot;
        }
        return seller.months[mKey]?.[field] ?? 0;
      };

      rows.push([displayName, seller.id, 'Facturación Bruta (GMV)', ...filteredMonths.map(m => getMonthField(m.key, 'facturacion'))]);
      rows.push([displayName, seller.id, 'Honorario Servicio (Fee)', ...filteredMonths.map(m => getMonthField(m.key, 'montoServicio'))]);
      rows.push([displayName, seller.id, 'Botmaker', ...filteredMonths.map(m => getMonthField(m.key, 'botmaker'))]);
      rows.push([displayName, seller.id, 'Subtotal Neto (Ingreso Reply)', ...filteredMonths.map(m => getMonthField(m.key, 'subtotal'))]);
      rows.push([displayName, seller.id, 'IVA', ...filteredMonths.map(m => getMonthField(m.key, 'iva'))]);
      rows.push([displayName, seller.id, 'Total Liquidado', ...filteredMonths.map(m => getMonthField(m.key, 'total'))]);
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    return {
      filename: `liquidacion_detallada_${selectedCountry.toLowerCase()}_${dateStr}`,
      sheetName: 'Detalle Conceptos',
      headers,
      rows
    };
  };

  // Helper para resolver los conceptos y valores de un cliente en un mes específico para la vista en Cards
  const getSellerMonthConcepts = (seller: any, k: string) => {
    const isNewsan = seller.name.toLowerCase().includes('newsan');
    const isNewsanAR = isNewsan && (selectedCountry === 'AR' || seller.name.toLowerCase().includes('argentina') || seller.id === '256189964' || seller.id === '989595440');
    const isNewsanCL = isNewsan && (selectedCountry === 'CL' || seller.name.toLowerCase().includes('chile'));
    const isSodaStream = seller.id === '430009374' || seller.name.toLowerCase().includes('soda stream');
    const isAxo = seller.name.toLowerCase().includes('axo') || seller.id === 'axo_ck' || seller.id === 'axo_th' || seller.id === '550082876' || seller.id === '765606810' || seller.id === '938333830' || seller.id === '998163061';
    const isEvacol = seller.name.toLowerCase().includes('evacol');
    const isEvacolCO = (isEvacol && !seller.name.includes('USA') && !seller.name.includes('México') && !seller.name.includes('Mexico')) || ['2219963574', '928666257', '928424062', '928424063'].includes(seller.id);
    const isNaturaMX = (seller.name.toLowerCase().includes('natura') && (selectedCountry === 'MX' || seller.name.toLowerCase().includes('méxico') || seller.name.toLowerCase().includes('mexico') || seller.id === '2539005925' || seller.id === '2539005926'));

    // 1. Newsan Chile
    if (isNewsanCL) {
      const CHILE_CHANNELS = [
        { id: '977559914', name: 'Falabella' },
        { id: '942368053', name: 'Mercado Libre' },
        { id: '978106559', name: 'Paris' },
        { id: '919428720', name: 'Walmart' },
        { id: '962651791', name: 'Ripley' },
        { id: '936492429', name: 'Kitchen Center' },
      ];
      const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[k] || 0), 0);
      const tc = getRateToUSD('CLP', k) || 950.0;
      const totalUSD = totalCLP / tc;
      const feeConsolidado = Math.max(4000.0, totalUSD * 0.01);
      return {
        type: 'newsan_cl',
        title: 'Newsan Total (Chile)',
        subtitle: 'Consolidado Oficial • 6 Canales',
        currency: 'USD',
        gmv: totalUSD,
        subtotal: feeConsolidado,
        total: feeConsolidado,
        iva: 0,
        rows: [
          { label: 'Facturación Bruta (CLP)', val: totalCLP > 0 ? `$ ${Math.round(totalCLP).toLocaleString('es-CL')} CLP` : '-' },
          { label: 'Tipo de Cambio CLP/USD', val: tc.toLocaleString('es-CL', { minimumFractionDigits: 2 }) },
          { label: 'Ventas Consolidada (USD)', val: totalUSD > 0 ? `US$ ${totalUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-' },
          { label: 'Alícuota Aplicada', val: totalUSD * 0.01 < 4000 ? 'MÍNIMO (US$ 4.000)' : '1,00%' }
        ]
      };
    }

    // 2. Soda Stream Argentina
    if (isSodaStream) {
      const gmvVal = seller.months[k]?.facturacion || 0;
      const feeAlic = seller.months[k]?.fee;
      const fee100 = (seller.months[k] as any)?.sodaDetails?.feeML || 0;
      const atML = (seller.months[k] as any)?.sodaDetails?.montoAtencionML || (fee100 / 2);
      const sub = seller.months[k]?.subtotal || 0;
      const ivaVal = seller.months[k]?.iva || 0;
      const tot = seller.months[k]?.total || 0;
      const bm = seller.months[k]?.botmaker || 0;
      const cur = executiveKPIs?.currency || 'ARS';
      return {
        type: 'sodastream',
        title: 'Soda Stream (Argentina)',
        subtitle: 'Consolidado Oficial (ML + Web + Botmaker)',
        currency: cur,
        gmv: gmvVal,
        subtotal: sub,
        total: tot,
        iva: ivaVal,
        rows: [
          { label: 'Ventas del Cliente (GMV ML)', val: gmvVal > 0 ? formatCurrency(gmvVal, cur) : '-' },
          { label: 'Fee ML Aplicado', val: typeof feeAlic === 'number' ? formatPercent(feeAlic) : (feeAlic || '-') },
          { label: 'Atención MELI (50% Fee)', val: atML > 0 ? formatCurrency(atML, cur) : '-' },
          ...(bm > 0 ? [{ label: 'Botmaker (Licencias)', val: formatCurrency(bm, cur) }] : [])
        ]
      };
    }

    // 3. Newsan Argentina
    if (isNewsanAR) {
      const mlSeller = allSellers.find(s => s.name.toLowerCase().includes('mercado libre') || s.id === '256189964');
      const newsanPropio = newsanSubAccounts['256189964']?.[k] || 0;
      const motoML = newsanSubAccounts['308973138']?.[k] || 0;
      const piliML = newsanSubAccounts['256324891']?.[k] || 0;
      const totML = newsanPropio + motoML + piliML;
      const montoML = mlSeller?.months[k]?.montoServicio || 0;
      const q = newsanMetricas[k]?.sesiones || 0;
      const hs = newsanMetricas[k]?.horas || 0;
      const tar = getNewsanWebTarifas(k);
      const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
      const montoHs = hs * tar.valorHora;
      const montoWeb = montoSes + montoHs;
      const subtotalNewsan = montoML + montoWeb;
      const ivaNewsan = subtotalNewsan * 0.21;
      const totalConIVA = subtotalNewsan * 1.21;
      const cur = executiveKPIs?.currency || 'ARS';
      return {
        type: 'newsan_ar',
        title: 'Newsan Total (Argentina)',
        subtitle: 'Consolidado Oficial (MELI + Tienda Web)',
        currency: cur,
        gmv: totML,
        subtotal: subtotalNewsan,
        total: totalConIVA,
        iva: ivaNewsan,
        rows: [
          { label: 'Newsan Propia MELI', val: newsanPropio > 0 ? formatCurrency(newsanPropio, cur) : '-' },
          { label: 'Newsan Motorola MELI', val: motoML > 0 ? formatCurrency(motoML, cur) : '-' },
          { label: 'Pilisar MELI', val: piliML > 0 ? formatCurrency(piliML, cur) : '-' },
          { label: 'Total Ventas MELI', val: totML > 0 ? formatCurrency(totML, cur) : '-' },
          { label: 'Monto Servicio MELI', val: montoML > 0 ? formatCurrency(montoML, cur) : '-' },
          { label: 'Tienda Web (Sesiones + Hs Extra)', val: montoWeb > 0 ? formatCurrency(montoWeb, cur) : '-' }
        ]
      };
    }

    // 4. Grupo Axo México
    if (isAxo) {
      const AXO_CHANNELS = [
        { id: '765606810', name: 'Calvin Klein MELI' },
        { id: '938333830', name: 'Calvin Klein Liverpool' },
        { id: '550082876', name: 'Tommy Hilfiger MELI' },
        { id: '998163061', name: 'Tommy Hilfiger Liverpool' },
      ];
      const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[k] || 0), 0);
      const cr = axoCredits[k] ?? (k >= '2026-10' ? 1306 : 1156);
      const minFee = cr <= 1650 ? 120000 : 140000;
      let bestAlic = 0;
      if (tot >= 20000000) bestAlic = 0.0080;
      else if (tot >= 17000000) bestAlic = 0.0090;
      else if (tot >= 15000000) bestAlic = 0.0100;
      else if (tot >= 13500000) bestAlic = 0.0110;
      else if (tot >= 12000000) bestAlic = 0.0120;
      else if (tot >= 11000000) bestAlic = 0.0130;
      else if (tot >= 9500000) bestAlic = 0.0150;
      else if (tot >= 8000000) bestAlic = 0.0175;
      const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
      const tc = getRateToUSD('MXN', k) || 18.0;
      const feeUSD = tc > 0 ? (feeMXN / tc) : 0;
      const totalAxo = feeUSD + 340;
      return {
        type: 'axo',
        title: 'Grupo Axo México',
        subtitle: 'Consolidado Oficial (Tommy + Calvin Klein)',
        currency: 'USD',
        gmv: tot / (tc || 18),
        subtotal: totalAxo,
        total: totalAxo,
        iva: 0,
        rows: [
          { label: 'Facturación Total MXN', val: tot > 0 ? `$ ${Math.round(tot).toLocaleString('es-MX')} MXN` : '-' },
          { label: 'Ventas en USD', val: `US$ ${Math.round(tot / (tc || 18)).toLocaleString('en-US')}` },
          { label: 'Fee Escalonado Reply', val: bestAlic > 0 ? formatPercent(bestAlic) : 'MÍNIMO' },
          { label: 'Botmaker Consolidado', val: 'US$ 340' }
        ]
      };
    }

    // 5. Evacol Colombia
    if (isEvacolCO) {
      const coSellers = groupedData['CO']?.sellersMap || groupedData[selectedCountry]?.sellersMap || {};
      const mlSeller = coSellers['2219963574'] || coSellers['928666257'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && s.name.toLowerCase().includes('ml'));
      const addiSeller = coSellers['928424062'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && s.name.toLowerCase().includes('addi'));
      const dafSeller = coSellers['928424063'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && (s.name.toLowerCase().includes('dafitti') || s.name.toLowerCase().includes('dafiti')));
      const tc = mlSeller?.months[k]?.tc || addiSeller?.months[k]?.tc || getRateToUSD('COP', k) || 3182.99;
      const fML = mlSeller?.months[k]?.feeUsd || (k >= '2026-10' ? 1500 : 1000);
      const fADDI = addiSeller?.months[k]?.feeUsd || (k >= '2026-10' ? 500 : 1000);
      const fDAF = dafSeller?.months[k]?.feeUsd || (k >= '2026-10' ? 500 : 1000);
      const totFeeUSD = fML + fADDI + fDAF;
      const subCop = Math.round(totFeeUSD * tc);
      const gmvTot = ((mlSeller?.months[k]?.facturacion || 0) + (addiSeller?.months[k]?.facturacion || 0) + (dafSeller?.months[k]?.facturacion || 0));
      return {
        type: 'evacol',
        title: 'Evacol Colombia',
        subtitle: 'Consolidado Oficial (MELI + Addi + Dafiti)',
        currency: 'COP',
        gmv: gmvTot,
        subtotal: subCop,
        total: subCop,
        iva: 0,
        rows: [
          { label: 'Ventas Totales Canales', val: gmvTot > 0 ? formatCurrency(gmvTot, 'COP') : '-' },
          { label: 'Fee MELI', val: `US$ ${fML.toLocaleString('en-US')}` },
          { label: 'Fee Addi / Dafiti', val: `US$ ${(fADDI + fDAF).toLocaleString('en-US')}` },
          { label: 'Tipo de Cambio (COP/USD)', val: tc.toLocaleString('es-CO', { minimumFractionDigits: 2 }) }
        ]
      };
    }

    // 6. Natura México
    if (isNaturaMX) {
      const mxSellers = groupedData['MX']?.sellersMap || groupedData[selectedCountry]?.sellersMap || {};
      const mlSeller = mxSellers['2539005925'] || Object.values(mxSellers).find((s: any) => s.name.toLowerCase().includes('natura') && (s.name.toLowerCase().includes('ml') || s.name.toLowerCase().includes('mercado libre')));
      const amzSeller = mxSellers['2539005926'] || Object.values(mxSellers).find((s: any) => s.name.toLowerCase().includes('natura') && s.name.toLowerCase().includes('amazon'));
      const tot = (mlSeller?.months[k]?.facturacion || 0) + (amzSeller?.months[k]?.facturacion || 0);
      let alicVal = 0.0450;
      if (tot >= 8000000) alicVal = 0.0200;
      else if (tot >= 6000000) alicVal = 0.0250;
      else if (tot >= 4500000) alicVal = 0.0275;
      else if (tot >= 3500000) alicVal = 0.0300;
      else if (tot >= 2500000) alicVal = 0.0325;
      else if (tot >= 1800000) alicVal = 0.0350;
      else if (tot >= 1250000) alicVal = 0.0375;
      else if (tot >= 800000) alicVal = 0.0425;
      else if (tot >= 700000) alicVal = 0.0450;
      const fML = (mlSeller?.months[k]?.facturacion || 0);
      const fAmz = (amzSeller?.months[k]?.facturacion || 0);
      const feeML = Math.max(30000, fML * alicVal);
      const feeAmz = Math.max(24000, fAmz * alicVal);
      const tc = getRateToUSD('MXN', k) || 18.0;
      const totUSD = tc > 0 ? (feeML + feeAmz) / tc : 0;
      const finalFactura = totUSD + 200.0;
      return {
        type: 'natura_mx',
        title: 'Natura México',
        subtitle: 'Consolidado Oficial (MELI + Amazon)',
        currency: 'USD',
        gmv: tot / (tc || 18),
        subtotal: finalFactura,
        total: finalFactura,
        iva: 0,
        rows: [
          { label: 'Facturación MELI (MXN)', val: fML > 0 ? `$ ${Math.round(fML).toLocaleString('es-MX')} MXN` : '-' },
          { label: 'Facturación Amazon (MXN)', val: fAmz > 0 ? `$ ${Math.round(fAmz).toLocaleString('es-MX')} MXN` : '-' },
          { label: 'Fee Escalonado', val: formatPercent(alicVal) },
          { label: 'Botmaker (Costo Fijo)', val: 'US$ 200.00' }
        ]
      };
    }

    // 7. Seller Estándar
    const mData = seller.months[k];
    const cur = mData?.moneda || executiveKPIs?.currency || 'ARS';
    const gmv = mData?.facturacion || 0;
    const srv = mData?.montoServicio || 0;
    const desc = (mData as any)?.descuento || 0;
    const bm = mData?.botmaker || 0;
    const sub = mData?.subtotal || 0;
    const iva = mData?.iva || 0;
    const tot = mData?.total || 0;
    const fee = mData?.fee;

    return {
      type: 'standard',
      title: seller.name,
      subtitle: null,
      currency: cur,
      gmv,
      subtotal: sub,
      total: tot,
      iva,
      rows: [
        { label: 'Ventas del Cliente (GMV)', val: gmv > 0 ? formatCurrency(gmv, cur) : '-' },
        { label: 'Fee Aplicado', val: typeof fee === 'number' ? formatPercent(fee) : (fee || '-') },
        { label: 'Monto Servicio', val: srv > 0 ? formatCurrency(srv, cur) : '-' },
        ...(desc > 0 ? [{ label: 'Descuento Comercial', val: `-${formatCurrency(desc, cur)}` }] : []),
        ...(bm > 0 ? [{ label: 'Botmaker (Licencia)', val: formatCurrency(bm, cur) }] : [])
      ]
    };
  };

  // Helper para renderizar los badges de variación MoM en Cards
  const renderMoMBadge = (pct: number | null, label: string) => {
    if (pct === null || isNaN(pct)) {
      return (
        <div className="bg-slate-100/70 rounded-lg p-1.5 text-center border border-slate-200/80">
          <span className="text-[9px] uppercase font-bold text-slate-400 block tracking-tight truncate">{label}</span>
          <div className="flex items-center justify-center gap-0.5 text-slate-400 text-xs font-semibold mt-0.5">
            <Minus size={10} />
            <span>N/A</span>
          </div>
        </div>
      );
    }
    const isPos = pct > 0;
    const isZero = Math.abs(pct) < 0.05;
    return (
      <div className={`rounded-lg p-1.5 text-center border ${
        isZero
          ? 'bg-slate-50 text-slate-600 border-slate-200'
          : isPos
          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
          : 'bg-rose-50 text-rose-800 border-rose-200'
      }`}>
        <span className="text-[9px] uppercase font-bold text-slate-500 block tracking-tight truncate">{label}</span>
        <div className="flex items-center justify-center gap-0.5 text-xs font-black mt-0.5">
          {isZero ? (
            <Minus size={10} />
          ) : isPos ? (
            <ArrowUpRight size={12} className="text-emerald-600 stroke-[2.5]" />
          ) : (
            <ArrowDownRight size={12} className="text-rose-600 stroke-[2.5]" />
          )}
          <span>{isPos ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}</span>
        </div>
      </div>
    );
  };

  if (directorySellerId) {
    const seller = Object.entries(groupedData)
      .find(([code, group]) => code !== 'ALL' && group.sellersMap[directorySellerId])
      ?.[1].sellersMap[directorySellerId];
    const lastPeriod = rawLiquidaciones
      .filter(row => String(row.seller_id) === directorySellerId && row.estado === 'REAL')
      .map(row => String(row.periodo).slice(0, 7)).sort().at(-1);
    const detail = lastPeriod ? seller?.months[lastPeriod] : undefined;
    return <LatestRealLiquidation loading={loading} error={loadError} period={lastPeriod} detail={detail} />;
  }

  return (
    <div className="space-y-6 pb-12 w-full h-full flex flex-col">
      <CurrentGmvNotice error={gmvError} />
      {/* 1. Header con Títulos y Tabs de Navegación */}
      <div className="flex flex-col gap-4 shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-50 text-[#4981fb] border border-blue-100">
                <Wallet size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-slate-900 tracking-tight">Metas de Facturación & Liquidaciones</h1>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Ingreso Efectivo Reply
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Monitoreo y liquidación de honorarios de servicio (Subtotal neto sin IVA) por Seller y País
                </p>
              </div>
            </div>
          </div>

          {/* Selector de Vistas / Subsecciones y Exportar */}
          <div className="flex items-center gap-2.5 self-start md:self-auto flex-wrap">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70">
              <button
                onClick={() => handleTabChange('subtotales')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'subtotales'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 size={15} className={activeTab === 'subtotales' ? 'text-[#ff5100]' : 'text-slate-400'} />
                <span>Resumen de Ingresos (Subtotales)</span>
                <span className="px-1.5 py-0.2 rounded text-[9px] bg-orange-100 text-[#ff5100] font-black">NUEVO</span>
              </button>
              <button
                onClick={() => handleTabChange('detallado')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'detallado'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table size={15} className={activeTab === 'detallado' ? 'text-[#4981fb]' : 'text-slate-400'} />
                <span>Detalle de Liquidación por Concepto</span>
              </button>
            </div>
            <TableExportButton 
              getData={activeTab === 'subtotales' ? getLiquidacionesResumenExportData : getLiquidacionesConceptosExportData} 
              label="Exportar" 
            />
          </div>
        </div>

        {/* Banner Informativo Contable */}
        <div className="bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-orange-50/40 border border-blue-100/80 p-4 rounded-xl shadow-2xs text-xs text-slate-700 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="p-1 rounded-md bg-blue-500 text-white mt-0.5">
              <Sparkles size={14} />
            </div>
            <div>
              <p className="font-semibold text-slate-900">
                Criterio Contable de Facturación Reply (Alineado con Finanzas)
              </p>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                El <span className="font-bold text-slate-900">Subtotal</span> refleja el ingreso genuino de Reply (Fee de Mercado Libre + Botmaker). El <span className="font-bold text-slate-900">IVA</span> constituye un débito fiscal que se transfiere íntegramente a las autoridades impositivas (ARCA / SAT) y no forma parte del revenue propio. Las columnas <span className="text-[#ff5100] font-bold">naranjas</span> representan meses proyectados con ajuste inflacionario (REM).
              </p>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center flex-1 flex flex-col items-center justify-center">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-sm font-semibold text-slate-700">Calculando matriz de liquidaciones y proyecciones...</p>
          <p className="text-xs text-slate-400 mt-1">Consolidando escalas y registros históricos</p>
        </div>
      ) : (
        <div className="space-y-6 flex-1 flex flex-col">
          {/* ========================================================================= */}
          {/* BARRA DE CONTROLES: SEGMENTACIÓN POR MERCADO / PAÍS Y FILTROS TEMPORALES  */}
          {/* Disponible globalmente en ambas pestañas (Subtotales y Detallado)          */}
          {/* ========================================================================= */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
            {/* Segmentación por Mercado / País y Selector Multimoneda */}
            <div className="flex items-center gap-3 flex-wrap">
              {/* Selector de Mercado */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-1 flex items-center gap-1">
                  <Globe size={13} />
                  Mercado:
                </span>
                {availableCountries.map(c => {
                  const isSelected = selectedCountry === c.code;
                  return (
                    <button
                      key={c.code}
                      onClick={() => handleCountryChange(c.code)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200/80'
                      }`}
                    >
                      <CountryFlag code={c.code} size="sm" />
                      <span>{c.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Selector Multimoneda de Visualización */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 text-xs">
                <span className="text-[11px] font-bold text-slate-500 pl-2 pr-1 flex items-center gap-1">
                  <DollarSign size={11} className="text-blue-600" />
                  Moneda:
                </span>
                <button
                  onClick={() => setCurrencyView('ORIGINAL')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    currencyView === 'ORIGINAL'
                      ? 'bg-white text-slate-900 shadow-2xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Visualizar cada cliente en su moneda nativa contractual (moneda corriente)"
                >
                  <Coins size={14} className="text-amber-500 shrink-0" />
                  <span>Moneda Origen</span>
                </button>
                <button
                  onClick={() => setCurrencyView('USD')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    currencyView === 'USD'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Unificar todas las cuentas a dólares estadounidenses (USD) usando cotizaciones oficiales mensuales"
                >
                  <DollarSign size={14} className="text-emerald-600 shrink-0" />
                  <span>USD (Unificado)</span>
                </button>
                <button
                  onClick={() => setCurrencyView('ARS')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    currencyView === 'ARS'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Unificar todas las cuentas a pesos argentinos (ARS)"
                >
                  <CountryFlag code="AR" size="sm" />
                  <span>ARS (Unificado)</span>
                </button>
              </div>
            </div>

            {/* Filtros Temporales & Buscador */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Buscador de seller */}
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Buscar cliente..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-blue-500 w-44"
                />
              </div>

              {/* Selector Temporal */}
              <PeriodFilterSelector
                selectedFilter={timelineFilter}
                onChangeFilter={setTimelineFilter}
                range24M={range24M}
              />


              {/* Selector de Variación % (solo para la pestaña subtotales) */}
              {activeTab === 'subtotales' && (
                <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 text-xs">
                  <span className="text-[11px] font-bold text-slate-500 pl-2 pr-1 flex items-center gap-1">
                    <Percent size={11} className="text-blue-600" />
                    Variación:
                  </span>
                  <button
                    onClick={() => setVariationMode('mensual')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      variationMode === 'mensual' 
                        ? 'bg-white text-blue-700 shadow-2xs font-bold' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Variación Porcentual Mensual (MoM)"
                  >
                    % Mensual
                  </button>
                  <button
                    onClick={() => setVariationMode('diaria')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      variationMode === 'diaria' 
                        ? 'bg-white text-blue-700 shadow-2xs font-bold' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Variación diaria ponderada por cantidad de días en cada mes (Ritmo diario)"
                  >
                    % Diaria
                  </button>
                  <button
                    onClick={() => setVariationMode('anual')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      variationMode === 'anual' 
                        ? 'bg-white text-blue-700 shadow-2xs font-bold' 
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Variación Interanual YoY (Mismo mes vs. Año anterior)"
                  >
                    % Anual (YoY)
                  </button>
                  <button
                    onClick={() => setVariationMode('none')}
                    className={`px-2 py-1 rounded-md font-medium transition-all cursor-pointer ${
                      variationMode === 'none' 
                        ? 'bg-white text-slate-900 shadow-2xs font-bold' 
                        : 'text-slate-400 hover:text-slate-700'
                    }`}
                    title="Ocultar porcentajes de variación en la tabla"
                  >
                    Ocultar
                  </button>
                </div>
              )}

              {/* Botón de exportación adicional en barra de filtros */}
              <div className="ml-auto flex items-center">
                <TableExportButton 
                  getData={activeTab === 'subtotales' ? getLiquidacionesResumenExportData : getLiquidacionesConceptosExportData} 
                  label="Exportar" 
                  variant="compact" 
                />
              </div>
            </div>
          </div>

          {activeTab === 'subtotales' ? (
            /* ========================================================================= */
            /* PESTAÑA 1: NUEVA SUBSECCIÓN DE RESUMEN DE INGRESOS (SUBTOTALES)           */
            /* ========================================================================= */
            <div className="space-y-6 flex-1 flex flex-col">
              {/* Banner de Cliente Seleccionado (Filtro Dinámico Interactivo) */}
              {selectedSellerObj && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-blue-50 via-indigo-50/50 to-blue-50 border border-blue-200/90 px-4 py-3 rounded-xl text-xs text-blue-900 shadow-xs animate-in fade-in duration-200">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600"></span>
                </span>
                <span className="text-slate-600 font-medium">Filtrando por cliente seleccionado:</span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-extrabold text-xs shadow-xs">
                  {selectedSellerObj.name}
                </span>
                <span className="text-blue-700 text-[11px] hidden md:inline">
                  (El gráfico de barras y las 4 tarjetas de KPI muestran exclusivamente los datos de esta cuenta)
                </span>
              </div>
              <button
                onClick={() => setSelectedSellerId(null)}
                className="flex items-center gap-1.5 text-xs font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-100/70 px-3 py-1.5 rounded-lg border border-blue-200 transition-all cursor-pointer shadow-2xs self-start sm:self-auto"
              >
                ✕ Deseleccionar / Ver Cartera General
              </button>
            </div>
          )}

          {/* Cards KPI Ejecutivas (Dinamizadas según cliente o cartera general) */}
          {executiveKPIs && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Último Mes Real */}
              <div className={`p-4 rounded-xl border shadow-xs transition-all ${
                executiveKPIs.isSellerSelected ? 'bg-blue-50/40 border-blue-200' : 'bg-white border-slate-200'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                    Último Mes Real ({executiveKPIs.lastRealMonthName})
                  </span>
                  {executiveKPIs.isSellerSelected && (
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-700 uppercase">
                      Cuenta
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-xl font-extrabold text-slate-900">
                    {formatCurrency(executiveKPIs.lastRealSubtotal, executiveKPIs.currency)}
                  </span>
                  {executiveKPIs.momGrowth !== 0 && variationMode !== 'none' && (
                    <span className={`flex items-center text-xs font-bold ${
                      executiveKPIs.momGrowth >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}>
                      {executiveKPIs.momGrowth >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                      {Math.abs(executiveKPIs.momGrowth).toFixed(1)}% {
                        variationMode === 'diaria' ? 'Diario' : 
                        variationMode === 'anual' ? 'YoY' : 'MoM'
                      }
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 mt-1 block truncate">
                  {executiveKPIs.isSellerSelected 
                    ? `Honorario facturado a ${executiveKPIs.sellerName}`
                    : 'Ingreso de servicio efectivamente facturado'
                  }
                </span>
              </div>

              {/* Card 2: Forecast Proyectado */}
              <div className="bg-gradient-to-br from-orange-50/80 to-white p-4 rounded-xl border border-orange-200/80 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-orange-950 uppercase tracking-wider block">
                    Forecast {executiveKPIs.firstProjMonthName}
                  </span>
                  <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-orange-100 text-[#ff5100]">
                    PROYECTADO
                  </span>
                </div>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-xl font-black text-orange-900">
                    {formatCurrency(executiveKPIs.firstProjSubtotal, executiveKPIs.currency)}
                  </span>
                </div>
                <span className="text-[10px] text-orange-800 mt-1 block truncate">
                  {executiveKPIs.isSellerSelected 
                    ? `Proyección estimada para ${executiveKPIs.sellerName}`
                    : 'Estimado en base a ritmo diario y REM'
                  }
                </span>
              </div>

              {/* Card 3: Promedio Mensual Real */}
              <div className={`p-4 rounded-xl border shadow-xs transition-all ${
                executiveKPIs.isSellerSelected ? 'bg-blue-50/40 border-blue-200' : 'bg-white border-slate-200'
              }`}>
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                  Promedio Mensual Real (YTD)
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-xl font-extrabold text-blue-900">
                    {formatCurrency(executiveKPIs.avgReal, executiveKPIs.currency)}
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 mt-1 block truncate">
                  {executiveKPIs.isSellerSelected 
                    ? `Media mensual de ${executiveKPIs.sellerName}`
                    : 'Media de ingreso mensual cerrado'
                  }
                </span>
              </div>

              {/* Card 4: Dinámica (Total del Cliente o Clientes Activos) */}
              <div className={`p-4 rounded-xl border shadow-xs transition-all ${
                executiveKPIs.isSellerSelected ? 'bg-indigo-50/40 border-indigo-200' : 'bg-white border-slate-200'
              }`}>
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                  {executiveKPIs.isSellerSelected 
                    ? 'Total Acumulado en el Período'
                    : `Cuentas Activas (${groupedData[selectedCountry]?.country.name})`
                  }
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-xl font-extrabold text-slate-800">
                    {executiveKPIs.isSellerSelected
                      ? formatCurrency(executiveKPIs.sellerTotalAccumulated, executiveKPIs.currency)
                      : `${executiveKPIs.activeClientsCount} Clientes`
                    }
                  </span>
                </div>
                <span className="text-[10px] text-slate-400 mt-1 block truncate">
                  {executiveKPIs.isSellerSelected 
                    ? `Suma total de honorarios de ${executiveKPIs.sellerName}`
                    : 'Generando honorarios en el mercado'
                  }
                </span>
              </div>
            </div>
          )}

          {/* Tabla de Clientes con Meses, Subtotales y Totales */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex-1 flex flex-col">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    Matriz de Ingresos Netos por Cliente (Subtotales en {
                      selectedCountry === 'ALL'
                        ? (currencyView === 'ORIGINAL' ? 'Moneda Origen de cada cuenta' : `${currencyView} Unificado`)
                        : (currencyView === 'ORIGINAL' ? groupedData[selectedCountry]?.country.currency : currencyView)
                    })
                    {selectedSellerObj && (
                      <span className="text-xs font-normal text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                        Filtrando por {selectedSellerObj.name}
                      </span>
                    )}
                  </h3>
                  {variationMode !== 'none' && (
                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                      Variación en celdas: <strong className="text-blue-600">
                        {variationMode === 'diaria' ? '% Diaria (Ritmo)' : variationMode === 'anual' ? '% Anual (YoY)' : '% Mensual (MoM)'}
                      </strong>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {selectedSellerObj 
                    ? `Fila resaltada. Haz clic en la fila o en el botón superior para volver a la vista general de la cartera.`
                    : `💡 Tip: Haz clic en cualquier cliente para filtrar dinámicamente el gráfico de barras y las tarjetas de arriba.`
                  }
                </p>
              </div>
              <div className="flex items-center gap-2.5 self-start sm:self-auto">
                <span className="text-xs text-slate-400 font-medium">
                  {selectedCountry === 'ALL'
                    ? `${Object.keys(groupedData['ALL']?.sellersMap || {}).length} cuentas en todos los mercados`
                    : `${Object.keys(groupedData[selectedCountry]?.sellersMap || {}).length} cuentas listadas`
                  }
                </span>
                <button
                  type="button"
                  onClick={() => setIsTableExpanded(!isTableExpanded)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer shadow-2xs ${
                    isTableExpanded 
                      ? 'bg-blue-50 border-blue-200 text-blue-700' 
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                  title={isTableExpanded ? "Volver a altura adaptativa estándar" : "Expandir tabla al alto máximo"}
                >
                  {isTableExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span className="hidden sm:inline">{isTableExpanded ? "Compactar" : "Maximizar"}</span>
                </button>
                <TableExportButton getData={getLiquidacionesResumenExportData} label="Exportar" variant="compact" />
              </div>
            </div>

            {/* Banner comercial exclusivo para Chile */}
            {selectedCountry === 'CL' && (
              <div className="mx-4 my-3 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-xl p-4 shadow-sm border border-blue-800/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-blue-800/60 rounded-xl flex items-center justify-center shadow-inner shrink-0">
                    <CountryFlag code="CL" size="lg" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-black tracking-wide text-white">Newsan Chile • Facturación Consolidada Multi-Canal</h4>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/30 text-blue-200 border border-blue-400/30">
                        6 Canales (Falabella, ML, Paris, Walmart, Ripley, Kitchen Center)
                      </span>
                    </div>
                    <p className="text-xs text-blue-200/90 mt-1 leading-relaxed max-w-3xl">
                      <strong>Criterio Comercial Contractual:</strong> Se suman las ventas brutas en Pesos Chilenos (CLP) de las 6 cuentas, se pasan a USD con el Tipo de Cambio oficial mensual y se cruza con la escala: si el 1% es menor a USD 4.000 se aplica el cargo mínimo garantizado de <strong>US$ 4.000</strong>; si da más, se cobra el 1%. Se factura y cobra en <strong>USD sin IVA</strong> (exportación de servicios a Chile).
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-5 bg-white/10 px-4 py-2.5 rounded-xl border border-white/10 backdrop-blur-xs shrink-0">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-blue-200 font-semibold block">Mínimo Mensual</span>
                    <span className="text-sm font-black text-white">US$ 4.000,00</span>
                  </div>
                  <div className="h-8 w-px bg-white/20"></div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-blue-200 font-semibold block">Moneda de Cobro</span>
                    <span className="text-sm font-black text-emerald-400">USD</span>
                  </div>
                </div>
              </div>
            )}

            <div className={`overflow-x-auto overflow-y-auto ${
              isTableExpanded 
                ? 'max-h-[calc(100vh-140px)] min-h-[850px]' 
                : 'max-h-[calc(100vh-210px)] min-h-[720px]'
            } flex-1 relative border-t border-slate-100 transition-all duration-200`}>
              <table className="w-full text-xs text-left text-slate-600 border-separate border-spacing-0">
                <thead className="text-[11px] text-slate-500 uppercase sticky top-0 z-20 shadow-[0_2px_4px_-1px_rgba(0,0,0,0.06)]">
                  <tr className="bg-slate-100">
                    <th scope="col" className="px-5 py-3.5 font-bold sticky left-0 top-0 bg-slate-100 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] min-w-[220px] border-r border-b border-slate-200">
                      Cliente / Seller
                    </th>
                    {filteredMonths.map(m => (
                      <th 
                        key={m.key} 
                        scope="col" 
                        className={`px-3 py-3 font-bold text-right min-w-[115px] border-l border-b border-slate-200 sticky top-0 z-20 ${
                          m.isProjected 
                            ? 'bg-orange-50/95 text-orange-950' 
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <div className="flex flex-col items-end">
                          <span className="leading-tight">{m.shortLabel}</span>
                          <span className={`text-[9px] font-medium tracking-tight ${m.isProjected ? 'text-[#ff5100]' : 'text-slate-400'}`}>
                            {m.isProjected ? 'PROYECTADO' : 'REAL'}
                          </span>
                        </div>
                      </th>
                    ))}
                    <th scope="col" className="px-5 py-3.5 font-bold text-right min-w-[130px] bg-slate-100 text-slate-800 border-l border-b border-slate-200 sticky top-0 z-20">
                      Total Acumulado
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {(() => {
                    // Helper para renderizar una fila de seller estándar
                    const renderSellerRow = (seller: any, countryCode: string) => {
                      const isRowSelected = selectedSellerId === seller.id;
                      const cCur = currencyView === 'ORIGINAL' 
                        ? (seller.moneda || groupedData[countryCode]?.country.currency || 'USD') 
                        : currencyView;

                      return (
                        <tr 
                          key={seller.id} 
                          onClick={() => setSelectedSellerId(prev => prev === seller.id ? null : seller.id)}
                          title={`Haz clic para ${isRowSelected ? 'deseleccionar' : 'ver gráfico y métricas exclusivas de'} ${seller.name}`}
                          className={`cursor-pointer transition-all ${
                            isRowSelected 
                              ? 'bg-blue-50/80 font-bold border-l-4 border-l-blue-600 shadow-xs' 
                              : 'hover:bg-blue-50/40 transition-colors'
                          }`}
                        >
                          <td className={`px-5 py-3 font-semibold sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] border-r whitespace-nowrap transition-colors ${
                            isRowSelected 
                              ? 'bg-blue-50 text-blue-950 border-blue-200' 
                              : 'bg-white hover:bg-slate-50 text-slate-900 border-slate-100'
                          }`}>
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={`w-2.5 h-2.5 rounded-full transition-all ${
                                  seller.isBaja
                                    ? 'bg-rose-500'
                                    : isRowSelected 
                                    ? 'bg-blue-600 ring-4 ring-blue-200 scale-110' 
                                    : 'bg-blue-400 group-hover:bg-blue-600'
                                }`}></span>
                                <span className={`truncate max-w-[180px] ${seller.isBaja ? 'text-slate-500 line-through decoration-slate-300' : ''}`}>{seller.name}</span>
                                {seller.isBaja && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300">
                                    BAJA
                                  </span>
                                )}
                              </div>
                              {isRowSelected && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-blue-600 text-white tracking-wider">
                                  ACTIVO
                                </span>
                              )}
                            </div>
                          </td>

                          {filteredMonths.map(m => {
                            const monthData = seller.months[m.key];
                            const val = monthData?.subtotal || 0;
                            const isProj = m.isProjected;

                            const { compVal, compKey } = getComparisonData(m.key, variationMode, seller.months, monthsList);
                            const variation = calculateVariation(
                              val,
                              compVal,
                              m.key,
                              compKey,
                              variationMode
                            );

                            return (
                              <td 
                                key={m.key} 
                                className={`px-3 py-2 text-right whitespace-nowrap border-l ${
                                  isRowSelected
                                    ? isProj
                                      ? 'bg-orange-100/50 text-orange-950 border-orange-200/80 font-bold'
                                      : 'bg-blue-50/80 text-blue-950 border-blue-150 font-bold'
                                    : isProj 
                                      ? 'bg-orange-50/30 text-orange-950 border-orange-100 font-medium' 
                                      : 'border-slate-100 text-slate-800'
                                }`}
                              >
                                <div className="flex flex-col items-end justify-center">
                                  <span className="leading-tight">
                                    {val > 0 ? formatCurrency(val, cCur) : '-'}
                                  </span>
                                  {variationMode !== 'none' && variation !== null && (
                                    <span 
                                      className={`text-[9.5px] font-bold leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                        variation >= 0 ? 'text-emerald-600' : 'text-rose-600'
                                      }`}
                                      title={`Variación ${
                                        variationMode === 'diaria' ? 'diaria ponderada' : 
                                        variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                        'mensual MoM'
                                      }: ${(variation * 100).toFixed(1)}%`}
                                    >
                                      <span>{variation >= 0 ? '▲' : '▼'}</span>
                                      <span>{Math.abs(variation * 100).toFixed(1)}%</span>
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}

                          {/* Total Acumulado del Seller */}
                          <td className={`px-5 py-3 text-right font-bold border-l whitespace-nowrap ${
                            isRowSelected 
                              ? 'bg-blue-100/80 text-blue-950 border-blue-250 font-black' 
                              : 'text-slate-900 bg-slate-50/50 border-slate-200'
                          }`}>
                            {formatCurrency(seller.totalRow, cCur)}
                          </td>
                        </tr>
                      );
                    };

                    // Helper para renderizar el bloque de Chile (Newsan 6 canales + otros)
                    const renderChileBlock = (clSellersMap: Record<string, any>) => {
                      const allCLSellers = Object.values(clSellersMap)
                        .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()));
                      
                      const newsanCLSellers = allCLSellers.filter(s => s.name.toLowerCase().includes('newsan'));
                      const otherCLSellers = allCLSellers.filter(s => !s.name.toLowerCase().includes('newsan'));

                      const newsanMonthlyTotals: Record<string, number> = {};
                      newsanCLSellers.forEach(s => {
                        Object.keys(s.months).forEach(mKey => {
                          newsanMonthlyTotals[mKey] = (newsanMonthlyTotals[mKey] || 0) + (s.months[mKey]?.subtotal || 0);
                        });
                      });
                      const newsanGrandTotal = filteredMonths.reduce((sum, m) => sum + (newsanMonthlyTotals[m.key] || 0), 0);
                      const clCur = currencyView === 'ORIGINAL' ? 'USD' : currencyView;

                      return (
                        <Fragment key="chile-content-block">
                          {newsanCLSellers.length > 0 && (
                            <tr 
                              className="bg-blue-50/70 hover:bg-blue-100/60 font-bold transition-all border-b-2 border-blue-200 cursor-pointer"
                              onClick={() => setNewsanChileExpanded(prev => !prev)}
                              title="Haz clic para colapsar o expandir el desglose por canal de Newsan Chile"
                            >
                              <td className="px-5 py-3 font-extrabold sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] border-r bg-blue-50 text-blue-950 border-blue-200 whitespace-nowrap">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    {newsanChileExpanded ? (
                                      <ChevronDown className="w-4 h-4 text-blue-700 transition-transform" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-blue-700 transition-transform" />
                                    )}
                                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                                    <span className="font-extrabold text-blue-950">Newsan Chile (Consolidado 6 Canales)</span>
                                  </div>
                                  <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-blue-600 text-white">
                                    OFICIAL • {currencyView === 'ARS' ? formatShortCurrency(newsanMonthlyTotals[filteredMonths[0]?.key] || 0, 'ARS') + '/mes' : 'US$ 4.000/mes'}
                                  </span>
                                </div>
                              </td>

                              {filteredMonths.map(m => {
                                const val = newsanMonthlyTotals[m.key] || 0;
                                const isProj = m.isProjected;

                                const { compVal, compKey } = getComparisonData(m.key, variationMode, newsanMonthlyTotals, monthsList);
                                const variation = calculateVariation(
                                  val,
                                  compVal,
                                  m.key,
                                  compKey,
                                  variationMode
                                );

                                return (
                                  <td 
                                    key={m.key} 
                                    className={`px-3 py-2 text-right whitespace-nowrap border-l font-bold ${
                                      isProj ? 'bg-orange-50/60 text-orange-950 border-orange-200' : 'bg-blue-50/40 text-blue-950 border-blue-150'
                                    }`}
                                  >
                                    <div className="flex flex-col items-end justify-center">
                                      <span className="leading-tight">
                                        {val > 0 ? formatCurrency(val, clCur) : '-'}
                                      </span>
                                      {variationMode !== 'none' && variation !== null && (
                                        <span 
                                          className={`text-[9px] font-bold leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                            variation >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                          }`}
                                          title={`Variación ${
                                            variationMode === 'diaria' ? 'diaria ponderada' : 
                                            variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                            'mensual MoM'
                                          }: ${(variation * 100).toFixed(1)}%`}
                                        >
                                          <span>{variation >= 0 ? '▲' : '▼'}</span>
                                          <span>{Math.abs(variation * 100).toFixed(1)}%</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                );
                              })}

                              <td className="px-5 py-3 text-right font-black border-l whitespace-nowrap text-blue-950 bg-blue-100/60 border-blue-200">
                                {formatCurrency(newsanGrandTotal, clCur)}
                              </td>
                            </tr>
                          )}

                          {/* SUB-FILAS INDIVIDUALES DE CANALES NEWSAN CHILE (SI EXPANDIDO) */}
                          {newsanChileExpanded && newsanCLSellers
                            .sort((a, b) => b.totalRow - a.totalRow)
                            .map(seller => {
                              const isRowSelected = selectedSellerId === seller.id;
                              return (
                                <tr 
                                  key={seller.id}
                                  onClick={() => setSelectedSellerId(prev => prev === seller.id ? null : seller.id)}
                                  className={`cursor-pointer transition-all ${
                                    isRowSelected 
                                      ? 'bg-blue-50/90 font-bold border-l-4 border-l-blue-600 shadow-xs' 
                                      : 'hover:bg-slate-50/80 transition-colors'
                                  }`}
                                >
                                  <td className={`px-5 py-2 font-medium sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] border-r whitespace-nowrap pl-9 transition-colors ${
                                    isRowSelected ? 'bg-blue-50 text-blue-950 border-blue-200 font-bold' : 'bg-white text-slate-700 border-slate-100'
                                  }`}>
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                        <span className="truncate max-w-[190px]">{seller.name}</span>
                                      </div>
                                      <span className="text-[9px] text-slate-400 font-normal">Prorrateo</span>
                                    </div>
                                  </td>

                                  {filteredMonths.map(m => {
                                    const val = seller.months[m.key]?.subtotal || 0;
                                    return (
                                      <td key={m.key} className="px-3 py-2 text-right whitespace-nowrap border-l border-slate-100 text-slate-700 font-mono text-[11px]">
                                        {val > 0 ? formatCurrency(val, clCur) : '-'}
                                      </td>
                                    );
                                  })}

                                  <td className="px-5 py-2 text-right font-semibold border-l whitespace-nowrap text-slate-800 bg-slate-50/40 border-slate-200 font-mono text-[11px]">
                                    {formatCurrency(seller.totalRow, clCur)}
                                  </td>
                                </tr>
                              );
                            })}

                          {/* OTROS SELLERS DE CHILE (EJ. TRADEMEDICAL) */}
                          {otherCLSellers.map(seller => renderSellerRow(seller, 'CL'))}
                        </Fragment>
                      );
                    };

                    // Helper para renderizar el bloque de Colombia (Evacol 3 canales consolidado + otros)
                    const renderColombiaBlock = (coSellersMap: Record<string, any>) => {
                      const allCOSellers = Object.values(coSellersMap)
                        .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()));
                      
                      const evacolSellers = allCOSellers.filter(s => s.name.toLowerCase().includes('evacol') && !s.name.includes('USA'));
                      const otherCOSellers = allCOSellers.filter(s => !s.name.toLowerCase().includes('evacol') || s.name.includes('USA'));

                      const evacolMonthlyTotals: Record<string, number> = {};
                      evacolSellers.forEach(s => {
                        Object.keys(s.months).forEach(mKey => {
                          evacolMonthlyTotals[mKey] = (evacolMonthlyTotals[mKey] || 0) + (s.months[mKey]?.subtotal || 0);
                        });
                      });
                      const evacolGrandTotal = filteredMonths.reduce((sum, m) => sum + (evacolMonthlyTotals[m.key] || 0), 0);
                      const coCur = currencyView === 'ORIGINAL' ? 'COP' : currencyView;

                      return (
                        <Fragment key="colombia-content-block">
                          {evacolSellers.length > 0 && (
                            <tr 
                              className="bg-amber-50/70 hover:bg-amber-100/60 font-bold transition-all border-b-2 border-amber-200 cursor-pointer"
                              onClick={() => setEvacolExpanded(prev => !prev)}
                              title="Haz clic para colapsar o expandir el desglose por canal de Evacol Colombia"
                            >
                              <td className="px-5 py-3 font-extrabold sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] border-r bg-amber-50 text-amber-950 border-amber-200 whitespace-nowrap">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    {evacolExpanded ? (
                                      <ChevronDown className="w-4 h-4 text-amber-700 transition-transform" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-amber-700 transition-transform" />
                                    )}
                                    <span className="w-2.5 h-2.5 rounded-full bg-amber-600"></span>
                                    <span className="font-extrabold text-amber-950">Evacol Colombia (Consolidado 3 Marketplaces)</span>
                                  </div>
                                  <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-600 text-white">
                                    OFICIAL • {currencyView === 'USD' ? 'US$ 3.000/mes' : 'COP $ 9.548.970/mes'}
                                  </span>
                                </div>
                              </td>

                              {filteredMonths.map(m => {
                                const val = evacolMonthlyTotals[m.key] || 0;
                                const isProj = m.isProjected;

                                const { compVal, compKey } = getComparisonData(m.key, variationMode, evacolMonthlyTotals, monthsList);
                                const variation = calculateVariation(
                                  val,
                                  compVal,
                                  m.key,
                                  compKey,
                                  variationMode
                                );

                                return (
                                  <td 
                                    key={m.key} 
                                    className={`px-3 py-2 text-right whitespace-nowrap border-l font-bold ${
                                      isProj ? 'bg-orange-50/60 text-orange-950 border-orange-200' : 'bg-amber-50/40 text-amber-950 border-amber-150'
                                    }`}
                                  >
                                    <div className="flex flex-col items-end justify-center">
                                      <span className="leading-tight">
                                        {val > 0 ? formatCurrency(val, coCur) : '-'}
                                      </span>
                                      {variationMode !== 'none' && variation !== null && (
                                        <span 
                                          className={`text-[9px] font-bold leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                            variation >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                          }`}
                                          title={`Variación ${
                                            variationMode === 'diaria' ? 'diaria ponderada' : 
                                            variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                            'mensual MoM'
                                          }: ${(variation * 100).toFixed(1)}%`}
                                        >
                                          <span>{variation >= 0 ? '▲' : '▼'}</span>
                                          <span>{Math.abs(variation * 100).toFixed(1)}%</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                );
                              })}

                              <td className="px-5 py-3 text-right font-black border-l whitespace-nowrap text-amber-950 bg-amber-100/60 border-amber-200">
                                {formatCurrency(evacolGrandTotal, coCur)}
                              </td>
                            </tr>
                          )}

                          {/* SUB-FILAS INDIVIDUALES DE EVACON COLOMBIA (SI EXPANDIDO) */}
                          {evacolExpanded && evacolSellers
                            .sort((a, b) => b.totalRow - a.totalRow)
                            .map(seller => {
                              const isRowSelected = selectedSellerId === seller.id;
                              return (
                                <tr 
                                  key={seller.id}
                                  onClick={() => setSelectedSellerId(prev => prev === seller.id ? null : seller.id)}
                                  className={`cursor-pointer transition-all ${
                                    isRowSelected 
                                      ? 'bg-amber-50/90 font-bold border-l-4 border-l-amber-600 shadow-xs' 
                                      : 'hover:bg-slate-50/80 transition-colors'
                                  }`}
                                >
                                  <td className={`px-5 py-2 font-medium sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] border-r whitespace-nowrap pl-9 transition-colors ${
                                    isRowSelected ? 'bg-amber-50 text-amber-950 border-amber-200 font-bold' : 'bg-white text-slate-700 border-slate-100'
                                  }`}>
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                                        <span className="truncate max-w-[190px]">{seller.name}</span>
                                      </div>
                                      <span className="text-[9px] text-slate-400 font-normal">Canal</span>
                                    </div>
                                  </td>

                                  {filteredMonths.map(m => {
                                    const val = seller.months[m.key]?.subtotal || 0;
                                    return (
                                      <td key={m.key} className="px-3 py-2 text-right whitespace-nowrap border-l border-slate-100 text-slate-700 font-mono text-[11px]">
                                        {val > 0 ? formatCurrency(val, coCur) : '-'}
                                      </td>
                                    );
                                  })}

                                  <td className="px-5 py-2 text-right font-semibold border-l whitespace-nowrap text-slate-800 bg-slate-50/40 border-slate-200 font-mono text-[11px]">
                                    {formatCurrency(seller.totalRow, coCur)}
                                  </td>
                                </tr>
                              );
                            })}

                          {/* OTROS SELLERS DE COLOMBIA (NATURA, DISUIZA, FORMEX) */}
                          {otherCOSellers.map(seller => renderSellerRow(seller, 'CO'))}
                        </Fragment>
                      );
                    };

                    // CASO 1: SELECCIONADO "ALL" (TODOS LOS MERCADOS SEGMENTADOS POR PAÍS)
                    if (selectedCountry === 'ALL') {
                      const countryOrder = ['AR', 'CL', 'CO', 'MX', 'US'];
                      const activeCountries = countryOrder.filter(code => !!groupedData[code]);

                      return (
                        <>
                          {activeCountries.map(cCode => {
                            const cGroup = groupedData[cCode];
                            const isCollapsed = !!collapsedCountries[cCode];
                            const sellersList = Object.values(cGroup.sellersMap)
                              .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
                              .sort((a, b) => a.name.localeCompare(b.name));

                            if (searchTerm.trim() && sellersList.length === 0) return null;

                            const cCur = currencyView === 'ORIGINAL' ? cGroup.country.currency : currencyView;

                            return (
                              <Fragment key={`country-group-${cCode}`}>
                                {/* Encabezado de País (Colapsable con Totales) */}
                                <tr 
                                  onClick={() => toggleCountryCollapse(cCode)}
                                  className="bg-slate-100/95 hover:bg-slate-200/90 cursor-pointer transition-colors border-y-2 border-slate-200/90 select-none"
                                  title="Haz clic para colapsar o expandir las cuentas de este mercado"
                                >
                                  <td className="px-5 py-3 sticky left-0 bg-slate-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] border-r border-slate-200 font-bold text-slate-900 whitespace-nowrap">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        {isCollapsed ? <ChevronRight size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
                                        <CountryFlag code={cCode} size="md" />
                                        <span className="text-xs font-black text-slate-900 tracking-tight uppercase">
                                          {cGroup.country.name}
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                                          {sellersList.length} {sellersList.length === 1 ? 'cuenta' : 'cuentas'}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                                        {cCur}
                                      </span>
                                    </div>
                                  </td>

                                  {filteredMonths.map(m => {
                                    const subtotalVal = cGroup.monthlyTotals[m.key] || 0;
                                    const { compVal, compKey } = getComparisonData(m.key, variationMode, cGroup.monthlyTotals, monthsList);
                                    const varCountry = calculateVariation(subtotalVal, compVal, m.key, compKey, variationMode);

                                    return (
                                      <td key={m.key} className="px-3 py-2 text-right font-extrabold text-slate-900 border-l border-slate-200 whitespace-nowrap bg-slate-100/70">
                                        <div className="flex flex-col items-end justify-center">
                                          <span className="leading-tight text-xs font-black">
                                            {subtotalVal > 0 ? formatCurrency(subtotalVal, cCur) : '-'}
                                          </span>
                                          {variationMode !== 'none' && varCountry !== null && (
                                            <span 
                                              className={`text-[9px] font-bold leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                                varCountry >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                              }`}
                                              title={`Variación ${
                                                variationMode === 'diaria' ? 'diaria ponderada' : 
                                                variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                                'mensual MoM'
                                              }: ${(varCountry * 100).toFixed(1)}%`}
                                            >
                                              <span>{varCountry >= 0 ? '▲' : '▼'}</span>
                                              <span>{Math.abs(varCountry * 100).toFixed(1)}%</span>
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                    );
                                  })}

                                  <td className="px-5 py-3 text-right font-black border-l whitespace-nowrap text-slate-900 bg-slate-200/70 border-slate-300">
                                    {formatCurrency(cGroup.grandTotal, cCur)}
                                  </td>
                                </tr>

                                {/* Cuentas del País (si no está colapsado) */}
                                {!isCollapsed && (
                                  cCode === 'CL' 
                                    ? renderChileBlock(cGroup.sellersMap)
                                    : cCode === 'CO'
                                      ? renderColombiaBlock(cGroup.sellersMap)
                                      : sellersList.map(seller => renderSellerRow(seller, cCode))
                                )}
                              </Fragment>
                            );
                          })}

                          {/* FILA DE TOTAL GLOBAL CONSOLIDADO */}
                          <tr className="bg-blue-50/95 border-t-2 border-b-2 border-blue-300 text-blue-950 font-black sticky bottom-0 z-20 shadow-xs">
                            <td className="px-5 py-3.5 sticky left-0 bg-blue-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-blue-200 whitespace-nowrap">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Globe size={16} className="text-blue-700" />
                                  <span className="text-xs uppercase tracking-wider font-black text-blue-950">
                                    TOTAL GLOBAL CONSOLIDADO ({groupedData['ALL']?.country.currency})
                                  </span>
                                </div>
                                {currencyView === 'ORIGINAL' && (
                                  <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-blue-200/80 text-blue-800">
                                    Unificado en USD
                                  </span>
                                )}
                              </div>
                            </td>

                            {filteredMonths.map(m => {
                              const totalMonth = groupedData['ALL']?.monthlyTotals[m.key] || 0;
                              const { compVal, compKey } = getComparisonData(m.key, variationMode, groupedData['ALL']?.monthlyTotals, monthsList);
                              const varGlobal = calculateVariation(totalMonth, compVal, m.key, compKey, variationMode);
                              const globalCur = groupedData['ALL']?.country.currency || 'USD';

                              return (
                                <td key={m.key} className="px-3 py-2.5 text-right font-black border-l border-blue-200 whitespace-nowrap bg-blue-50">
                                  <div className="flex flex-col items-end justify-center">
                                    <span className="leading-tight text-blue-950 font-black">
                                      {formatCurrency(totalMonth, globalCur)}
                                    </span>
                                    {variationMode !== 'none' && varGlobal !== null && (
                                      <span 
                                        className={`text-[9.5px] font-black leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                          varGlobal >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                        title={`Variación global ${
                                          variationMode === 'diaria' ? 'diaria ponderada' : 
                                          variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                          'mensual MoM'
                                        }: ${(varGlobal * 100).toFixed(1)}%`}
                                      >
                                        <span>{varGlobal >= 0 ? '▲' : '▼'}</span>
                                        <span>{Math.abs(varGlobal * 100).toFixed(1)}%</span>
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            })}

                            <td className="px-5 py-3.5 text-right font-black text-sm bg-blue-100 text-blue-950 border-l border-blue-300 whitespace-nowrap">
                              {formatCurrency(groupedData['ALL']?.grandTotal || 0, groupedData['ALL']?.country.currency || 'USD')}
                            </td>
                          </tr>
                        </>
                      );
                    }

                    // CASO 2: SELECCIONADO UN PAÍS ESPECÍFICO (AR, CL, CO, MX, US)
                    const activeGroup = groupedData[selectedCountry];
                    const activeCur = currencyView === 'ORIGINAL' ? activeGroup?.country.currency : currencyView;

                    return (
                      <>
                        {selectedCountry === 'CL' ? (
                          renderChileBlock(activeGroup?.sellersMap || {})
                        ) : selectedCountry === 'CO' ? (
                          renderColombiaBlock(activeGroup?.sellersMap || {})
                        ) : (
                          Object.values(activeGroup?.sellersMap || {})
                            .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
                            .sort((a, b) => a.name.localeCompare(b.name))
                            .map(seller => renderSellerRow(seller, selectedCountry))
                        )}

                        {/* Fila de SUBTOTAL DEL PAÍS */}
                        <tr className="bg-blue-50/90 border-t-2 border-b-2 border-blue-200 text-blue-950 font-bold sticky bottom-0 z-20 shadow-xs">
                          <td className="px-5 py-3.5 sticky left-0 bg-blue-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-blue-200 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <CountryFlag code={selectedCountry} size="sm" />
                              <span className="text-xs uppercase tracking-wider font-extrabold">
                                Subtotal {activeGroup?.country.name} ({activeCur})
                              </span>
                            </div>
                          </td>

                          {filteredMonths.map(m => {
                            const totalMonth = activeGroup?.monthlyTotals[m.key] || 0;
                            const { compVal, compKey } = getComparisonData(m.key, variationMode, activeGroup?.monthlyTotals, monthsList);
                            const subtotalVariation = calculateVariation(
                              totalMonth,
                              compVal,
                              m.key,
                              compKey,
                              variationMode
                            );

                            return (
                              <td 
                                key={m.key} 
                                className="px-3 py-2.5 text-right font-black border-l border-blue-200 whitespace-nowrap"
                              >
                                <div className="flex flex-col items-end justify-center">
                                  <span className="leading-tight">
                                    {formatCurrency(totalMonth, activeCur)}
                                  </span>
                                  {variationMode !== 'none' && subtotalVariation !== null && (
                                    <span 
                                      className={`text-[9.5px] font-black leading-none mt-0.5 inline-flex items-center gap-0.5 ${
                                        subtotalVariation >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                      }`}
                                      title={`Variación subtotal ${
                                        variationMode === 'diaria' ? 'diaria ponderada' : 
                                        variationMode === 'anual' ? `interanual YoY vs. ${compKey}` : 
                                        'mensual MoM'
                                      }: ${(subtotalVariation * 100).toFixed(1)}%`}
                                    >
                                      <span>{subtotalVariation >= 0 ? '▲' : '▼'}</span>
                                      <span>{Math.abs(subtotalVariation * 100).toFixed(1)}%</span>
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}

                          <td className="px-5 py-3.5 text-right font-black text-sm bg-blue-100/90 text-blue-950 border-l border-blue-300 whitespace-nowrap">
                            {formatCurrency(activeGroup?.grandTotal || 0, activeCur)}
                          </td>
                        </tr>
                      </>
                    );
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          {/* Gráfico de Barras: Evolución del Subtotal Mes a Mes (Ubicado debajo de la Matriz) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <BarChart3 size={18} className="text-[#4981fb]" />
                  {executiveKPIs?.isSellerSelected ? (
                    <span>
                      Evolución Mensual de Ingresos — <span className="text-blue-600 font-extrabold">{executiveKPIs.sellerName}</span> ({executiveKPIs.currency})
                    </span>
                  ) : selectedCountry === 'ALL' ? (
                    <span>
                      Evolución Mensual de Ingresos Reply — <span className="text-blue-600 font-extrabold">Latam Consolidado</span> ({executiveKPIs?.currency})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2 flex-wrap">
                      <span>Evolución Mensual de Ingresos Reply (Subtotal Neto) —</span>
                      <CountryFlag code={selectedCountry} size="sm" />
                      <span>{groupedData[selectedCountry]?.country.name} ({executiveKPIs?.currency})</span>
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  {executiveKPIs?.isSellerSelected 
                    ? `Curva de honorarios netos históricos y proyectados exclusivos para la cuenta ${executiveKPIs.sellerName}`
                    : 'Comparativa de facturación real cerrada vs. meses proyectados futuros de la cartera'
                  }
                </p>
              </div>

              {/* Leyenda Gráfico */}
              <div className="flex items-center gap-4 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#4981fb]"></span>
                  <span className="text-slate-600 font-medium">Real (Cerrado)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#ff5100]"></span>
                  <span className="text-orange-700 font-medium">Proyectado (Forecast)</span>
                </div>
              </div>
            </div>

            <div className="w-full h-64 pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis 
                    dataKey="label" 
                    tick={{ fontSize: 11, fill: '#64748b' }} 
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 10, fill: '#64748b' }} 
                    tickFormatter={(val) => formatShortCurrency(val, executiveKPIs?.currency)}
                    axisLine={false}
                    tickLine={false}
                    width={55}
                  />
                  <Tooltip content={<CustomBarTooltip />} />
                  <Bar dataKey="subtotal" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={entry.isProjected ? '#ff5100' : '#4981fb'} 
                        fillOpacity={entry.isProjected ? 0.9 : 1}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
            /* ========================================================================= */
            /* PESTAÑA 2: DETALLE COMPLETO POR CONCEPTO (VISTA DETALLADA ORIGINAL)       */
            /* ========================================================================= */
            <div className="space-y-4 flex-1 flex flex-col">
              {/* Banner comercial exclusivo para Chile en Vista Detallada */}
              {selectedCountry === 'CL' && (
                <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-xl p-4 shadow-sm border border-blue-800/60 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-blue-800/60 rounded-xl flex items-center justify-center shadow-inner shrink-0">
                      <CountryFlag code="CL" size="lg" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-black tracking-wide text-white">Newsan Chile • Facturación Consolidada Multi-Canal</h4>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/30 text-blue-200 border border-blue-400/30">
                          6 Canales (Falabella, ML, Paris, Walmart, Ripley, Kitchen Center)
                        </span>
                      </div>
                      <p className="text-xs text-blue-200/90 mt-1 leading-relaxed max-w-3xl">
                        <strong>Criterio Comercial Contractual:</strong> Se suman las ventas brutas en Pesos Chilenos (CLP) de las 6 cuentas, se pasan a USD con el Tipo de Cambio oficial mensual y se cruza con la escala: si el 1% es menor a USD 4.000 se aplica el cargo mínimo garantizado de <strong>US$ 4.000</strong>; si da más, se cobra el 1%. Se factura y cobra en <strong>USD sin IVA</strong> (exportación de servicios a Chile).
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-5 bg-white/10 px-4 py-2.5 rounded-xl border border-white/10 backdrop-blur-xs shrink-0">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-blue-200 font-semibold block">Mínimo Mensual</span>
                      <span className="text-sm font-black text-white">US$ 4.000,00</span>
                    </div>
                    <div className="h-8 w-px bg-white/20"></div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-blue-200 font-semibold block">Moneda de Cobro</span>
                      <span className="text-sm font-black text-emerald-400">USD</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex-1 flex flex-col">
                <div className="p-4 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <CountryFlag code={selectedCountry} size="sm" />
                      <span>Desglose Detallado por Cliente — {groupedData[selectedCountry]?.country.name} ({groupedData[selectedCountry]?.country.currency})</span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      Matriz vertical granular por cuenta para validación tributaria y contable
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
                    {/* Selector de Sub-vista: Histórico vs Mensual Cards */}
                    <div className="flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setConceptSubView('historico')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          conceptSubView === 'historico'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <Table size={13} />
                        <span>Histórico Completo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConceptSubView('cards')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          conceptSubView === 'cards'
                            ? 'bg-[#ff5100] text-white shadow-2xs'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <LayoutGrid size={13} />
                        <span>Vista Mensual (Cards)</span>
                      </button>
                    </div>

                    {/* Selector Desplegable de Mes (cuando está en Vista Cards) */}
                    {conceptSubView === 'cards' && (
                      <div className="flex items-center gap-1.5 bg-orange-50/90 border border-orange-200 px-2.5 py-1 rounded-lg">
                        <Calendar size={13} className="text-[#ff5100]" />
                        <span className="text-xs font-bold text-orange-950">Mes:</span>
                        <select
                          value={activeCardMonthKey}
                          onChange={(e) => setSelectedCardMonth(e.target.value)}
                          className="text-xs font-bold bg-white border border-orange-300 rounded-md px-2 py-0.5 text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-orange-500 cursor-pointer shadow-2xs"
                        >
                          {monthsList.map(m => (
                            <option key={m.key} value={m.key}>
                              {m.label} {m.isProjected ? '(Proyectado)' : '(Real)'}
                            </option>
                          ))}
                        </select>
                        {prevRealMonthKey && (
                          <span className="text-[10px] text-orange-800 font-semibold hidden 2xl:inline">
                            vs. {monthsList.find(x => x.key === prevRealMonthKey)?.shortLabel || prevRealMonthKey} (anterior real)
                          </span>
                        )}
                      </div>
                    )}

                    <span className="text-xs text-slate-400 font-medium hidden sm:inline">
                      {allSellers.length} cuentas
                    </span>

                    {conceptSubView === 'historico' && (
                      <button
                        type="button"
                        onClick={() => setIsTableExpanded(!isTableExpanded)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer shadow-2xs ${
                          isTableExpanded 
                            ? 'bg-blue-50 border-blue-200 text-blue-700' 
                            : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                        title={isTableExpanded ? "Volver a altura adaptativa estándar" : "Expandir tabla al alto máximo"}
                      >
                        {isTableExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                        <span className="hidden sm:inline">{isTableExpanded ? "Compactar" : "Maximizar"}</span>
                      </button>
                    )}

                    <TableExportButton getData={getLiquidacionesConceptosExportData} label="Exportar" variant="compact" />
                  </div>
                </div>

            {conceptSubView === 'historico' ? (
            <div className={`overflow-x-auto overflow-y-auto ${
              isTableExpanded 
                ? 'max-h-[calc(100vh-140px)] min-h-[900px]' 
                : 'max-h-[calc(100vh-210px)] min-h-[750px]'
            } flex-1 relative border-t border-slate-100 transition-all duration-200`}>
              <table className="w-full text-xs text-left text-slate-600 border-separate border-spacing-0">
                <thead className="text-[11px] text-slate-500 uppercase sticky top-0 z-20 shadow-[0_2px_4px_-1px_rgba(0,0,0,0.06)]">
                  <tr className="bg-slate-100">
                    <th scope="col" className="px-6 py-4 font-bold sticky left-0 top-0 bg-slate-100 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[280px] min-w-[280px] max-w-[280px] border-r border-b border-slate-200 text-slate-800">
                      Concepto
                    </th>
                    {filteredMonths.map(m => (
                      <th key={m.key} scope="col" className={`px-6 py-4 font-bold text-right min-w-[140px] uppercase border-l border-b border-slate-200 sticky top-0 z-10 ${m.isProjected ? 'bg-orange-50/95 text-orange-950' : 'bg-slate-100 text-slate-700'}`}>
                        <div className="flex flex-col items-end">
                          <span>{m.shortLabel}</span>
                          {m.isProjected && (
                            <span className="text-[9px] text-[#ff5100] font-medium lowercase">
                              (proyectado)
                            </span>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>

                {(() => {
                  let hasRenderedNewsan = false;
                  let hasRenderedNewsanChile = false;
                  let hasRenderedAxo = false;
                  let hasRenderedEvacol = false;
                  let hasRenderedNaturaMX = false;
                  let hasRenderedSodaStream = false;
                  const allSellers = Object.values(groupedData[selectedCountry]?.sellersMap || {})
                    .filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase()))
                    .sort((a, b) => a.name.localeCompare(b.name));

                  return allSellers.map((seller, sIdx) => {
                    const isNewsan = seller.name.toLowerCase().includes('newsan');
                    const isNewsanAR = isNewsan && (selectedCountry === 'AR' || seller.name.toLowerCase().includes('argentina') || seller.id === '256189964' || seller.id === '989595440');
                    const isNewsanCL = isNewsan && (selectedCountry === 'CL' || seller.name.toLowerCase().includes('chile'));
                    const isAxo = seller.name.toLowerCase().includes('axo') || seller.id === 'axo_ck' || seller.id === 'axo_th' || seller.id === '550082876' || seller.id === '765606810' || seller.id === '938333830' || seller.id === '998163061';
                    const isEvacol = seller.name.toLowerCase().includes('evacol');
                    const isEvacolCO = (isEvacol && !seller.name.includes('USA') && !seller.name.includes('México') && !seller.name.includes('Mexico')) || ['2219963574', '928666257', '928424062', '928424063'].includes(seller.id);
                    const isNaturaMX = (seller.name.toLowerCase().includes('natura') && (selectedCountry === 'MX' || seller.name.toLowerCase().includes('méxico') || seller.name.toLowerCase().includes('mexico') || seller.id === '2539005925' || seller.id === '2539005926'));

                    // =====================================================================
                    // A. BLOQUE MULTICANAL CONSOLIDADO NEWSAN CHILE (6 CUENTAS)
                    // =====================================================================
                    if (isNewsanCL) {
                      if (hasRenderedNewsanChile) return null;
                      hasRenderedNewsanChile = true;

                      const CHILE_CHANNELS = [
                        { id: '977559914', name: 'Newsan Falabella', platform: 'Falabella', color: 'bg-orange-500' },
                        { id: '942368053', name: 'Newsan Mercado Libre', platform: 'Mercado Libre', color: 'bg-yellow-500' },
                        { id: '978106559', name: 'Newsan Paris', platform: 'Paris (Cencosud)', color: 'bg-blue-500' },
                        { id: '919428720', name: 'Newsan Walmart', platform: 'Walmart / Lider', color: 'bg-sky-500' },
                        { id: '962651791', name: 'Newsan Ripley', platform: 'Ripley', color: 'bg-purple-500' },
                        { id: '936492429', name: 'Newsan Kitchen Center', platform: 'Kitchen Center', color: 'bg-emerald-500' },
                      ];

                      return (
                        <tbody key="newsan_chile_consolidado_group" className={`${sIdx > 0 ? 'border-t-8 border-slate-100' : ''}`}>
                          {/* 1. CABECERA GENERAL DE NEWSAN CHILE */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] font-black text-white border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
                                  <span className="text-xs uppercase tracking-wide font-black">Newsan Total (Chile)</span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs">
                                  Consolidado Oficial • 6 Canales
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100]">
                                Newsan Chile Total
                              </td>
                            ))}
                          </tr>

                          {/* 2. SECCIÓN VENTAS BRUTAS (GMV) POR CANAL EN CLP */}
                          <tr className="bg-slate-100/90 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              <div className="flex items-center justify-between">
                                <span>Facturación Bruta (GMV) por Canal — Pesos Chilenos (CLP)</span>
                                <span className="text-[9px] font-medium text-slate-500 lowercase">ventas brutas extraídas de canales</span>
                              </div>
                            </td>
                          </tr>

                          {CHILE_CHANNELS.map(ch => (
                            <tr key={ch.id} className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                              <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                                <div className="flex items-center gap-2">
                                  <span className={`w-1.5 h-1.5 rounded-full ${ch.color}`}></span>
                                  <span>{ch.name}</span>
                                </div>
                              </td>
                              {filteredMonths.map(m => {
                                const valCLP = newsanSubAccounts[ch.id]?.[m.key] || 0;
                                return (
                                  <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-mono text-[11px]">
                                    {valCLP > 0 ? `$ ${Math.round(valCLP).toLocaleString('es-CL')} CLP` : '-'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}

                          {/* Facturación Total en CLP */}
                          <tr className="bg-slate-50 hover:bg-slate-100/60 transition-colors border-b-2 border-slate-300 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-900 font-bold border-r border-slate-200">
                              Total Facturación Bruta (CLP)
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-slate-200 font-bold text-slate-900 font-mono text-[11px]">
                                  {totalCLP > 0 ? `$ ${Math.round(totalCLP).toLocaleString('es-CL')} CLP` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 3. SECCIÓN CONVERSIÓN A USD & TIPO DE CAMBIO */}
                          <tr className="bg-indigo-50/70 border-b border-indigo-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-indigo-950 sticky left-0 bg-indigo-50 z-10">
                              <div className="flex items-center justify-between">
                                <span>Conversión Multimoneda & Tipo de Cambio Oficial (CLP / USD)</span>
                                <span className="text-[9px] font-medium text-indigo-700 lowercase">cotización oficial mensual pactada</span>
                              </div>
                            </td>
                          </tr>

                          {/* Tipo de Cambio Oficial */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-indigo-900 font-semibold pl-9 border-r border-slate-100">
                              Tipo de Cambio Oficial (CLP / USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-indigo-900 font-mono text-[11px] font-bold">
                                  {tc.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Desglose por canal en USD */}
                          {CHILE_CHANNELS.map(ch => (
                            <tr key={`usd_${ch.id}`} className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                              <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                                <span>{ch.name} (USD)</span>
                              </td>
                              {filteredMonths.map(m => {
                                const valCLP = newsanSubAccounts[ch.id]?.[m.key] || 0;
                                const tc = getRateToUSD('CLP', m.key) || 950.0;
                                const valUSD = valCLP / tc;
                                const totalCLP = CHILE_CHANNELS.reduce((sum, c) => sum + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                                const totalUSD = totalCLP / tc;
                                const share = totalUSD > 0 ? (valUSD / totalUSD) * 100 : 0;
                                return (
                                  <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                    <div className="flex flex-col items-end">
                                      <span className="font-mono text-[11px]">{valUSD > 0 ? `US$ ${valUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}</span>
                                      {valUSD > 0 && <span className="text-[9px] text-slate-400">({share.toFixed(1)}%)</span>}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}

                          {/* Facturación Total en USD */}
                          <tr className="bg-indigo-50/40 hover:bg-indigo-50/60 transition-colors border-b-2 border-indigo-300 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-indigo-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-indigo-950 font-bold border-r border-indigo-200">
                              Facturación Total Consolidada (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              const totalUSD = totalCLP / tc;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-indigo-200 font-black text-indigo-950 font-mono text-[11px]">
                                  {totalUSD > 0 ? `US$ ${totalUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 4. SECCIÓN ESCALA COMERCIAL & FEE A COBRAR (USD) */}
                          <tr className="bg-emerald-50/80 border-b border-emerald-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-emerald-950 sticky left-0 bg-emerald-50 z-10">
                              <div className="flex items-center justify-between">
                                <span>Liquidación Comercial & Honorarios Reply (USD)</span>
                                <span className="text-[9px] font-medium text-emerald-700 lowercase">mínimo contractual US$ 4.000 o 1% s/ GMV en USD</span>
                              </div>
                            </td>
                          </tr>

                          {/* Cálculo 1% s/ GMV USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Cálculo Alícuota 1% s/ GMV en USD
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              const totalUSD = totalCLP / tc;
                              const fee1pct = totalUSD * 0.01;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-700">
                                  {totalUSD > 0 ? `US$ ${fee1pct.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Mínimo Contractual */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Mínimo Comercial Contractual
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-700">
                                US$ 4.000,00
                              </td>
                            ))}
                          </tr>

                          {/* Regla / Alícuota Aplicada */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-semibold pl-9 border-r border-slate-100">
                              Alícuota / Concepto Aplicado
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              const totalUSD = totalCLP / tc;
                              const fee1pct = totalUSD * 0.01;
                              const esMinimo = fee1pct < 4000.0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-bold text-[11px]">
                                  <span className={`px-2 py-0.5 rounded text-[10px] ${esMinimo ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-emerald-100 text-emerald-800 border border-emerald-300'}`}>
                                    {esMinimo ? 'MÍNIMO' : '1,00%'}
                                  </span>
                                </td>
                              );
                            })}
                          </tr>

                          {/* Desglose de Fee Prorrateado por Canal */}
                          <tr className="bg-slate-50/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[9.5px] uppercase tracking-wider text-slate-600 sticky left-0 bg-slate-100 z-10 pl-9">
                              Prorrateo de Fee por Canal (según % de ventas brutas)
                            </td>
                          </tr>

                          {CHILE_CHANNELS.map(ch => (
                            <tr key={`fee_${ch.id}`} className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                              <td className="px-6 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 text-xs pl-12 border-r border-slate-100">
                                <span>Fee {ch.name}</span>
                              </td>
                              {filteredMonths.map(m => {
                                const totalCLP = CHILE_CHANNELS.reduce((sum, c) => sum + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                                const tc = getRateToUSD('CLP', m.key) || 950.0;
                                const totalUSD = totalCLP / tc;
                                const feeConsolidado = Math.max(4000.0, totalUSD * 0.01);
                                const valCLP = newsanSubAccounts[ch.id]?.[m.key] || 0;
                                const valUSD = valCLP / tc;
                                const feeShare = totalUSD > 0 ? (valUSD / totalUSD) * feeConsolidado : 0;
                                return (
                                  <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-700">
                                    {feeShare > 0 ? `US$ ${feeShare.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}

                          {/* Subtotal Honorarios Reply */}
                          <tr className="bg-blue-100 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-blue-950 text-xs font-black border-r border-blue-200 border-t-2 border-b-2 border-slate-900">
                              Subtotal Honorarios Reply (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              const totalUSD = totalCLP / tc;
                              const feeConsolidado = Math.max(4000.0, totalUSD * 0.01);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-blue-200 font-black text-blue-950 font-mono text-[11px] border-t-2 border-b-2 border-slate-900 bg-blue-50/90">
                                  US$ {feeConsolidado.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* IVA Exportación (0%) */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-500 text-xs">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium border-r border-slate-100">
                              IVA (0% Exento - Exportación de Servicios a Chile)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-400">
                                US$ 0,00
                              </td>
                            ))}
                          </tr>

                          {/* Total Factura en USD */}
                          <tr className="bg-emerald-100/80 hover:bg-emerald-100 transition-colors font-black">
                            <td className="px-6 py-3.5 whitespace-nowrap sticky left-0 bg-emerald-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-emerald-950 font-black text-xs border-r border-emerald-200 border-b-2 border-slate-900">
                              Total Factura a Cobrar (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const totalCLP = CHILE_CHANNELS.reduce((sum, ch) => sum + (newsanSubAccounts[ch.id]?.[m.key] || 0), 0);
                              const tc = getRateToUSD('CLP', m.key) || 950.0;
                              const totalUSD = totalCLP / tc;
                              const feeConsolidado = Math.max(4000.0, totalUSD * 0.01);
                              return (
                                <td key={m.key} className="px-6 py-3.5 whitespace-nowrap text-right border-l border-emerald-300 font-black text-emerald-950 font-mono text-xs border-b-2 border-slate-900 bg-emerald-50/60">
                                  US$ {feeConsolidado.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // =====================================================================
                    // SODA STREAM ARGENTINA (CONSOLIDADO ML + WEB + BOTMAKER)
                    // =====================================================================
                    const isSodaStreamAccount = seller.id === '430009374' || seller.name.toLowerCase().includes('soda stream');
                    if (isSodaStreamAccount) {
                      if (hasRenderedSodaStream) return null;
                      hasRenderedSodaStream = true;

                      return (
                        <tbody key="sodastream_consolidado_group" className={`${sIdx > 0 ? 'border-t-8 border-slate-100' : ''}`}>
                          {/* 1. CABECERA GENERAL DE SODA STREAM */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] font-black text-white border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
                                  <span className="text-xs uppercase tracking-wide font-black">Soda Stream (Argentina)</span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs">
                                  Consolidado Oficial
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100]">
                                Soda Stream Total
                              </td>
                            ))}
                          </tr>

                          {/* 2. SECCIÓN MERCADO LIBRE */}
                          <tr className="bg-slate-100/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              Mercado Libre (Atención al Cliente)
                            </td>
                          </tr>

                          {/* Ventas del Cliente (GMV ML) */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Ventas del Cliente (GMV ML)
                            </td>
                            {filteredMonths.map(m => {
                              const gmvVal = seller.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-mono text-[11px]">
                                  {gmvVal > 0 ? formatCurrency(gmvVal, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ML Aplicado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-600">
                            <td className="px-6 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium pl-9 border-r border-slate-100 text-xs">
                              Fee ML Aplicado
                            </td>
                            {filteredMonths.map(m => {
                              const feeAlic = seller.months[m.key]?.fee;
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px]">
                                  {typeof feeAlic === 'number' ? formatPercent(feeAlic) : (feeAlic || '-')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Monto Servicio ML (100%) */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-500 text-xs">
                            <td className="px-6 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium pl-9 border-r border-slate-100">
                              Monto Servicio ML (100%)
                            </td>
                            {filteredMonths.map(m => {
                              const fee100 = (seller.months[m.key] as any)?.sodaDetails?.feeML || 0;
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-600">
                                  {fee100 > 0 ? formatCurrency(fee100, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Subtotal Atención al Cliente (50% Fee ML) */}
                          <tr className="bg-sky-50/40 hover:bg-sky-50/60 transition-colors border-b border-slate-200 font-bold">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-sky-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-sky-950 font-bold border-r border-sky-200 pl-9">
                              Subtotal Atención al Cliente (Fee ML / 2)
                            </td>
                            {filteredMonths.map(m => {
                              const atML = (seller.months[m.key] as any)?.sodaDetails?.montoAtencionML || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-bold text-sky-950 font-mono text-[11px]">
                                  {atML > 0 ? formatCurrency(atML, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 3. SECCIÓN ATENCIÓN OPERATIVA WEB */}
                          <tr className="bg-slate-100/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              Soda Stream Web (Atención Operativa por Sesiones)
                            </td>
                          </tr>

                          {/* Sesiones del Mes */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Sesiones Mensuales
                            </td>
                            {filteredMonths.map(m => {
                              const q = (seller.months[m.key] as any)?.sodaDetails?.sesiones || sodaMetricas[m.key] || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-mono text-[11px]">
                                  {q > 0 ? `${q.toLocaleString('es-AR')} ses` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Tramo de Escala Web Aplicado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-600">
                            <td className="px-6 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium pl-9 border-r border-slate-100 text-xs">
                              Escala Web Aplicada
                            </td>
                            {filteredMonths.map(m => {
                              const cargo = (seller.months[m.key] as any)?.sodaDetails?.appliedWebCargo;
                              const alic = (seller.months[m.key] as any)?.sodaDetails?.appliedWebAlic;
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px]">
                                  {cargo === 'MINIMO' ? 'MÍNIMO' : alic ? `Tramo ${alic.toLocaleString('es-AR')} ses` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Subtotal Atención Web */}
                          <tr className="bg-sky-50/40 hover:bg-sky-50/60 transition-colors border-b border-slate-200 font-bold">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-sky-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-sky-950 font-bold border-r border-sky-200 pl-9">
                              Subtotal Atención Web
                            </td>
                            {filteredMonths.map(m => {
                              const atWeb = (seller.months[m.key] as any)?.sodaDetails?.montoWeb || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-bold text-sky-950 font-mono text-[11px]">
                                  {atWeb > 0 ? formatCurrency(atWeb, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Botmaker */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-600">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium border-r border-slate-100">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                                  <span>Botmaker</span>
                                </div>
                                <span className="text-[10px] bg-slate-100 text-slate-500 font-medium px-1.5 py-0.5 rounded border border-slate-200">
                                  Licencia
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => {
                              const bm = seller.months[m.key]?.botmaker || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-700">
                                  {bm > 0 ? formatCurrency(bm, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Subtotal (Ingreso Reply) */}
                          <tr className="bg-blue-100 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-blue-950 text-xs font-black border-r border-blue-200 border-t-2 border-b-2 border-slate-900">
                              Subtotal (Ingreso Reply)
                            </td>
                            {filteredMonths.map(m => {
                              const sub = seller.months[m.key]?.subtotal || 0;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-blue-200 font-black text-blue-950 font-mono text-[11px] border-t-2 border-b-2 border-slate-900 bg-blue-50/90">
                                  {sub > 0 ? formatCurrency(sub, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* IVA (21% Débito Fiscal) */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-600">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium border-r border-slate-100">
                              IVA (21% Débito Fiscal)
                            </td>
                            {filteredMonths.map(m => {
                              const ivaVal = seller.months[m.key]?.iva || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-medium text-slate-700 font-mono text-[11px]">
                                  {ivaVal > 0 ? formatCurrency(ivaVal, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Factura */}
                          <tr className="bg-emerald-50/60 hover:bg-emerald-50/80 transition-colors font-black">
                            <td className="px-6 py-3.5 whitespace-nowrap sticky left-0 bg-emerald-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-emerald-950 font-black text-xs border-r border-emerald-200 border-b-2 border-slate-900">
                              Total Factura + IVA
                            </td>
                            {filteredMonths.map(m => {
                              const tot = seller.months[m.key]?.total || 0;
                              return (
                                <td key={m.key} className="px-6 py-3.5 whitespace-nowrap text-right border-l border-emerald-200 font-black text-emerald-950 text-xs font-mono border-b-2 border-slate-900 bg-emerald-50/50">
                                  {tot > 0 ? formatCurrency(tot, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // =====================================================================
                    // B. BLOQUE NEWSAN ARGENTINA (ML + TIENDA WEB)
                    // =====================================================================
                    if (isNewsanAR) {
                      if (hasRenderedNewsan) return null;
                      hasRenderedNewsan = true;

                      const mlSeller = allSellers.find(s => s.name.toLowerCase().includes('mercado libre') || s.id === '256189964');
                      const webSeller = allSellers.find(s => s.name.toLowerCase().includes('tienda web') || s.id === '989595440');

                      return (
                        <tbody key="newsan_consolidado_group" className={`${sIdx > 0 ? 'border-t-8 border-slate-100' : ''}`}>
                          {/* ========================================================= */}
                          {/* 1. CABECERA GENERAL DE NEWSAN ARGENTINA                   */}
                          {/* ========================================================= */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] font-black text-white border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
                                  <span className="text-xs uppercase tracking-wide font-black">Newsan Total (Argentina)</span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs">
                                  Consolidado Oficial
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100]">
                                Newsan Total
                              </td>
                            ))}
                          </tr>

                          {/* ========================================================= */}
                          {/* 2. SECCIÓN MERCADO LIBRE                                  */}
                          {/* ========================================================= */}
                          <tr className="bg-slate-100/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              Mercado Libre (Facturación por Cuentas)
                            </td>
                          </tr>

                          {/* Cuenta Newsan Propia */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Newsan
                            </td>
                            {filteredMonths.map(m => {
                              const newsanPropio = newsanSubAccounts['256189964']?.[m.key] || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {newsanPropio > 0 ? formatCurrency(newsanPropio, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Cuenta Newsan Motorola */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Newsan Motorola
                            </td>
                            {filteredMonths.map(m => {
                              const motoML = newsanSubAccounts['308973138']?.[m.key] || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {motoML > 0 ? formatCurrency(motoML, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Cuenta Pilisar */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Pilisar
                            </td>
                            {filteredMonths.map(m => {
                              const piliML = newsanSubAccounts['256324891']?.[m.key] || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {piliML > 0 ? formatCurrency(piliML, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Facturación Total ML */}
                          <tr className="bg-emerald-50/30 hover:bg-emerald-50/50 transition-colors border-b border-slate-200 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-emerald-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-900 font-bold border-r border-emerald-200">
                              Facturación total (Mercado Libre)
                            </td>
                            {filteredMonths.map(m => {
                              const newsanPropio = newsanSubAccounts['256189964']?.[m.key] || 0;
                              const motoML = newsanSubAccounts['308973138']?.[m.key] || 0;
                              const piliML = newsanSubAccounts['256324891']?.[m.key] || 0;
                              const totalML = mlSeller?.months[m.key]?.facturacion || (newsanPropio + motoML + piliML);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-slate-100 font-bold text-slate-900">
                                  {totalML > 0 ? formatCurrency(totalML, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ML Aplicado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium border-r border-slate-100">
                              Fee Aplicado ML
                            </td>
                            {filteredMonths.map(m => {
                              const feeML = mlSeller?.months[m.key]?.fee;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-semibold text-blue-600">
                                  {feeML ? formatPercent(feeML) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Monto Servicio ML */}
                          <tr className="bg-blue-50/40 hover:bg-blue-50/60 transition-colors border-b border-blue-200 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-blue-950 font-bold border-r border-blue-200">
                              Monto Servicio ML
                            </td>
                            {filteredMonths.map(m => {
                              const montoML = mlSeller?.months[m.key]?.montoServicio || 0;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-blue-100 font-bold text-blue-900">
                                  {montoML > 0 ? formatCurrency(montoML, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* ========================================================= */}
                          {/* 3. SECCIÓN TIENDA NEWSAN (WEB)                             */}
                          {/* ========================================================= */}
                          <tr className="bg-slate-100/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              Tienda Newsan (Soporte Operativo Web)
                            </td>
                          </tr>

                          {/* Cantidad Sesiones */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Cantidad Sesiones
                            </td>
                            {filteredMonths.map(m => {
                              const q = newsanMetricas[m.key]?.sesiones;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-medium">
                                  {q ? q.toLocaleString('es-AR') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Valor x Sesión */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Valor x Sesión
                            </td>
                            {filteredMonths.map(m => {
                              const tar = getNewsanWebTarifas(m.key);
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {tar.valorSesion > 0 ? formatCurrency(tar.valorSesion, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Sesiones */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Total Sesiones (Cantidad × Tarifa)
                            </td>
                            {filteredMonths.map(m => {
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const tot = q * tar.valorSesion;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {tot > 0 ? formatCurrency(tot, executiveKPIs?.currency) : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Minimo Garantizado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-semibold pl-9 border-r border-slate-100">
                              Mínimo Garantizado Mensual
                            </td>
                            {filteredMonths.map(m => {
                              const tar = getNewsanWebTarifas(m.key);
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-semibold">
                                  {formatCurrency(tar.minGarantizado, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* ========================================================= */}
                          {/* 4. SECCIÓN HORAS EXTRAS                                   */}
                          {/* ========================================================= */}
                          <tr className="bg-slate-100/80 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              Horas Extras
                            </td>
                          </tr>

                          {/* Cantidad de horas */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Cantidad de horas extras
                            </td>
                            {filteredMonths.map(m => {
                              const hs = newsanMetricas[m.key]?.horas ?? 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-medium">
                                  {hs > 0 ? `${hs} hs` : '0,00 hs'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Valor Hora */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Valor Hora
                            </td>
                            {filteredMonths.map(m => {
                              const tar = getNewsanWebTarifas(m.key);
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {formatCurrency(tar.valorHora, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Horas Extra */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Total Horas Extra (Horas × Tarifa)
                            </td>
                            {filteredMonths.map(m => {
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const totHs = hs * tar.valorHora;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800">
                                  {totHs > 0 ? formatCurrency(totHs, executiveKPIs?.currency) : '$ 0'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* ========================================================= */}
                          {/* 5. LIQUIDACIÓN TIENDA WEB                                  */}
                          {/* ========================================================= */}
                          <tr className="bg-slate-50/70 border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-800 font-semibold pl-9 border-r border-slate-200">
                              Newsan - Sesiones (Aplica Mínimo)
                            </td>
                            {filteredMonths.map(m => {
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-900 font-semibold">
                                  {formatCurrency(montoSes, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          <tr className="bg-slate-50/70 border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-800 font-medium pl-9 border-r border-slate-200">
                              Monto Horas Extra
                            </td>
                            {filteredMonths.map(m => {
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const totHs = hs * tar.valorHora;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-medium">
                                  {totHs > 0 ? formatCurrency(totHs, executiveKPIs?.currency) : '$ 0'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Monto Factura Tienda */}
                          <tr className="bg-blue-50/50 hover:bg-blue-50/70 transition-colors border-b border-blue-200 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-blue-950 font-bold border-r border-blue-200">
                              Monto factura - Tienda Web
                            </td>
                            {filteredMonths.map(m => {
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
                              const montoHs = hs * tar.valorHora;
                              const montoTienda = montoSes + montoHs;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-blue-100 font-bold text-blue-900">
                                  {formatCurrency(montoTienda, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* ========================================================= */}
                          {/* 6. CONSOLIDADO FINAL REPLY                                 */}
                          {/* ========================================================= */}
                          {/* Subtotal Reply */}
                          <tr className="bg-blue-100 font-bold">
                            <td className="px-6 py-3 whitespace-nowrap sticky left-0 bg-blue-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-blue-950 font-black text-xs border-r border-blue-200 border-t-2 border-b-2 border-slate-900">
                              Total (Subtotal Ingreso Reply)
                            </td>
                            {filteredMonths.map(m => {
                              const montoML = mlSeller?.months[m.key]?.montoServicio || 0;
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
                              const montoHs = hs * tar.valorHora;
                              const subtotalNewsan = montoML + montoSes + montoHs;
                              return (
                                <td key={m.key} className="px-6 py-3 whitespace-nowrap text-right border-l border-blue-200 font-black text-blue-950 text-xs border-t-2 border-b-2 border-slate-900 bg-blue-50/90">
                                  {formatCurrency(subtotalNewsan, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* IVA (21%) */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-600">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] font-medium border-r border-slate-100">
                              IVA (21% Débito Fiscal)
                            </td>
                            {filteredMonths.map(m => {
                              const montoML = mlSeller?.months[m.key]?.montoServicio || 0;
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
                              const montoHs = hs * tar.valorHora;
                              const subtotalNewsan = montoML + montoSes + montoHs;
                              const ivaNewsan = subtotalNewsan * 0.21;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-medium text-slate-700">
                                  {formatCurrency(ivaNewsan, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Factura + IVA */}
                          <tr className="bg-emerald-50/60 hover:bg-emerald-50/80 transition-colors font-black">
                            <td className="px-6 py-3.5 whitespace-nowrap sticky left-0 bg-emerald-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-emerald-950 font-black text-xs border-r border-emerald-200 border-b-2 border-slate-900">
                              Total Factura + IVA
                            </td>
                            {filteredMonths.map(m => {
                              const montoML = mlSeller?.months[m.key]?.montoServicio || 0;
                              const q = newsanMetricas[m.key]?.sesiones || 0;
                              const hs = newsanMetricas[m.key]?.horas || 0;
                              const tar = getNewsanWebTarifas(m.key);
                              const montoSes = Math.max(q * tar.valorSesion, tar.minGarantizado);
                              const montoHs = hs * tar.valorHora;
                              const subtotalNewsan = montoML + montoSes + montoHs;
                              const totalConIVA = subtotalNewsan * 1.21;
                              return (
                                <td key={m.key} className="px-6 py-3.5 whitespace-nowrap text-right border-l border-emerald-200 font-black text-emerald-950 text-xs border-b-2 border-slate-900 bg-emerald-50/50">
                                  {formatCurrency(totalConIVA, executiveKPIs?.currency)}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // =====================================================================
                    // C. BLOQUE MULTICANAL CONSOLIDADO GRUPO AXO MÉXICO (4 CUENTAS)
                    // =====================================================================
                    if (isAxo) {
                      if (hasRenderedAxo) return null;
                      hasRenderedAxo = true;

                      const AXO_CHANNELS = [
                        { id: '765606810', name: 'Calvin Klein Mercado Libre', brand: 'Calvin Klein', platform: 'Mercado Libre', color: 'bg-indigo-500' },
                        { id: '938333830', name: 'Calvin Klein Liverpool', brand: 'Calvin Klein', platform: 'Liverpool', color: 'bg-pink-500' },
                        { id: '550082876', name: 'Tommy Hilfiger Mercado Libre', brand: 'Tommy Hilfiger', platform: 'Mercado Libre', color: 'bg-blue-600' },
                        { id: '998163061', name: 'Tommy Hilfiger Liverpool', brand: 'Tommy Hilfiger', platform: 'Liverpool', color: 'bg-red-500' },
                      ];

                      return (
                        <tbody key="grupo_axo_mexico_consolidado_group" className={`${sIdx > 0 ? 'border-t-8 border-slate-100' : ''}`}>
                          {/* 1. CABECERA GENERAL DE GRUPO AXO */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] font-black text-white border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
                                  <span className="text-xs uppercase tracking-wide font-black">Grupo Axo (México)</span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs">
                                  Consolidado Oficial • CK & TH (ML & LVP)
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100]">
                                Grupo Axo Total
                              </td>
                            ))}
                          </tr>

                          {/* 2. SECCIÓN FACTURACIÓN BRUTA (GMV) POR CUENTA EN MXN */}
                          <tr className="bg-slate-100/90 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10">
                              <div className="flex items-center justify-between">
                                <span>Facturación Bruta (GMV) por Cuenta — Pesos Mexicanos (MXN)</span>
                                <span className="text-[9px] font-medium text-slate-500 lowercase">ventas brutas extraídas de cuentas ML y Liverpool</span>
                              </div>
                            </td>
                          </tr>

                          {AXO_CHANNELS.map(ch => (
                            <tr key={ch.id} className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                              <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                                <div className="flex items-center gap-2">
                                  <span className={`w-1.5 h-1.5 rounded-full ${ch.color}`}></span>
                                  <span>{ch.name}</span>
                                </div>
                              </td>
                              {filteredMonths.map(m => {
                                const valMXN = newsanSubAccounts[ch.id]?.[m.key] || 0;
                                return (
                                  <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-mono text-[11px]">
                                    {valMXN > 0 ? `$ ${Math.round(valMXN).toLocaleString('es-MX')} MXN` : '-'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}

                          {/* Total Facturación Consolidada en MXN */}
                          <tr className="bg-purple-50/40 hover:bg-purple-50/60 transition-colors border-b-2 border-purple-300 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-purple-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-purple-950 font-bold border-r border-purple-200">
                              Facturación Total Consolidada (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-purple-200 font-black text-purple-950 font-mono text-[11px]">
                                  {tot > 0 ? `$ ${Math.round(tot).toLocaleString('es-MX')} MXN` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 3. SECCIÓN MÉTRICAS OPERATIVAS & ESCALA COMERCIAL */}
                          <tr className="bg-indigo-50/80 border-b border-indigo-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-indigo-950 sticky left-0 bg-indigo-50 z-10">
                              <div className="flex items-center justify-between">
                                <span>Métricas Operativas & Escala Comercial Biescala</span>
                                <span className="text-[9px] font-medium text-indigo-700 lowercase">escala activa s/ créditos del mes (hasta 1.650 vs hasta 2.200)</span>
                              </div>
                            </td>
                          </tr>

                          {/* Créditos Operativos */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Créditos del mes (Unidades Operativas)
                            </td>
                            {filteredMonths.map(m => {
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-800 font-mono text-[11px] font-bold">
                                  {cr ? `${cr.toLocaleString('es-MX')} cr` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Escala Activa */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Escala Activa Aplicada
                            </td>
                            {filteredMonths.map(m => {
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const isH1650 = cr <= 1650;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-xs">
                                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${isH1650 ? 'bg-blue-100 text-blue-800' : 'bg-purple-100 text-purple-800'}`}>
                                    {isH1650 ? '≤ 1.650 créditos' : '≤ 2.200 créditos'}
                                  </span>
                                </td>
                              );
                            })}
                          </tr>

                          {/* Alícuota / Fee Aplicado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Fee Aplicado (Alícuota o Mínimo)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const isPct = bestAlic > 0 && tot * bestAlic > minFee;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-semibold text-blue-700 text-[11px]">
                                  {isPct ? `${(bestAlic * 100).toFixed(2)}%` : `Mínimo ($${Math.round(minFee).toLocaleString('es-MX')})`}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Subtotal Honorarios Reply (MXN) */}
                          <tr className="bg-slate-50 hover:bg-slate-100 transition-colors border-b border-slate-200 font-semibold">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-800 font-semibold pl-9 border-r border-slate-200">
                              Subtotal Honorarios Reply (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-200 text-slate-900 font-mono text-[11px] font-bold">
                                  {feeMXN > 0 ? `$ ${Math.round(feeMXN).toLocaleString('es-MX')} MXN` : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 4. SECCIÓN PRORRATEO 50/50 & LIQUIDACIÓN EN DÓLARES (USD) */}
                          <tr className="bg-emerald-50/80 border-b border-emerald-200">
                            <td colSpan={filteredMonths.length + 1} className="px-6 py-2 font-bold text-[10px] uppercase tracking-wider text-emerald-950 sticky left-0 bg-emerald-50 z-10">
                              <div className="flex items-center justify-between">
                                <span>Prorrateo 50% Calvin Klein / 50% Tommy Hilfiger & Conversión a USD</span>
                                <span className="text-[9px] font-medium text-emerald-700 lowercase">tipo de cambio oficial + USD 170 botmaker fijo a cada cuenta</span>
                              </div>
                            </td>
                          </tr>

                          {/* Tipo de Cambio Oficial */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Tipo de Cambio Oficial (MXN/USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-700 font-mono text-[11px]">
                                  $ {tc.toFixed(2)}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Calvin Klein 50% MXN */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Calvin Klein (50% Fee MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const feeCK = feeMXN * 0.5;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-700 font-mono text-[11px]">
                                  $ {Math.round(feeCK).toLocaleString('es-MX')} MXN
                                </td>
                              );
                            })}
                          </tr>

                          {/* Calvin Klein Fee USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Calvin Klein (Subtotal Fee USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD_CK = tc > 0 ? (feeMXN * 0.5 / tc) : 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-800">
                                  US$ {Math.round(feeUSD_CK).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Calvin Klein Botmaker USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Calvin Klein (Botmaker Fijo USD)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-600">
                                US$ 170
                              </td>
                            ))}
                          </tr>

                          {/* Calvin Klein Total USD */}
                          <tr className="bg-indigo-50/30 hover:bg-indigo-50/50 transition-colors border-b border-indigo-200 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-indigo-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-indigo-950 font-bold pl-9 border-r border-indigo-200">
                              Total Calvin Klein (Fee + Botmaker USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD_CK = tc > 0 ? (feeMXN * 0.5 / tc) : 0;
                              const totCK = feeUSD_CK + 170;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-indigo-200 font-black text-indigo-950 font-mono text-[11px]">
                                  US$ {Math.round(totCK).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Tommy Hilfiger 50% MXN */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Tommy Hilfiger (50% Fee MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const feeTH = feeMXN * 0.5;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 text-slate-700 font-mono text-[11px]">
                                  $ {Math.round(feeTH).toLocaleString('es-MX')} MXN
                                </td>
                              );
                            })}
                          </tr>

                          {/* Tommy Hilfiger Fee USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Tommy Hilfiger (Subtotal Fee USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD_TH = tc > 0 ? (feeMXN * 0.5 / tc) : 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-800">
                                  US$ {Math.round(feeUSD_TH).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Tommy Hilfiger Botmaker USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium pl-9 border-r border-slate-100">
                              Tommy Hilfiger (Botmaker Fijo USD)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-600">
                                US$ 170
                              </td>
                            ))}
                          </tr>

                          {/* Tommy Hilfiger Total USD */}
                          <tr className="bg-blue-50/40 hover:bg-blue-50/60 transition-colors border-b-2 border-blue-300 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-blue-950 font-bold pl-9 border-r border-blue-200">
                              Total Tommy Hilfiger (Fee + Botmaker USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD_TH = tc > 0 ? (feeMXN * 0.5 / tc) : 0;
                              const totTH = feeUSD_TH + 170;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-blue-200 font-black text-blue-950 font-mono text-[11px]">
                                  US$ {Math.round(totTH).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 5. SECCIÓN CONSOLIDADO FINAL GRUPO AXO */}
                          {/* Subtotal Fee Reply USD */}
                          <tr className="bg-purple-100 font-bold">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-purple-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-purple-950 font-bold border-r border-purple-200 border-t-2 border-b-2 border-slate-900">
                              Subtotal Total Fee Reply (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD = tc > 0 ? (feeMXN / tc) : 0;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-purple-200 font-bold text-purple-950 font-mono text-[11px] border-t-2 border-b-2 border-slate-900 bg-purple-50/80">
                                  US$ {Math.round(feeUSD).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Botmaker Consolidado */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-700 font-medium pl-9 border-r border-slate-100">
                              Botmaker Total Consolidado (USD 170 CK + USD 170 TH)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l border-slate-100 font-mono text-[11px] text-slate-700 font-bold">
                                US$ 340
                              </td>
                            ))}
                          </tr>

                          {/* Total Liquidación Grupo Axo USD */}
                          <tr className="bg-emerald-100/80 hover:bg-emerald-100 transition-colors font-black">
                            <td className="px-6 py-3.5 whitespace-nowrap sticky left-0 bg-emerald-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-emerald-950 font-black text-xs border-r border-emerald-200 border-b-2 border-slate-900">
                              Total Factura Grupo Axo (USD) — 0% IVA
                            </td>
                            {filteredMonths.map(m => {
                              const tot = AXO_CHANNELS.reduce((acc, c) => acc + (newsanSubAccounts[c.id]?.[m.key] || 0), 0);
                              const cr = axoCredits[m.key] ?? (m.key >= '2026-10' ? 1306 : 1156);
                              const minFee = cr <= 1650 ? 120000 : 140000;
                              let bestAlic = 0;
                              if (tot >= 20000000) bestAlic = 0.0080;
                              else if (tot >= 17000000) bestAlic = 0.0090;
                              else if (tot >= 15000000) bestAlic = 0.0100;
                              else if (tot >= 13500000) bestAlic = 0.0110;
                              else if (tot >= 12000000) bestAlic = 0.0120;
                              else if (tot >= 11000000) bestAlic = 0.0130;
                              else if (tot >= 9500000) bestAlic = 0.0150;
                              else if (tot >= 8000000) bestAlic = 0.0175;

                              const feeMXN = (bestAlic > 0 && tot * bestAlic > minFee) ? (tot * bestAlic) : minFee;
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const feeUSD = tc > 0 ? (feeMXN / tc) : 0;
                              const totalAxo = feeUSD + 340;
                              return (
                                <td key={m.key} className="px-6 py-3.5 whitespace-nowrap text-right border-l border-emerald-300 font-black text-emerald-950 text-xs font-mono border-b-2 border-slate-900 bg-emerald-50/60">
                                  US$ {Math.round(totalAxo).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // =====================================================================
                    // D. BLOQUE MULTICANAL CONSOLIDADO EVACOL COLOMBIA (3 CANALES)
                    // =====================================================================
                    if (isEvacolCO) {
                      if (hasRenderedEvacol) return null;
                      hasRenderedEvacol = true;

                      const coSellers = groupedData['CO']?.sellersMap || groupedData[selectedCountry]?.sellersMap || {};
                      const mlSeller = coSellers['2219963574'] || coSellers['928666257'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && s.name.toLowerCase().includes('ml'));
                      const addiSeller = coSellers['928424062'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && s.name.toLowerCase().includes('addi'));
                      const dafSeller = coSellers['928424063'] || Object.values(coSellers).find((s: any) => s.name.toLowerCase().includes('evacol') && (s.name.toLowerCase().includes('dafitti') || s.name.toLowerCase().includes('dafiti')));

                      return (
                        <tbody key="evacol-colombia-consolidado-group" className={`${sIdx > 0 ? 'border-t-8 border-slate-200' : ''}`}>
                          {/* 1. CABECERA GENERAL DE EVACOL COLOMBIA */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] w-[280px] min-w-[280px] max-w-[280px] border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white shrink-0"></span>
                                  <span className="font-extrabold text-white text-xs tracking-tight truncate">
                                    Evacol Colombia Consolidado
                                  </span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs shrink-0">
                                  3 Canales
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100] text-xs">
                                Factura Única COP
                              </td>
                            ))}
                          </tr>

                          {/* 2. SECCIÓN FACTURACIÓN POR MARKETPLACE (GMV COP) */}
                          <tr className="bg-slate-100 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10 border-b border-slate-200">
                              <div className="flex items-center justify-between">
                                <span>Facturación por Marketplace — Pesos Colombianos (GMV COP)</span>
                                <span className="text-[9px] font-normal text-slate-500 lowercase">ventas brutas extraídas por canal</span>
                              </div>
                            </td>
                          </tr>

                          {/* Fila ML */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200 truncate">
                              Ventas Mercado Libre (COP)
                            </td>
                            {filteredMonths.map(m => {
                              const val = mlSeller?.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  {val > 0 ? formatCurrency(val, 'COP') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fila ADDI */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200 truncate">
                              Ventas ADDI (COP)
                            </td>
                            {filteredMonths.map(m => {
                              const val = addiSeller?.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  {val > 0 ? formatCurrency(val, 'COP') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fila Dafiti */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200 truncate">
                              Ventas Dafiti (COP)
                            </td>
                            {filteredMonths.map(m => {
                              const val = dafSeller?.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  {val > 0 ? formatCurrency(val, 'COP') : '$ 0 COP'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Facturación Consolidada COP */}
                          <tr className="bg-amber-50 hover:bg-amber-100/50 transition-colors border-b border-amber-200 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-amber-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-amber-950 font-bold border-r border-amber-200 truncate">
                              Total Facturación Consolidada (COP)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (addiSeller?.months[m.key]?.facturacion || 0) + (dafSeller?.months[m.key]?.facturacion || 0);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-amber-950 bg-amber-50">
                                  {tot > 0 ? formatCurrency(tot, 'COP') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 3. SECCIÓN CRUCE FX & ESCALA EN USD */}
                          <tr className="bg-blue-50 border-b border-blue-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-blue-900 sticky left-0 bg-blue-50 z-10 border-b border-blue-200">
                              <div className="flex items-center justify-between">
                                <span>Conversión FX & Cruce con Escala — Dólares Estadounidenses (USD)</span>
                                <span className="text-[9px] font-normal text-blue-700 lowercase">escala consolidada en USD (Oct 26+: mín. US$ 1.500 ML / US$ 500 ADDI & Dafiti)</span>
                              </div>
                            </td>
                          </tr>

                          {/* TC Oficial */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-600 font-medium pl-8 border-r border-slate-200 truncate">
                              Tipo de Cambio Oficial (TC COP/USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = mlSeller?.months[m.key]?.tc || addiSeller?.months[m.key]?.tc || getRateToUSD('COP', m.key) || 3182.99;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  $ {tc.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Ventas USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-600 font-medium pl-8 border-r border-slate-200 truncate">
                              Total Ventas Consolidadas (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = mlSeller?.months[m.key]?.tc || addiSeller?.months[m.key]?.tc || getRateToUSD('COP', m.key) || 3182.99;
                              const totCop = (mlSeller?.months[m.key]?.facturacion || 0) + (addiSeller?.months[m.key]?.facturacion || 0) + (dafSeller?.months[m.key]?.facturacion || 0);
                              const totUsd = tc > 0 ? totCop / tc : 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800 font-bold">
                                  US$ {Math.round(totUsd).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ML USD */}
                          <tr className="bg-slate-50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Fee Mercado Libre (Escala USD)
                            </td>
                            {filteredMonths.map(m => {
                              const f = mlSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 1500 : 1000);
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  US$ {Math.round(f).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ADDI USD */}
                          <tr className="bg-slate-50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Fee ADDI (Escala USD)
                            </td>
                            {filteredMonths.map(m => {
                              const f = addiSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  US$ {Math.round(f).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee Dafiti USD */}
                          <tr className="bg-slate-50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Fee Dafiti (Escala USD)
                            </td>
                            {filteredMonths.map(m => {
                              const f = dafSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  US$ {Math.round(f).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Honorarios USD */}
                          <tr className="bg-blue-100 hover:bg-blue-100/80 transition-colors border-b border-blue-200 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-blue-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-blue-950 font-bold border-r border-blue-200 truncate">
                              Total Honorarios Consolidados (Fee USD)
                            </td>
                            {filteredMonths.map(m => {
                              const fML = mlSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 1500 : 1000);
                              const fADDI = addiSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const fDAF = dafSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const totFeeUSD = fML + fADDI + fDAF;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-blue-950 bg-blue-100">
                                  US$ {Math.round(totFeeUSD).toLocaleString('en-US')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 4. SECCIÓN LIQUIDACIÓN FINAL EN COP */}
                          <tr className="bg-emerald-50 border-b border-emerald-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-emerald-900 sticky left-0 bg-emerald-50 z-10 border-b border-emerald-200">
                              <div className="flex items-center justify-between">
                                <span>Liquidación Final a Cobrar en Colombia — Pesos Colombianos (COP)</span>
                                <span className="text-[9px] font-normal text-emerald-700 lowercase">reflotación a COP según TC oficial del mes</span>
                              </div>
                            </td>
                          </tr>

                          {/* Subtotal Facturado COP */}
                          <tr className="bg-amber-100 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-amber-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[280px] min-w-[280px] max-w-[280px] text-amber-950 font-extrabold border-r border-amber-300 border-t-2 border-b-2 border-slate-900 truncate">
                              Subtotal Facturado (Fee USD × TC en COP)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = mlSeller?.months[m.key]?.tc || addiSeller?.months[m.key]?.tc || getRateToUSD('COP', m.key) || 3182.99;
                              const fML = mlSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 1500 : 1000);
                              const fADDI = addiSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const fDAF = dafSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const totFeeUSD = fML + fADDI + fDAF;
                              const subCop = Math.round(totFeeUSD * tc);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-amber-950 bg-amber-100/90 border-t-2 border-b-2 border-slate-900">
                                  {formatCurrency(subCop, 'COP')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* IVA 0% */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-400">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200 pl-8 truncate">
                              IVA (0% Exportación de Servicios)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px]">
                                $ 0
                              </td>
                            ))}
                          </tr>

                          {/* Total Factura Final COP */}
                          <tr className="bg-emerald-100 font-black">
                            <td className="px-5 py-3 whitespace-nowrap sticky left-0 bg-emerald-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[280px] min-w-[280px] max-w-[280px] text-emerald-950 font-black border-r border-emerald-400 border-b-2 border-slate-900 text-xs uppercase tracking-wide truncate">
                              TOTAL FACTURA FINAL COLOMBIA (COP)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = mlSeller?.months[m.key]?.tc || addiSeller?.months[m.key]?.tc || getRateToUSD('COP', m.key) || 3182.99;
                              const fML = mlSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 1500 : 1000);
                              const fADDI = addiSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const fDAF = dafSeller?.months[m.key]?.feeUsd || (m.key >= '2026-10' ? 500 : 1000);
                              const totFeeUSD = fML + fADDI + fDAF;
                              const totCop = Math.round(totFeeUSD * tc);
                              return (
                                <td key={m.key} className="px-6 py-3 whitespace-nowrap text-right border-l font-mono text-xs font-black text-emerald-950 bg-emerald-100 border-b-2 border-slate-900">
                                  {formatCurrency(totCop, 'COP')}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // =====================================================================
                    // E. BLOQUE MULTICANAL CONSOLIDADO NATURA MÉXICO (MELI + AMAZON)
                    // =====================================================================
                    if (isNaturaMX) {
                      if (hasRenderedNaturaMX) return null;
                      hasRenderedNaturaMX = true;

                      const mxSellers = groupedData['MX']?.sellersMap || groupedData[selectedCountry]?.sellersMap || {};
                      const mlSeller = mxSellers['2539005925'] || Object.values(mxSellers).find((s: any) => s.name.toLowerCase().includes('natura') && (s.name.toLowerCase().includes('ml') || s.name.toLowerCase().includes('mercado libre')));
                      const amzSeller = mxSellers['2539005926'] || Object.values(mxSellers).find((s: any) => s.name.toLowerCase().includes('natura') && s.name.toLowerCase().includes('amazon'));

                      return (
                        <tbody key="natura-mexico-consolidado-group" className={`${sIdx > 0 ? 'border-t-8 border-slate-200' : ''}`}>
                          {/* 1. CABECERA GENERAL DE NATURA MÉXICO */}
                          <tr className="border-t-2 border-slate-900 bg-[#ff5100] text-white">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] w-[280px] min-w-[280px] max-w-[280px] border-t-2 border-r border-slate-900 border-r-orange-600/30 text-xs uppercase tracking-wide">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="w-2.5 h-2.5 rounded-full bg-white shrink-0"></span>
                                  <span className="font-extrabold text-white text-xs tracking-tight truncate">
                                    Natura México Consolidado
                                  </span>
                                </div>
                                <span className="text-[10px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-xs shrink-0">
                                  2 Canales (MELI + Amazon)
                                </span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right font-black text-white border-t-2 border-l border-slate-900 border-l-orange-600/30 bg-[#ff5100] text-xs">
                                Factura Única USD
                              </td>
                            ))}
                          </tr>

                          {/* 2. SECCIÓN FACTURACIÓN POR MARKETPLACE (GMV MXN) */}
                          <tr className="bg-slate-100 border-b border-slate-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-slate-700 sticky left-0 bg-slate-100 z-10 border-b border-slate-200">
                              <div className="flex items-center justify-between">
                                <span>Facturación por Marketplace — Pesos Mexicanos (GMV MXN)</span>
                                <span className="text-[9px] font-normal text-slate-500 lowercase">ventas brutas extraídas por canal</span>
                              </div>
                            </td>
                          </tr>

                          {/* Fila ML */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200 truncate">
                              Ventas Mercado Libre (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const val = mlSeller?.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  {val > 0 ? formatCurrency(val, 'MXN') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fila Amazon */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200 truncate">
                              Ventas Amazon (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const val = amzSeller?.months[m.key]?.facturacion || 0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  {val > 0 ? formatCurrency(val, 'MXN') : '$ 0 MXN'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Facturación Consolidada MXN */}
                          <tr className="bg-emerald-50/70 hover:bg-emerald-100/50 transition-colors border-b border-emerald-200 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-emerald-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-emerald-950 font-bold border-r border-emerald-200 truncate">
                              Total Facturación Consolidada (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-emerald-950 bg-emerald-50/70">
                                  {tot > 0 ? formatCurrency(tot, 'MXN') : '-'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 3. SECCIÓN CRUCE CON ESCALA MULTICANAL EN MXN */}
                          <tr className="bg-blue-50 border-b border-blue-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-blue-900 sticky left-0 bg-blue-50 z-10 border-b border-blue-200">
                              <div className="flex items-center justify-between">
                                <span>Escala Multicanal & Cruce Comercial — Pesos Mexicanos (MXN)</span>
                                <span className="text-[9px] font-normal text-blue-700 lowercase">escala sobre GMV total • mín. MX$ 30k MELI y MX$ 24k Amazon</span>
                              </div>
                            </td>
                          </tr>

                          {/* Alícuota Escala Consolidada */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-600 font-medium pl-8 border-r border-slate-200 truncate">
                              Alícuota Escala Consolidada
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800 font-semibold">
                                  {tot >= 700000 ? formatPercent(alicVal) : 'MÍNIMO (4,50%)'}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ML MXN */}
                          <tr className="bg-slate-50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Fee Mercado Libre (Mín. MX$ 30.000)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fML = (mlSeller?.months[m.key]?.facturacion || 0);
                              const feeML = Math.max(30000, fML * alicVal);
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  {formatCurrency(feeML, 'MXN')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee Amazon MXN */}
                          <tr className="bg-slate-50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-slate-50 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Fee Amazon (Mín. MX$ 24.000)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fAmz = (amzSeller?.months[m.key]?.facturacion || 0);
                              const feeAmz = Math.max(24000, fAmz * alicVal);
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  {formatCurrency(feeAmz, 'MXN')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Total Fee MXN */}
                          <tr className="bg-blue-100 hover:bg-blue-100/80 transition-colors border-b border-blue-200 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-blue-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-blue-950 font-bold border-r border-blue-200 truncate">
                              Total Honorarios Reply (MXN)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fML = (mlSeller?.months[m.key]?.facturacion || 0);
                              const fAmz = (amzSeller?.months[m.key]?.facturacion || 0);
                              const feeML = Math.max(30000, fML * alicVal);
                              const feeAmz = Math.max(24000, fAmz * alicVal);
                              const totFee = feeML + feeAmz;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-blue-950 bg-blue-100">
                                  {formatCurrency(totFee, 'MXN')}
                                </td>
                              );
                            })}
                          </tr>

                          {/* 4. SECCIÓN CONVERSIÓN FX & FACTURACIÓN EN USD */}
                          <tr className="bg-emerald-50 border-b border-emerald-200">
                            <td colSpan={filteredMonths.length + 1} className="px-5 py-2 font-bold text-[10px] uppercase tracking-wider text-emerald-900 sticky left-0 bg-emerald-50 z-10 border-b border-emerald-200">
                              <div className="flex items-center justify-between">
                                <span>Liquidación Final Factura Unificada — Dólares Estadounidenses (USD)</span>
                                <span className="text-[9px] font-normal text-emerald-700 lowercase">conversión FX oficial + Botmaker fijo de USD 200 por marca</span>
                              </div>
                            </td>
                          </tr>

                          {/* Tipo de Cambio Oficial */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-600 font-medium pl-8 border-r border-slate-200 truncate">
                              Tipo de Cambio Oficial (TC MXN/USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              return (
                                <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-700">
                                  $ {tc.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee ML USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Honorarios Mercado Libre (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fML = (mlSeller?.months[m.key]?.facturacion || 0);
                              const feeML = Math.max(30000, fML * alicVal);
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const usd = tc > 0 ? feeML / tc : 0;
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  US$ {usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Fee Amazon USD */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-1.5 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 pl-8 border-r border-slate-200 truncate">
                              Honorarios Amazon (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fAmz = (amzSeller?.months[m.key]?.facturacion || 0);
                              const feeAmz = Math.max(24000, fAmz * alicVal);
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const usd = tc > 0 ? feeAmz / tc : 0;
                              return (
                                <td key={m.key} className="px-6 py-1.5 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800">
                                  US$ {usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Subtotal Ingreso Reply USD */}
                          <tr className="bg-amber-100 hover:bg-amber-100/80 transition-colors border-b border-amber-300 font-bold">
                            <td className="px-5 py-2.5 whitespace-nowrap sticky left-0 bg-amber-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[280px] min-w-[280px] max-w-[280px] text-amber-950 font-extrabold border-r border-amber-300 truncate">
                              Subtotal (Ingreso Reply USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fML = (mlSeller?.months[m.key]?.facturacion || 0);
                              const fAmz = (amzSeller?.months[m.key]?.facturacion || 0);
                              const feeML = Math.max(30000, fML * alicVal);
                              const feeAmz = Math.max(24000, fAmz * alicVal);
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const totUSD = tc > 0 ? (feeML + feeAmz) / tc : 0;
                              return (
                                <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l font-mono text-[11px] font-black text-amber-950 bg-amber-100">
                                  US$ {totUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>

                          {/* Botmaker Fijo Marca USD 200 */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] text-slate-700 font-medium pl-8 border-r border-slate-200">
                              <div className="flex items-center justify-between w-full">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                                  <span>Botmaker (Costo Fijo Marca)</span>
                                </span>
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 ml-1">Fijo USD 200</span>
                              </div>
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px] text-slate-800 font-medium">
                                US$ 200.00
                              </td>
                            ))}
                          </tr>

                          {/* IVA 0% */}
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-400">
                            <td className="px-5 py-2 whitespace-nowrap sticky left-0 bg-white z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] w-[280px] min-w-[280px] max-w-[280px] border-r border-slate-200 pl-8 truncate">
                              IVA (0% Cuentas de México)
                            </td>
                            {filteredMonths.map(m => (
                              <td key={m.key} className="px-6 py-2 whitespace-nowrap text-right border-l font-mono text-[11px]">
                                $ 0
                              </td>
                            ))}
                          </tr>

                          {/* Total Factura Final USD */}
                          <tr className="bg-emerald-100 hover:bg-emerald-100/90 transition-colors font-black">
                            <td className="px-5 py-3 whitespace-nowrap sticky left-0 bg-emerald-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[280px] min-w-[280px] max-w-[280px] text-emerald-950 font-black border-r border-emerald-400 border-b-2 border-slate-900 text-xs uppercase tracking-wide truncate">
                              TOTAL FACTURA FINAL NATURA MÉXICO (USD)
                            </td>
                            {filteredMonths.map(m => {
                              const tot = (mlSeller?.months[m.key]?.facturacion || 0) + (amzSeller?.months[m.key]?.facturacion || 0);
                              let alicVal = 0.0450;
                              if (tot >= 8000000) alicVal = 0.0200;
                              else if (tot >= 6000000) alicVal = 0.0250;
                              else if (tot >= 4500000) alicVal = 0.0275;
                              else if (tot >= 3500000) alicVal = 0.0300;
                              else if (tot >= 2500000) alicVal = 0.0325;
                              else if (tot >= 1800000) alicVal = 0.0350;
                              else if (tot >= 1250000) alicVal = 0.0375;
                              else if (tot >= 800000) alicVal = 0.0425;
                              else if (tot >= 700000) alicVal = 0.0450;
                              const fML = (mlSeller?.months[m.key]?.facturacion || 0);
                              const fAmz = (amzSeller?.months[m.key]?.facturacion || 0);
                              const feeML = Math.max(30000, fML * alicVal);
                              const feeAmz = Math.max(24000, fAmz * alicVal);
                              const tc = getRateToUSD('MXN', m.key) || 18.0;
                              const totUSD = tc > 0 ? (feeML + feeAmz) / tc : 0;
                              const finalFactura = totUSD + 200.0;
                              return (
                                <td key={m.key} className="px-6 py-3 whitespace-nowrap text-right border-l font-mono text-xs font-black text-emerald-950 bg-emerald-100 border-b-2 border-slate-900">
                                  US$ {finalFactura.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      );
                    }

                    // Renderizado estándar para los demás sellers (Pinturas Online, etc.)
                    return (
                      <tbody key={seller.id} className={`${sIdx > 0 ? 'border-t-8 border-slate-100' : ''}`}>
                        {/* Fila Cliente */}
                        <tr className="border-t-2 border-slate-900 bg-[#ff5100]">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-[#ff5100] z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] font-black text-white border-t-2 border-r border-slate-900 border-r-orange-600/30 w-[280px] min-w-[280px] max-w-[280px] truncate text-xs uppercase tracking-wide">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-white shrink-0"></span>
                              <span className="font-extrabold">{seller.name}</span>
                            </div>
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            return (
                              <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right font-bold border-t-2 border-l border-slate-900 ${isProj ? 'bg-[#ff5100]/90 text-white/95 border-l-orange-600/30' : 'bg-[#ff5100] text-white border-l-orange-600/30'}`}>
                                <span className="text-xs font-bold">{seller.name}</span>
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila Facturación Cliente (GMV) */}
                        <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-white z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium border-r border-slate-200 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            Ventas del Cliente (GMV)
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            const isConsolidatedUSD = currencyView === 'USD' || selectedCountry === 'ALL';
                            const isConsolidatedARS = currencyView === 'ARS';
                            const isMex = seller.name.includes('México') || selectedCountry === 'MX' || seller.name.includes('Avance') || seller.name.includes('Avon');
                            const isChl = seller.name.includes('Chile') || selectedCountry === 'CL';
                            const isCol = !isMex && (seller.name.includes('Colombia') || seller.name.includes('Disuiza') || seller.name.includes('Formex') || seller.name.includes('Natura'));
                            const gmvCurrency = isConsolidatedUSD
                              ? 'USD'
                              : isConsolidatedARS
                              ? 'ARS'
                              : isMex ? 'MXN' : (isCol ? 'COP' : (isChl ? 'CLP' : (mData?.originalMoneda || executiveKPIs?.currency || 'ARS')));
                            const showClpCustom = isChl && !isConsolidatedUSD && !isConsolidatedARS;
                            return (
                              <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right border-l ${isProj ? 'bg-orange-50/30 border-orange-100 text-orange-950' : 'border-slate-100 text-slate-800'}`}>
                                {mData ? (showClpCustom ? `$ ${Math.round(mData.facturacion).toLocaleString('es-CL')} CLP` : formatCurrency(mData.facturacion, gmvCurrency)) : '-'}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila Fee */}
                        <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-white z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)] text-slate-600 font-medium border-r border-slate-200 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            Fee Aplicado
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            return (
                              <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right border-l ${isProj ? 'bg-orange-50/30 border-orange-100 text-orange-950' : 'border-slate-100 text-slate-800'}`}>
                                {mData ? formatPercent(mData.fee) : '-'}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila Monto Servicio */}
                        <tr className="bg-slate-50/50 hover:bg-slate-100/50 transition-colors border-b border-slate-100">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-slate-50 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-slate-800 font-bold border-r border-slate-200 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            Monto Servicio
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            const cur = mData?.moneda || executiveKPIs?.currency;
                            return (
                              <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right font-semibold border-l ${isProj ? 'bg-orange-100/40 border-orange-100 text-orange-950' : 'border-slate-100 text-slate-900'}`}>
                                {mData ? formatCurrency(mData.montoServicio, cur) : '-'}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila Descuento Comercial (ej. Café Martínez -20%, Violetta Cosméticos -50%/-70%) */}
                        {Object.values(seller.months).some(m => ((m as any).descuento || 0) > 0) && (
                          <tr className="bg-rose-50/40 hover:bg-rose-50/70 transition-colors border-b border-rose-100">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-rose-100 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-rose-900 font-semibold border-r border-rose-200 w-[280px] min-w-[280px] max-w-[280px]">
                              <div className="flex items-center justify-between w-full">
                                <span>Descuento Comercial</span>
                                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-200 text-rose-800 ml-2">Pactado</span>
                              </div>
                            </td>
                            {filteredMonths.map(m => {
                              const mData = seller.months[m.key];
                              const isProj = mData?.isProjected;
                              const cur = mData?.moneda || executiveKPIs?.currency;
                              const dVal = (mData as any)?.descuento || 0;
                              const pct = mData?.montoServicio && dVal > 0 ? Math.round((dVal / mData.montoServicio) * 100) : 0;
                              return (
                                <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right font-bold border-l ${isProj ? 'bg-orange-50/40 border-orange-100 text-rose-700' : 'border-rose-100 text-rose-600'}`}>
                                  {dVal > 0 ? (
                                    <div className="flex flex-col items-end">
                                      <span>-{formatCurrency(dVal, cur)}</span>
                                      <span className="text-[9px] font-mono text-rose-500 font-normal">(-{pct}%)</span>
                                    </div>
                                  ) : '-'}
                                </td>
                              );
                            })}
                          </tr>
                        )}

                        {/* Fila Botmaker (fila aparte después de Subtotal) */}
                        {Object.values(seller.months).some(m => (m.botmaker || 0) > 0) && (
                          <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100">
                            <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-white z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-slate-700 font-medium border-r border-slate-200 w-[280px] min-w-[280px] max-w-[280px]">
                              <div className="flex items-center justify-between w-full">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                                  <span>Botmaker</span>
                                </span>
                                <span className="text-[10px] font-semibold text-slate-400">Licencia</span>
                              </div>
                            </td>
                            {filteredMonths.map(m => {
                              const mData = seller.months[m.key];
                              const isProj = mData?.isProjected;
                              const cur = mData?.moneda || executiveKPIs?.currency;
                              const bm = mData?.botmaker || 0;
                              return (
                                <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right border-l font-medium ${isProj ? 'bg-orange-50/30 border-orange-100 text-orange-950' : 'border-slate-100 text-slate-700'}`}>
                                  {bm > 0 ? formatCurrency(bm, cur) : '-'}
                                </td>
                              );
                            })}
                          </tr>
                        )}

                        {/* Fila Subtotal (Ingreso Reply) */}
                        <tr className="bg-blue-100 font-bold">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-blue-100 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-blue-950 font-black border-r border-blue-200 border-t-2 border-b-2 border-slate-900 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            Subtotal (Ingreso Reply)
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            const cur = mData?.moneda || executiveKPIs?.currency;
                            return (
                              <td key={m.key} className={`px-6 py-2.5 whitespace-nowrap text-right font-black border-l border-t-2 border-b-2 border-slate-900 ${isProj ? 'bg-orange-50 border-orange-200 text-orange-950' : 'border-blue-200 text-blue-950 bg-blue-50/90'}`}>
                                {mData ? formatCurrency(mData.subtotal, cur) : '-'}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila IVA */}
                        <tr className="bg-white hover:bg-slate-50 transition-colors border-b border-slate-100 text-slate-500">
                          <td className="px-6 py-2.5 whitespace-nowrap sticky left-0 bg-white z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-slate-500 border-r border-slate-200 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            IVA (Débito Fiscal)
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const cur = mData?.moneda || executiveKPIs?.currency;
                            return (
                              <td key={m.key} className="px-6 py-2.5 whitespace-nowrap text-right border-l border-slate-100">
                                {mData ? formatCurrency(mData.iva, cur) : '-'}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Fila Total Factura */}
                        <tr className="bg-emerald-50/40 hover:bg-emerald-50/60 transition-colors font-black">
                          <td className="px-6 py-3 whitespace-nowrap sticky left-0 bg-emerald-50 z-20 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] text-emerald-950 font-black border-r border-emerald-200 border-b-2 border-slate-900 w-[280px] min-w-[280px] max-w-[280px] truncate">
                            Total Factura
                          </td>
                          {filteredMonths.map(m => {
                            const mData = seller.months[m.key];
                            const isProj = mData?.isProjected;
                            const cur = mData?.moneda || executiveKPIs?.currency;
                            return (
                              <td key={m.key} className={`px-6 py-3 whitespace-nowrap text-right font-black border-l border-b-2 border-slate-900 ${isProj ? 'bg-orange-100/50 text-orange-950 border-orange-200' : 'border-emerald-100 text-emerald-900'}`}>
                                {mData ? formatCurrency(mData.total, cur) : '-'}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    );
                  });
                })()}

                {/* ========================================================= */}
                {/* PIE DE TABLA CONSOLIDADO: DESGLOSE DE LIQUIDACIÓN COMPLETO */}
                {/* ========================================================= */}
                <tfoot className="sticky bottom-0 z-20 shadow-xl border-t-2 border-slate-300">
                  {/* Fila Total GMV */}
                  <tr className="bg-slate-100 text-slate-700 font-bold text-xs border-b border-slate-200">
                    <td className="px-6 py-2.5 sticky left-0 bg-slate-100 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-slate-200">
                      TOTAL VENTAS DE LA CARTERA (GMV {selectedCountry === 'CO' ? 'COP' : (selectedCountry === 'CL' ? 'USD' : groupedData[selectedCountry]?.country.currency)})
                    </td>
                    {filteredMonths.map(m => (
                      <td key={m.key} className="px-6 py-2.5 text-right font-mono border-l border-slate-200 whitespace-nowrap">
                        {formatCurrency(detailedCountryTotals[m.key]?.gmv || 0, selectedCountry === 'CO' ? 'COP' : executiveKPIs?.currency)}
                      </td>
                    ))}
                  </tr>

                  {/* Fila Total Monto Servicio */}
                  <tr className="bg-slate-50 text-slate-800 font-bold text-xs border-b border-slate-200">
                    <td className="px-6 py-2.5 sticky left-0 bg-slate-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-slate-200">
                      TOTAL MONTO SERVICIO (FEE DE GESTIÓN)
                    </td>
                    {filteredMonths.map(m => (
                      <td key={m.key} className="px-6 py-2.5 text-right font-mono border-l border-slate-200 whitespace-nowrap text-blue-900">
                        {formatCurrency(detailedCountryTotals[m.key]?.montoServicio || 0, executiveKPIs?.currency)}
                      </td>
                    ))}
                  </tr>

                  {/* Fila Total Botmaker (si hay en el país) - ubicado después del Subtotal Reply */}
                  {Object.values(detailedCountryTotals).some(t => t.botmaker > 0) && (
                    <tr className="bg-slate-50 text-slate-700 font-medium text-xs border-b border-slate-200">
                      <td className="px-6 py-2.5 sticky left-0 bg-slate-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-slate-200">
                        TOTAL BOTMAKER (LICENCIAS)
                      </td>
                      {filteredMonths.map(m => (
                        <td key={m.key} className="px-6 py-2.5 text-right font-mono border-l border-slate-200 whitespace-nowrap text-indigo-700 font-semibold">
                          {detailedCountryTotals[m.key]?.botmaker > 0 ? formatCurrency(detailedCountryTotals[m.key]?.botmaker, executiveKPIs?.currency) : '-'}
                        </td>
                      ))}
                    </tr>
                  )}

                  {/* Fila Total Subtotal (Ingreso Genuino Reply) */}
                  <tr className="bg-blue-900 text-white font-black text-xs shadow-md">
                    <td className="px-6 py-3.5 sticky left-0 bg-blue-900 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.2)] border-r border-blue-800">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                        <span>TOTAL INGRESO NETO REPLY (SUBTOTAL)</span>
                      </div>
                    </td>
                    {filteredMonths.map(m => (
                      <td key={m.key} className="px-6 py-3.5 text-right font-mono font-black border-l border-blue-800 whitespace-nowrap text-emerald-400 text-xs">
                        {formatCurrency(detailedCountryTotals[m.key]?.subtotal || 0, executiveKPIs?.currency)}
                      </td>
                    ))}
                  </tr>

                  {/* Fila Total IVA */}
                  <tr className="bg-slate-100 text-slate-600 font-semibold text-xs border-b border-slate-200">
                    <td className="px-6 py-2.5 sticky left-0 bg-slate-100 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-slate-200">
                      TOTAL IVA (DÉBITO FISCAL)
                    </td>
                    {filteredMonths.map(m => (
                      <td key={m.key} className="px-6 py-2.5 text-right font-mono border-l border-slate-200 whitespace-nowrap text-slate-500">
                        {formatCurrency(detailedCountryTotals[m.key]?.iva || 0, executiveKPIs?.currency)}
                      </td>
                    ))}
                  </tr>

                  {/* Fila Total Factura Final */}
                  <tr className="bg-slate-900 text-white font-extrabold text-xs">
                    <td className="px-6 py-3.5 sticky left-0 bg-slate-900 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.2)] border-r border-slate-800">
                      TOTAL GENERAL FACTURACIÓN A COBRAR
                    </td>
                    {filteredMonths.map(m => (
                      <td key={m.key} className="px-6 py-3.5 text-right font-mono font-black border-l border-slate-800 whitespace-nowrap text-white text-xs">
                        {formatCurrency(detailedCountryTotals[m.key]?.total || 0, executiveKPIs?.currency)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="p-6 bg-slate-50/50 flex-1 overflow-y-auto max-h-[calc(100vh-210px)] min-h-[650px] border-t border-slate-100">
              {allSellers.length === 0 ? (
                <div className="p-12 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">
                  <p className="text-sm font-semibold">No se encontraron cuentas para el filtro seleccionado.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
                  {(() => {
                    let hasRenderedNewsan = false;
                    let hasRenderedNewsanChile = false;
                    let hasRenderedAxo = false;
                    let hasRenderedEvacol = false;
                    let hasRenderedNaturaMX = false;
                    let hasRenderedSodaStream = false;

                    return allSellers.map((seller) => {
                      const isNewsan = seller.name.toLowerCase().includes('newsan');
                      const isNewsanAR = isNewsan && (selectedCountry === 'AR' || seller.name.toLowerCase().includes('argentina') || seller.id === '256189964' || seller.id === '989595440');
                      const isNewsanCL = isNewsan && (selectedCountry === 'CL' || seller.name.toLowerCase().includes('chile'));
                      const isAxo = seller.name.toLowerCase().includes('axo') || seller.id === 'axo_ck' || seller.id === 'axo_th' || seller.id === '550082876' || seller.id === '765606810' || seller.id === '938333830' || seller.id === '998163061';
                      const isEvacol = seller.name.toLowerCase().includes('evacol');
                      const isEvacolCO = (isEvacol && !seller.name.includes('USA') && !seller.name.includes('México') && !seller.name.includes('Mexico')) || ['2219963574', '928666257', '928424062', '928424063'].includes(seller.id);
                      const isNaturaMX = (seller.name.toLowerCase().includes('natura') && (selectedCountry === 'MX' || seller.name.toLowerCase().includes('méxico') || seller.name.toLowerCase().includes('mexico') || seller.id === '2539005925' || seller.id === '2539005926'));
                      const isSodaStreamAccount = seller.id === '430009374' || seller.name.toLowerCase().includes('soda stream');

                      if (isNewsanCL) {
                        if (hasRenderedNewsanChile) return null;
                        hasRenderedNewsanChile = true;
                      } else if (isSodaStreamAccount) {
                        if (hasRenderedSodaStream) return null;
                        hasRenderedSodaStream = true;
                      } else if (isNewsanAR) {
                        if (hasRenderedNewsan) return null;
                        hasRenderedNewsan = true;
                      } else if (isAxo) {
                        if (hasRenderedAxo) return null;
                        hasRenderedAxo = true;
                      } else if (isEvacolCO) {
                        if (hasRenderedEvacol) return null;
                        hasRenderedEvacol = true;
                      } else if (isNaturaMX) {
                        if (hasRenderedNaturaMX) return null;
                        hasRenderedNaturaMX = true;
                      }

                      const curData = getSellerMonthConcepts(seller, activeCardMonthKey);
                      const prevData = prevRealMonthKey ? getSellerMonthConcepts(seller, prevRealMonthKey) : null;

                      const diffGMV = prevData && prevData.gmv > 0 && curData.gmv > 0
                        ? ((curData.gmv - prevData.gmv) / prevData.gmv) * 100
                        : null;

                      const diffSubtotal = prevData && prevData.subtotal > 0 && curData.subtotal > 0
                        ? ((curData.subtotal - prevData.subtotal) / prevData.subtotal) * 100
                        : null;

                      const diffTotal = prevData && prevData.total > 0 && curData.total > 0
                        ? ((curData.total - prevData.total) / prevData.total) * 100
                        : null;

                      const sellerCountryCode = selectedCountry === 'ALL' 
                        ? (sellersMap[seller.id]?.code || (seller.name.includes('Chile') ? 'CL' : seller.name.includes('México') ? 'MX' : seller.name.includes('Colombia') ? 'CO' : 'AR')) 
                        : selectedCountry;

                      return (
                        <div 
                          key={`card-${seller.id}`} 
                          className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between hover:shadow-md transition-shadow"
                        >
                          {/* Cabecera Card - Naranja Reply #ff5100 */}
                          <div className="bg-[#ff5100] text-white px-4 py-3 border-t-2 border-slate-900 shadow-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <CountryFlag code={sellerCountryCode} size="sm" />
                                  <h3 className="font-black text-sm text-white tracking-tight truncate" title={curData.title}>
                                    {curData.title}
                                  </h3>
                                </div>
                                {curData.subtitle && (
                                  <span className="inline-block mt-1 text-[9px] bg-black/25 text-white font-bold px-2 py-0.5 rounded shadow-2xs">
                                    {curData.subtitle}
                                  </span>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <span className="text-[10px] font-black uppercase tracking-wider bg-black/20 px-2 py-0.5 rounded text-white inline-block">
                                  {curData.currency}
                                </span>
                                <span className="text-[9px] text-white/90 font-medium block mt-1">
                                  {monthsList.find(m => m.key === activeCardMonthKey)?.shortLabel || activeCardMonthKey}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Conceptos del mes */}
                          <div className="p-4 bg-white flex-1 space-y-2">
                            {curData.rows.map((r: any, rIdx: number) => (
                              <div key={rIdx} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-b-0">
                                <span className="text-slate-600 font-medium">{r.label}</span>
                                <span className="font-mono font-semibold text-slate-900 text-right">{r.val}</span>
                              </div>
                            ))}

                            {/* Subtotal (Ingreso Reply) con líneas negras marcadas arriba y abajo */}
                            <div className="mt-3 py-2.5 px-3 bg-blue-100/70 border-t-2 border-b-2 border-slate-900 text-blue-950 flex items-center justify-between">
                              <div className="flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                                <span className="font-black text-xs">Subtotal (Ingreso Reply)</span>
                              </div>
                              <span className="font-mono font-black text-sm text-blue-950">
                                {formatCurrency(curData.subtotal, curData.currency)}
                              </span>
                            </div>

                            {/* IVA */}
                            <div className="py-1 px-1 flex items-center justify-between text-slate-500 text-xs">
                              <span>IVA (Débito Fiscal)</span>
                              <span className="font-mono font-medium">
                                {formatCurrency(curData.iva, curData.currency)}
                              </span>
                            </div>

                            {/* Total Factura con línea negra abajo */}
                            <div className="py-2.5 px-3 bg-emerald-50/70 border-b-2 border-slate-900 text-emerald-950 flex items-center justify-between">
                              <span className="font-black text-xs uppercase tracking-wide">Total Factura</span>
                              <span className="font-mono font-black text-sm text-emerald-950">
                                {formatCurrency(curData.total, curData.currency)}
                              </span>
                            </div>
                          </div>

                          {/* Footer: Comparativa MoM vs Mes Anterior Real */}
                          <div className="p-3.5 bg-slate-50 border-t border-slate-100">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-1 text-[10px] font-bold text-slate-700 uppercase tracking-wider">
                                <TrendingUp size={12} className="text-[#ff5100]" />
                                <span>MoM vs {monthsList.find(m => m.key === prevRealMonthKey)?.shortLabel || prevRealMonthKey || 'anterior'}</span>
                              </div>
                              <span className="text-[9px] text-slate-400 font-medium lowercase">vs mes anterior real</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {renderMoMBadge(diffGMV, 'Ventas GMV')}
                              {renderMoMBadge(diffSubtotal, 'Ingreso Reply')}
                              {renderMoMBadge(diffTotal, 'Total Factura')}
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  )}
</div>
);
}

export default function MetasFacturacionPage() {
  return (
    <Suspense fallback={
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center flex-1 flex flex-col items-center justify-center">
        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-sm font-semibold text-slate-700">Cargando Metas de Facturación...</p>
      </div>
    }>
      <MetasFacturacionContent />
    </Suspense>
  );
}


export function DirectoryLiquidation({ sellerId }: { sellerId: string }) {
  return (
    <Suspense fallback={<p>Cargando liquidación…</p>}>
      <MetasFacturacionContent key={sellerId} directorySellerId={sellerId} />
    </Suspense>
  );
}
