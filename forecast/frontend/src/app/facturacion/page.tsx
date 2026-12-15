'use client';

import { useEffect, useState, useMemo, Fragment, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';
import { 
  ArrowUpRight, 
  ArrowDownRight, 
  BarChart as LucideBarChart, 
  Globe, 
  DollarSign, 
  Coins, 
  Filter, 
  Search, 
  ChevronDown, 
  ChevronRight, 
  TrendingUp, 
  Building2, 
  Sparkles,
  Layers,
  CheckCircle2,
  Check,
  Edit3,
  History,
  Lock,
  X,
  AlertCircle,
  Clock,
  ShieldCheck,
  Sliders
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer, 
  Cell, 
  ReferenceLine 
} from 'recharts';
import { convertCurrency, formatMoney, getRateToUSD } from '@/lib/exchangeRates';
import { useCurrentGmv } from '@/lib/useCurrentGmv';
import CurrentGmvNotice from '@/components/CurrentGmvNotice';
import { useExchangeRates } from '@/context/ExchangeRateContext';
import TableExportButton from '@/components/TableExportButton';
import AuditTooltip from '@/components/AuditTooltip';
import { useAuth } from '@/context/AuthContext';
import { ExportData } from '@/lib/exportUtils';
import PeriodFilterSelector from '@/components/PeriodFilterSelector';
import { PeriodFilterOption, getRolling24MonthsRange, filterPeriodosList } from '@/lib/periodFilterUtils';
import CountryFlag from '@/components/CountryFlag';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Configuración de metadatos por país
interface CountryConfig {
  code: string;
  name: string;
  flag: string;
  defaultCurrency: string;
}

const COUNTRY_CONFIG: Record<string, CountryConfig> = {
  'AR': { code: 'AR', name: 'Argentina', flag: '🇦🇷', defaultCurrency: 'ARS' },
  'CO': { code: 'CO', name: 'Colombia', flag: '🇨🇴', defaultCurrency: 'COP' },
  'CL': { code: 'CL', name: 'Chile', flag: '🇨🇱', defaultCurrency: 'CLP' },
  'MX': { code: 'MX', name: 'México', flag: '🇲🇽', defaultCurrency: 'MXN' },
  'US': { code: 'US', name: 'Estados Unidos', flag: '🇺🇸', defaultCurrency: 'USD' },
};

function getCountryCode(seller: any): string {
  const p = (seller.codigo_pais || seller.pais || '').toUpperCase().trim();
  if (p === 'CO' || p.includes('COLOMBIA')) return 'CO';
  if (p === 'CL' || p.includes('CHILE')) return 'CL';
  if (p === 'MX' || p.includes('MEXICO') || p.includes('MÉXICO')) return 'MX';
  if (p === 'US' || p === 'USA' || p.includes('ESTADOS UNIDOS')) return 'US';
  return 'AR';
}

function getDefaultCurrencyForCountry(countryCode: string): string {
  return COUNTRY_CONFIG[countryCode]?.defaultCurrency || 'ARS';
}

// Cache en memoria para navegación instantánea (0ms) entre vistas
let facturacionCache: {
  sellers: any[];
  facturacion: any[];
  estMensual: any[];
  estDiaria: any[];
  timestamp: number;
} | null = null;

export default function FacturacionPage() {
  const { rates } = useExchangeRates();
  const { user, role, isPropietario, isDirectivo, isAdministracion } = useAuth();
  const canEdit = isPropietario || isDirectivo || isAdministracion || user?.email === 'matias.molesini@replylatam.com';

  // Estados de auditoría y edición inline de proyecciones GMV
  const [gmvAuditLog, setGmvAuditLog] = useState<any[]>([]);
  const [showGmvAuditModal, setShowGmvAuditModal] = useState(false);
  const [gmvAuditFilterTerm, setGmvAuditFilterTerm] = useState('');
  const [editingGmvCell, setEditingGmvCell] = useState<{ sellerId: string; periodo: string } | null>(null);
  const [editGmvValue, setEditGmvValue] = useState('');
  const [savingGmvKey, setSavingGmvKey] = useState<string | null>(null);
  const [justSavedGmvKey, setJustSavedGmvKey] = useState<string | null>(null);
  const [gmvSaveError, setGmvSaveError] = useState<string | null>(null);
  const [confirmGmvDialog, setConfirmGmvDialog] = useState<{
    sellerId: string;
    sellerName: string;
    periodo: string;
    numInput: number;
    rowMonedaOrigen: string;
    displayMoneda: string;
    currentEstado?: string;
  } | null>(null);
  const editGmvInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingGmvCell && editGmvInputRef.current) {
      editGmvInputRef.current.focus();
      editGmvInputRef.current.select();
    }
  }, [editingGmvCell]);

  // Cargar auditoría de GMV y suscribirse a Realtime
  const fetchGmvAudit = async () => {
    try {
      const res = await fetch('/api/facturacion', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json.auditLog) setGmvAuditLog(json.auditLog);
      }
    } catch (e) {
      console.warn('Error fetching /api/facturacion:', e);
    }
  };

  useEffect(() => {
    fetchGmvAudit();

    const channel = supabase
      .channel('facturacion-realtime-sub')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'facturacion' }, () => {
        supabase
          .from('facturacion')
          .select('seller_id, periodo, valor_facturado, estado')
          .order('periodo', { ascending: true })
          .range(0, 4999)
          .then(({ data }) => {
            if (data) {
              setRawFacturacion(data);
              if (facturacionCache) facturacionCache.facturacion = data;
            }
          });
        fetchGmvAudit();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fact_metricas_operativas' }, (payload: any) => {
        const row = payload.new || {};
        if (row.tipo_metrica === 'GMV_AUDIT') {
          fetchGmvAudit();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Manejo de edición inline (Opción B: Confirmación modal al presionar Enter)
  const handleStartEditGmv = (sellerId: string, periodo: string, currentVal: number, currentEstado?: string) => {
    if (!canEdit) return;
    setEditingGmvCell({ sellerId, periodo });
    setEditGmvValue(currentVal !== undefined && currentVal !== null ? String(currentVal) : '');
    setGmvSaveError(null);
  };

  const handleCancelEditGmv = () => {
    setEditingGmvCell(null);
    setEditGmvValue('');
  };

  // Solicitar guardado (Abre el diálogo modal de confirmación Opción B)
  const handleRequestSaveGmv = (
    sellerId: string, 
    sellerName: string, 
    periodo: string, 
    rowMonedaOrigen: string, 
    displayMoneda: string, 
    currentEstado?: string
  ) => {
    const cleanStr = editGmvValue.replace(',', '.').trim();
    const numInput = parseFloat(cleanStr);

    if (isNaN(numInput) || numInput < 0) {
      setGmvSaveError('Ingresá un monto de ventas válido mayor o igual a 0.');
      return;
    }

    setEditingGmvCell(null);
    setEditGmvValue('');
    setConfirmGmvDialog({
      sellerId,
      sellerName,
      periodo,
      numInput,
      rowMonedaOrigen,
      displayMoneda,
      currentEstado: currentEstado || (periodo < currentPeriodoMes ? 'REAL' : 'PROYECTADO')
    });
  };

  // Ejecutar el guardado con el estado seleccionado en el modal (REAL o PROYECTADO)
  const handleExecuteSaveGmv = async (targetEstado: 'REAL' | 'PROYECTADO') => {
    if (!confirmGmvDialog) return;
    const { sellerId, periodo, numInput, rowMonedaOrigen } = confirmGmvDialog;
    setConfirmGmvDialog(null);

    // Convertir el monto ingresado en pantalla a la moneda nativa del seller
    let rawNewVal = numInput;
    if (currencyView === 'USD' && rowMonedaOrigen !== 'USD') {
      rawNewVal = convertCurrency(numInput, 'USD', rowMonedaOrigen, periodo);
    } else if (currencyView === 'ARS' && rowMonedaOrigen !== 'ARS') {
      rawNewVal = convertCurrency(numInput, 'ARS', rowMonedaOrigen, periodo);
    }

    const cellKey = `${sellerId}_${periodo}`;
    setSavingGmvKey(cellKey);
    setGmvSaveError(null);

    // Optimistic UI en estado local
    const prevFact = [...rawFacturacion];
    const sid = parseInt(sellerId, 10);
    const normP = periodo.length === 7 ? `${periodo}-01` : periodo;

    const nextFact = rawFacturacion.map(f => {
      if (f.seller_id === sid && f.periodo.startsWith(periodo.substring(0, 7))) {
        return { ...f, valor_facturado: rawNewVal, estado: targetEstado };
      }
      return f;
    });

    // Si la fila no existía en memoria, agregarla
    const existsInFact = nextFact.some(f => f.seller_id === sid && f.periodo.startsWith(periodo.substring(0, 7)));
    if (!existsInFact) {
      nextFact.push({
        seller_id: sid,
        periodo: normP,
        valor_facturado: rawNewVal,
        estado: targetEstado,
        variacion_mensual: 0
      });
    }

    setRawFacturacion(nextFact);
    if (facturacionCache) facturacionCache.facturacion = nextFact;

    try {
      const userEmail = user?.email || 'matias.molesini@replylatam.com';
      const res = await fetch('/api/facturacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seller_id: sid,
          periodo: normP,
          nuevo_valor: rawNewVal,
          nuevo_estado: targetEstado,
          usuario_email: userEmail,
          userRole: role || (isPropietario ? 'propietario' : isDirectivo ? 'directivo' : 'administracion')
        })
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setRawFacturacion(prevFact);
        if (facturacionCache) facturacionCache.facturacion = prevFact;
        setGmvSaveError(json.error || 'Error al persistir la facturación/proyección de ventas.');
      } else {
        setJustSavedGmvKey(cellKey);
        setTimeout(() => setJustSavedGmvKey(null), 2500);
        fetchGmvAudit();
      }
    } catch (e: any) {
      setRawFacturacion(prevFact);
      if (facturacionCache) facturacionCache.facturacion = prevFact;
      setGmvSaveError(e.message || 'Error de red.');
    } finally {
      setSavingGmvKey(null);
    }
  };

  const handleKeyDownGmv = (
    e: React.KeyboardEvent, 
    sellerId: string, 
    sellerName: string, 
    periodo: string, 
    rowMonedaOrigen: string, 
    displayMoneda: string, 
    currentEstado?: string
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleRequestSaveGmv(sellerId, sellerName, periodo, rowMonedaOrigen, displayMoneda, currentEstado);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleCancelEditGmv();
    }
  };
  // Datos crudos de Supabase (inicializados desde caché si existe para render instantáneo)
  const [rawSellers, setRawSellers] = useState<any[]>(() => facturacionCache?.sellers || []);
  const [rawFacturacion, setRawFacturacion] = useState<any[]>(() => facturacionCache?.facturacion || []);
  const [loading, setLoading] = useState(() => !facturacionCache);

  // Estados de control y visualización
  // 'USD' = Unificado en Dólares (estándar para comparar sin distorsión)
  // 'ORIGINAL' = Moneda local original de cada cuenta (ARS, COP, CLP, MXN, USD)
  // 'ARS' = Unificado en Pesos Argentinos
  const [currencyView, setCurrencyView] = useState<'USD' | 'ORIGINAL' | 'ARS'>('USD');
  const [selectedCountryFilter, setSelectedCountryFilter] = useState<string>('ALL');
  const [variationType, setVariationType] = useState<'monthly' | 'yearly'>('monthly');
  const [valueType, setValueType] = useState<'absolute' | 'relative'>('absolute');
  const [selectedSeller, setSelectedSeller] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [collapsedCountries, setCollapsedCountries] = useState<Record<string, boolean>>({});
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterOption>('24M');
  const range24M = useMemo(() => getRolling24MonthsRange(), []);

  // Estacionalidad y Proyecciones Dinámicas ML
  const [estMensual, setEstMensual] = useState<any[]>(() => facturacionCache?.estMensual || []);
  const [estDiaria, setEstDiaria] = useState<any[]>(() => facturacionCache?.estDiaria || []);
  const { period: currentPeriodoMes, bySeller: seguimientoDiarioMap, closedBySeller, error: gmvError } = useCurrentGmv();

  useEffect(() => {
    async function fetchData() {
      // Si no hay cache, mostramos loading inicial
      if (!facturacionCache) {
        setLoading(true);
      }
      try {
        // Ejecución concurrente en paralelo (Promise.all) con selección de columnas optimizada
        const [sellersRes, factRes, estMensualRes, estDiariaRes] = await Promise.all([
          supabase
            .from('dim_sellers')
            .select('*'),
          supabase
            .from('facturacion')
            .select('seller_id, periodo, valor_facturado, estado')
            .order('periodo', { ascending: true })
            .range(0, 4999),
          supabase
            .from('estacionalidad_mensual')
            .select('seller_id, mes, indice_peso'),
          supabase
            .from('estacionalidad_diaria')
            .select('seller_id, tipo, llave, indice_peso')
        ]);

        if (sellersRes.error) console.error('Error sellers:', sellersRes.error);
        if (factRes.error) console.error('Error facturacion:', factRes.error);

        const sellersData = sellersRes.data || [];
        const factData = factRes.data || [];
        const estMensualData = estMensualRes.data || [];
        const estDiariaData = estDiariaRes.data || [];

        // Guardar en cache en memoria
        facturacionCache = {
          sellers: sellersData,
          facturacion: factData,
          estMensual: estMensualData,
          estDiaria: estDiariaData,
          timestamp: Date.now()
        };

        setRawSellers(sellersData);
        setRawFacturacion(factData);
        setEstMensual(estMensualData);
        setEstDiaria(estDiariaData);
      } catch (err) {
        console.error('Error global cargando datos:', err);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, []);

  // Formato de nombre de mes para columnas y tooltips
  const formatMonthStr = (p: string) => {
    const d = new Date(p + "T12:00:00");
    let mStr = d.toLocaleDateString("es-AR", { month: "short", year: "numeric" });
    return mStr.charAt(0).toUpperCase() + mStr.slice(1);
  };

  // Mapeo de sellers y cálculo multimoneda reactivo
  const processedData = useMemo(() => {
    const sellersMap: Record<string, any> = {};
    rawSellers.forEach((s: any) => {
      // Newsan Tienda Web (989595440) se liquida exclusivamente por sesiones y horas extra, no tiene facturación bruta de marketplace
      if (String(s.id_seller) === '989595440' || s.nombre_seller?.toLowerCase().includes('tienda web')) {
        return;
      }
      const cCode = getCountryCode(s);
      const moneda = s.moneda || getDefaultCurrencyForCountry(cCode);
      const sid = String(s.id_seller);
      const isTrademedical = sid === '983474076' || s.nombre_seller?.toLowerCase().includes('trademedical');
      const isAbarka = sid === '173637868' || s.nombre_seller?.toLowerCase().includes('abarka');
      const isGeat = sid === '26458937' || s.nombre_seller?.toLowerCase() === 'geat';
      const fechaIngreso = s.fecha_ingreso || (isTrademedical ? '2026-08-01' : isAbarka ? '2026-07-01' : null);
      const fechaEgreso = s.fecha_egreso || (isGeat ? '2026-11-03' : (isTrademedical || isAbarka ? '2026-09-30' : null));
      const isBaja = s.estado === false || isTrademedical || isAbarka || isGeat || (!!fechaEgreso && new Date(fechaEgreso + 'T23:59:59') <= new Date());

      sellersMap[s.id_seller] = {
        id: s.id_seller,
        name: s.nombre_seller,
        pais: cCode,
        moneda: moneda,
        estado: s.estado,
        fechaIngreso,
        fechaEgreso,
        isBaja
      };
    });

    const periodosSet = new Set<string>();
    const rawMap: Record<string, Record<string, number>> = {};
    const rawStateMap: Record<string, Record<string, string>> = {};

    rawFacturacion.forEach((row: any) => {
      periodosSet.add(row.periodo);
      const sId = String(row.seller_id);
      if (!rawMap[sId]) rawMap[sId] = {};
      if (!rawStateMap[sId]) rawStateMap[sId] = {};
      rawMap[sId][row.periodo] = Number(row.valor_facturado) || 0;
      rawStateMap[sId][row.periodo] = row.estado || 'REAL';
    });

    // Dinamización en vivo del mes corriente con seguimiento diario de Mercado Libre
    for (const [sId, value] of Object.entries(closedBySeller)) {
      (rawMap[sId] ??= {})[currentPeriodoMes] = value;
      (rawStateMap[sId] ??= {})[currentPeriodoMes] = 'REAL';
      periodosSet.add(currentPeriodoMes);
    }
    Object.keys(seguimientoDiarioMap).forEach(sId => {
      const segItem = seguimientoDiarioMap[sId];
      if (segItem && segItem.proyeccion_fin_mes != null) {
        if (!rawMap[sId]) rawMap[sId] = {};
        if (!rawStateMap[sId]) rawStateMap[sId] = {};
        // Solo aplicar si el mes no está cerrado como REAL
        if (rawStateMap[sId][currentPeriodoMes] !== 'REAL') {
          periodosSet.add(currentPeriodoMes);
          rawMap[sId][currentPeriodoMes] = Math.round(Number(segItem.proyeccion_fin_mes));
          rawStateMap[sId][currentPeriodoMes] = 'PROYECTADO';
        }
      }
    });

    const sortedPeriodos = Array.from(periodosSet).sort();

    // Precalcular mapa de período previo YoY para optimizar rendimiento O(1)
    const prevYearMap: Record<string, string> = {};
    sortedPeriodos.forEach(p => {
      const [y, m, d] = p.split('-');
      prevYearMap[p] = `${parseInt(y, 10) - 1}-${m}-${d}`;
    });

    // Determinar moneda de salida para un seller
    const getTargetCurrency = (sellerMoneda: string) => {
      if (currencyView === 'ORIGINAL') return sellerMoneda;
      return currencyView; // 'USD' o 'ARS'
    };

    // Estructurar sellers con sus valores convertidos
    const sellersGroups: Record<string, any> = {};

    Object.keys(sellersMap).forEach(sId => {
      const sInfo = sellersMap[sId];
      const targetCur = getTargetCurrency(sInfo.moneda);

      const sObj = {
        sellerId: sId,
        sellerName: sInfo.name,
        countryCode: sInfo.pais,
        countryName: COUNTRY_CONFIG[sInfo.pais]?.name || sInfo.pais,
        countryFlag: COUNTRY_CONFIG[sInfo.pais]?.flag || '🏳️',
        monedaOrigen: sInfo.moneda,
        monedaDisplay: targetCur,
        fechaIngreso: sInfo.fechaIngreso,
        fechaEgreso: sInfo.fechaEgreso,
        isBaja: sInfo.isBaja,
        months: {} as Record<string, any>,
        maxVal: 1,
        totalPeriodos: 0
      };

      let prevVal = 0;
      let maxVal = 0;

      sortedPeriodos.forEach(p => {
        const rawVal = rawMap[sId]?.[p];
        if (rawVal !== undefined && rawVal !== null) {
          // Conversión de moneda
          const displayVal = convertCurrency(rawVal, sInfo.moneda, targetCur, p);
          if (displayVal > maxVal) maxVal = displayVal;
          sObj.totalPeriodos += displayVal;

          // Variación mensual
          const varM = prevVal > 0 ? (displayVal - prevVal) / prevVal : 0;

          // Variación anual (YoY) optimizada
          const prevYearP = prevYearMap[p];
          const rawPrevYearVal = prevYearP ? rawMap[sId]?.[prevYearP] : undefined;
          let varA = 0;
          if (rawPrevYearVal && rawPrevYearVal > 0) {
            const displayPrevYearVal = convertCurrency(rawPrevYearVal, sInfo.moneda, targetCur, prevYearP);
            varA = displayPrevYearVal > 0 ? (displayVal - displayPrevYearVal) / displayPrevYearVal : 0;
          }

          const isCurrentProyMonth = p === currentPeriodoMes && rawStateMap[sId]?.[p] !== 'REAL';
          const segInfo = isCurrentProyMonth ? seguimientoDiarioMap[sId] : null;

          sObj.months[p] = {
            rawValor: rawVal,
            valor: displayVal,
            variacion_mensual: varM,
            variacion_anual: varA,
            estado: rawStateMap[sId]?.[p] || 'REAL',
            moneda: targetCur,
            seguimientoDiario: segInfo
          };

          prevVal = displayVal;
        } else {
          prevVal = 0;
        }
      });

      sObj.maxVal = Math.max(maxVal, 1);
      sellersGroups[sId] = sObj;
    });

    // Agrupar por país
    const countriesData: Record<string, {
      country: CountryConfig;
      sellers: any[];
      monthlyTotals: Record<string, number>;
      monthlyVarM: Record<string, number>;
      grandTotal: number;
    }> = {};

    Object.values(COUNTRY_CONFIG).forEach(c => {
      countriesData[c.code] = {
        country: c,
        sellers: [],
        monthlyTotals: {},
        monthlyVarM: {},
        grandTotal: 0
      };
    });

    Object.values(sellersGroups).forEach(seller => {
      if (countriesData[seller.countryCode]) {
        countriesData[seller.countryCode].sellers.push(seller);
      }
    });

    // Calcular subtotales por país
    Object.keys(countriesData).forEach(cCode => {
      const cData = countriesData[cCode];
      cData.sellers.sort((a, b) => a.sellerName.localeCompare(b.sellerName));

      let prevSubtotal = 0;
      sortedPeriodos.forEach(p => {
        let monthSubtotal = 0;
        cData.sellers.forEach(s => {
          const mCell = s.months[p];
          if (mCell && mCell.valor) {
            monthSubtotal += mCell.valor;
          }
        });
        cData.monthlyTotals[p] = monthSubtotal;
        cData.grandTotal += monthSubtotal;

        if (prevSubtotal > 0 && monthSubtotal > 0) {
          cData.monthlyVarM[p] = (monthSubtotal - prevSubtotal) / prevSubtotal;
        } else {
          cData.monthlyVarM[p] = 0;
        }
        prevSubtotal = monthSubtotal;
      });
    });

    // Totales Globales Consolidados (en la moneda seleccionada, o forzada a USD si es ORIGINAL)
    const globalCurrency = currencyView === 'ORIGINAL' ? 'USD' : currencyView;
    const globalMonthlyTotals: Record<string, number> = {};
    const globalMonthlyVarM: Record<string, number> = {};
    let globalGrandTotal = 0;

    let prevGlobalTotal = 0;
    sortedPeriodos.forEach(p => {
      let mTotal = 0;
      Object.values(sellersGroups).forEach(s => {
        const rawVal = rawMap[s.sellerId]?.[p];
        if (rawVal) {
          const valInGlobal = convertCurrency(rawVal, s.monedaOrigen, globalCurrency, p);
          mTotal += valInGlobal;
        }
      });
      globalMonthlyTotals[p] = mTotal;
      globalGrandTotal += mTotal;

      if (prevGlobalTotal > 0 && mTotal > 0) {
        globalMonthlyVarM[p] = (mTotal - prevGlobalTotal) / prevGlobalTotal;
      } else {
        globalMonthlyVarM[p] = 0;
      }
      prevGlobalTotal = mTotal;
    });

    // Construir dataset para el gráfico apilado o individual
    const isSingleSeller = Boolean(selectedSeller);
    let chartSellerNames: string[] = [];
    let topSellers: any[] = [];
    let otherSellers: any[] = [];
    let needsGrouping = false;

    if (isSingleSeller) {
      const found = Object.values(sellersGroups).find(s => s.sellerName === selectedSeller);
      if (found) {
        topSellers = [found];
        chartSellerNames = [selectedSeller!];
      }
    } else {
      // Si hay un país seleccionado en el filtro rápido, graficamos los sellers de ese país; sino todos
      const chartSellersList = Object.values(sellersGroups).filter(s => {
        if (selectedCountryFilter !== 'ALL' && s.countryCode !== selectedCountryFilter) return false;
        if (searchTerm.trim() && !s.sellerName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        return true;
      });

      // Ordenar sellers por volumen acumulado total ($) descendente
      const sortedSellersByVolume = [...chartSellersList].sort((a, b) => (b.totalPeriodos || 0) - (a.totalPeriodos || 0));

      // Regla de negocio solicitada: Top 9 cuentas con mayor volumen $ y la 10ma agrupa a "Otros"
      needsGrouping = sortedSellersByVolume.length > 10;
      topSellers = needsGrouping ? sortedSellersByVolume.slice(0, 9) : sortedSellersByVolume;
      otherSellers = needsGrouping ? sortedSellersByVolume.slice(9) : [];

      chartSellerNames = topSellers.map(s => s.sellerName);
      if (needsGrouping) {
        chartSellerNames.push('Otros');
      }
    }

    const chartDataset: any[] = [];
    const chartDatasetMap: Record<string, any> = {};

    sortedPeriodos.forEach(p => {
      const mStr = formatMonthStr(p);
      const rowItem: any = { name: mStr, periodo: p, total: 0 };

      // 1. Asignar los top sellers individuales (o el seller único si está seleccionado)
      topSellers.forEach(s => {
        const cell = s.months[p];
        const val = cell ? cell.valor : 0;
        rowItem[s.sellerName] = val;
        rowItem.total += val;
        rowItem[`${s.sellerName}_varM`] = cell ? cell.variacion_mensual : 0;
        rowItem[`${s.sellerName}_varA`] = cell ? cell.variacion_anual : 0;
        rowItem[`${s.sellerName}_estado`] = cell ? cell.estado : 'REAL';
        rowItem[`${s.sellerName}_moneda`] = s.monedaDisplay;
      });

      // 2. Agrupar el resto de cuentas en "Otros" si no hay un seller individual seleccionado
      if (!isSingleSeller && needsGrouping) {
        let othersVal = 0;
        let isOthersProjected = true;
        let othersCountActive = 0;
        otherSellers.forEach(s => {
          const cell = s.months[p];
          if (cell && cell.valor > 0) {
            othersVal += cell.valor;
            othersCountActive++;
            if (cell.estado === 'REAL') isOthersProjected = false;
          }
        });
        rowItem['Otros'] = othersVal;
        rowItem.total += othersVal;
        rowItem['Otros_estado'] = (othersVal > 0 && isOthersProjected) ? 'PROYECTADO' : 'REAL';
        rowItem['Otros_moneda'] = topSellers[0]?.monedaDisplay || globalCurrency;
        rowItem['Otros_count'] = otherSellers.length;
        rowItem['Otros_active_count'] = othersCountActive;
      }

      chartDataset.push(rowItem);
      chartDatasetMap[p] = rowItem;
    });

    // Calcular variaciones en chartData optimizado
    for (let i = 0; i < chartDataset.length; i++) {
      if (i > 0) {
        const prevT = chartDataset[i - 1].total;
        chartDataset[i].total_varM = prevT ? (chartDataset[i].total - prevT) / prevT : 0;
      } else {
        chartDataset[i].total_varM = 0;
      }

      const p = chartDataset[i].periodo;
      const prevYearStr = prevYearMap[p];
      const prevYearRow = prevYearStr ? chartDatasetMap[prevYearStr] : null;
      if (prevYearRow && prevYearRow.total) {
        chartDataset[i].total_varA = (chartDataset[i].total - prevYearRow.total) / prevYearRow.total;
      } else {
        chartDataset[i].total_varA = 0;
      }
    }

    return {
      sortedPeriodos,
      sellersGroups,
      countriesData,
      globalMonthlyTotals,
      globalMonthlyVarM,
      globalGrandTotal,
      globalCurrency,
      chartDataset,
      chartSellerNames: Array.from(chartSellerNames)
    };
  }, [rawSellers, rawFacturacion, currencyView, selectedCountryFilter, searchTerm, selectedSeller, currentPeriodoMes, seguimientoDiarioMap, closedBySeller]);

  const visiblePeriodos = useMemo(() => {
    return filterPeriodosList(processedData.sortedPeriodos, periodFilter, range24M);
  }, [processedData.sortedPeriodos, periodFilter, range24M]);

  // Alternar colapsado de país
  const toggleCountryCollapse = (countryCode: string) => {
    setCollapsedCountries(prev => ({
      ...prev,
      [countryCode]: !prev[countryCode]
    }));
  };

  const latestDailySyncDate = useMemo(() => {
    let maxDate: string | null = null;
    Object.values(seguimientoDiarioMap).forEach((item: any) => {
      if (item?.fecha && (!maxDate || item.fecha > maxDate)) {
        maxDate = item.fecha;
      }
    });
    return maxDate;
  }, [seguimientoDiarioMap]);

  const formatShortDayMonth = (isoDate: string) => {
    const [, mm, dd] = isoDate.split('-');
    return dd && mm ? `${dd}/${mm}` : isoDate;
  };

  const getDaysInPeriod = (periodo: string) => {
    const [yyyy, mm] = periodo.split('-').map(Number);
    if (!yyyy || !mm) return 30;
    return new Date(yyyy, mm, 0).getDate();
  };

  // KPIs superiores consolidados
  const kpiHighlights = useMemo(() => {
    const { chartDataset, countriesData, globalCurrency } = processedData;
    if (!chartDataset || chartDataset.length === 0) return null;

    // Buscar último mes cerrado previo al mes corriente
    const realMonths = chartDataset.filter(r => r.periodo < currentPeriodoMes);
    const latestMonth = realMonths.length > 0 ? realMonths[realMonths.length - 1] : chartDataset[chartDataset.length - 1];

    // País con mayor facturación acumulada
    let topCountry = { code: 'AR', name: 'Argentina', total: 0 };
    Object.values(countriesData).forEach(c => {
      if (c.grandTotal > topCountry.total) {
        topCountry = { code: c.country.code, name: c.country.name, total: c.grandTotal };
      }
    });

    // Seller con mayor facturación en el último mes (excluyendo 'Otros')
    let topSeller = { name: '-', valor: 0 };
    if (latestMonth) {
      Object.keys(latestMonth).forEach(k => {
        if (!['name', 'periodo', 'total', 'total_varM', 'total_varA', 'Otros', 'Otros_count', 'Otros_active_count'].includes(k) && !k.includes('_')) {
          const v = latestMonth[k];
          if (v > topSeller.valor) {
            topSeller = { name: k, valor: v };
          }
        }
      });
    }

    return {
      latestMonthName: latestMonth?.name || '-',
      latestMonthTotal: latestMonth?.total || 0,
      latestMonthVar: latestMonth?.total_varM || 0,
      topCountry,
      topSeller,
      currency: currencyView === 'ORIGINAL' && selectedCountryFilter !== 'ALL' 
        ? (COUNTRY_CONFIG[selectedCountryFilter]?.defaultCurrency || 'USD')
        : globalCurrency
    };
  }, [processedData, currencyView, selectedCountryFilter, currentPeriodoMes]);

  // Tooltip personalizado para el gráfico
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const rowData = payload[0].payload;
      const total = rowData.total;
      const totalVar = variationType === 'monthly' ? rowData.total_varM : rowData.total_varA;

      const activeEntries = payload
        .filter((entry: any) => entry.value && entry.value > 0)
        .sort((a: any, b: any) => (b.value || 0) - (a.value || 0));

      const TOP_LIMIT = 8;
      const hasOthers = activeEntries.length > TOP_LIMIT;
      const displayedEntries = hasOthers ? activeEntries.slice(0, TOP_LIMIT) : activeEntries;
      const remainingEntries = hasOthers ? activeEntries.slice(TOP_LIMIT) : [];

      const othersTotalValue = remainingEntries.reduce((acc: number, curr: any) => acc + (curr.value || 0), 0);
      const othersPercentage = total > 0 ? (othersTotalValue / total) * 100 : 0;

      const tooltipCurrency = currencyView === 'ORIGINAL' && selectedCountryFilter !== 'ALL'
        ? (COUNTRY_CONFIG[selectedCountryFilter]?.defaultCurrency || 'USD')
        : (currencyView === 'ORIGINAL' ? 'USD' : currencyView);

      return (
        <div className="bg-white/98 backdrop-blur-md p-4 rounded-xl shadow-[0_12px_32px_-5px_rgba(0,0,0,0.18)] border border-slate-200 text-xs min-w-[300px] max-w-[360px] z-50 pointer-events-none">
          <div className="font-bold text-slate-800 mb-2 border-b border-slate-100 pb-2 flex justify-between items-center">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-slate-900">{label}</span>
              <span className="text-[11px] font-normal text-slate-400">
                ({activeEntries.length} {activeEntries.length === 1 ? 'grupo' : 'grupos'})
              </span>
            </div>
            <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
              {tooltipCurrency} Unificado
            </span>
          </div>

          <div className="space-y-1.5 mb-2.5 max-h-[300px] overflow-y-auto pr-1">
            {activeEntries.map((entry: any, index: number) => {
              const isOthers = entry.name === 'Otros';
              const displayName = isOthers ? `Otros (${rowData.Otros_count || 'resto'} cuentas)` : entry.name;
              const varValue = isOthers ? null : rowData[`${entry.name}_var${variationType === 'monthly' ? 'M' : 'A'}`];
              const percentage = total > 0 ? (entry.value / total) * 100 : 0;
              return (
                <div key={index} className={`flex justify-between items-center gap-2 py-0.5 ${isOthers ? 'pt-1.5 border-t border-dashed border-slate-200 mt-1' : ''}`}>
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <div 
                      className="w-2.5 h-2.5 rounded-full shrink-0" 
                      style={{ backgroundColor: isOthers ? '#94A3B8' : entry.color }} 
                    />
                    <span 
                      className={`truncate text-xs ${isOthers ? 'text-slate-600 font-bold italic' : 'text-slate-700 font-medium'}`} 
                      title={displayName}
                    >
                      {displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className={`font-bold leading-tight block text-xs ${isOthers ? 'text-slate-700' : 'text-slate-900'}`}>
                        {formatMoney(entry.value, tooltipCurrency)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-medium leading-none block">
                        {percentage.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-12 text-right">
                      {varValue !== 0 && varValue != null ? (
                        <span className={`text-[10px] font-bold px-1 py-0.2 rounded ${
                          varValue > 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-600 bg-rose-50'
                        }`}>
                          {varValue > 0 ? '+' : ''}{(varValue * 100).toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-300 font-mono">—</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-slate-200 pt-2 flex justify-between items-center bg-slate-50 -mx-4 -mb-4 px-4 py-2.5 rounded-b-xl">
            <span className="font-bold text-slate-800 text-xs">Total Consolidado</span>
            <div className="flex items-center gap-2">
              <span className="font-black text-slate-900 text-xs sm:text-sm">
                {formatMoney(total, tooltipCurrency)}
              </span>
              {totalVar !== 0 && totalVar != null ? (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  totalVar > 0 ? 'text-emerald-700 bg-emerald-100/80' : 'text-rose-600 bg-rose-100/80'
                }`}>
                  {totalVar > 0 ? '+' : ''}{(totalVar * 100).toFixed(1)}%
                </span>
              ) : (
                <span className="text-[10px] text-slate-300 font-mono">—</span>
              )}
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  // Gráficos de estacionalidad calculados
  const { chartMensual, chartDOW, chartDOM } = useMemo(() => {
    let mData: any[] = [];
    let dowData: any[] = [];
    let domData: any[] = [];

    const dows = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    let selectedId: any = null;
    if (selectedSeller) {
      const sObj = Object.values(processedData.sellersGroups).find((r: any) => r.sellerName === selectedSeller);
      if (sObj) selectedId = sObj.sellerId;
    }

    for (let i = 1; i <= 12; i++) {
      let val = 1.0;
      const arr = estMensual.filter(e => e.mes === i && (!selectedId || String(e.seller_id) === String(selectedId)));
      if (arr.length) val = arr.reduce((acc, curr) => acc + curr.indice_peso, 0) / arr.length;
      mData.push({ name: meses[i - 1], value: val });
    }

    for (let i = 1; i <= 7; i++) {
      let val = 1.0;
      const arr = estDiaria.filter(e => e.tipo === 'DIA_SEMANA' && e.llave === i && (!selectedId || String(e.seller_id) === String(selectedId)));
      if (arr.length) val = arr.reduce((acc, curr) => acc + curr.indice_peso, 0) / arr.length;
      dowData.push({ name: dows[i - 1], value: val });
    }

    for (let i = 1; i <= 31; i++) {
      let val = 1.0;
      const arr = estDiaria.filter(e => e.tipo === 'DIA_MES' && e.llave === i && (!selectedId || String(e.seller_id) === String(selectedId)));
      if (arr.length) val = arr.reduce((acc, curr) => acc + curr.indice_peso, 0) / arr.length;
      domData.push({ name: String(i), value: val });
    }

    return { chartMensual: mData, chartDOW: dowData, chartDOM: domData };
  }, [estMensual, estDiaria, selectedSeller, processedData.sellersGroups]);

  const avgDOW = chartDOW.length ? chartDOW.reduce((a, b) => a + b.value, 0) / chartDOW.length : 1;
  const avgDOM = chartDOM.length ? chartDOM.reduce((a, b) => a + b.value, 0) / chartDOM.length : 1;
  const avgMensual = chartMensual.length ? chartMensual.reduce((a, b) => a + b.value, 0) / chartMensual.length : 1;

  // Lista de países a mostrar según el filtro rápido
  const countriesToDisplay = useMemo(() => {
    const list = Object.keys(processedData.countriesData).filter(cCode => {
      if (selectedCountryFilter !== 'ALL' && cCode !== selectedCountryFilter) return false;
      const cObj = processedData.countriesData[cCode];
      // Si hay término de búsqueda, filtrar si tiene sellers coincidentes
      if (searchTerm.trim()) {
        const matches = cObj.sellers.some(s => s.sellerName.toLowerCase().includes(searchTerm.toLowerCase()));
        if (!matches) return false;
      }
      return cObj.sellers.length > 0;
    });
    return list;
  }, [processedData.countriesData, selectedCountryFilter, searchTerm]);

  // Calcular qué columnas son proyectadas en función de las cuentas visibles (respeta filtro de país y búsqueda)
  const projectedPeriods = useMemo(() => {
    const periods = new Set<string>();
    const visibleSellers = countriesToDisplay.flatMap(cCode =>
      (processedData.countriesData[cCode]?.sellers || []).filter(s =>
        !searchTerm.trim() || s.sellerName.toLowerCase().includes(searchTerm.toLowerCase())
      )
    );
    visibleSellers.forEach(s => {
      Object.entries(s.months || {}).forEach(([p, cell]: [string, any]) => {
        if (cell && cell.estado === 'PROYECTADO') {
          periods.add(p);
        }
      });
    });
    return periods;
  }, [countriesToDisplay, processedData.countriesData, searchTerm]);

  // Obtener datos para exportar de la matriz de facturación GMV
  const getFacturacionExportData = (): ExportData => {
    const periodos = visiblePeriodos;
    const headers = [
      'País',
      'Seller',
      'ID Seller',
      'Moneda Origen',
      'Moneda Reportada',
      'Estado',
      'Fecha Alta',
      ...periodos.map(p => `${formatMonthStr(p)}${projectedPeriods.has(p) ? ' (PROY)' : ''}`)
    ];

    const rows: (string | number)[][] = [];

    countriesToDisplay.forEach(cCode => {
      const countryGroup = processedData.countriesData[cCode];
      if (!countryGroup) return;

      const sellersList = countryGroup.sellers.filter(s => {
        if (searchTerm.trim() && !s.sellerName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        return true;
      });

      // Fila resumen del país
      const countryCurr = currencyView === 'ORIGINAL' ? countryGroup.country.defaultCurrency : currencyView;
      rows.push([
        `[TOTAL ${countryGroup.country.name}]`,
        `Subtotal (${sellersList.length} sellers)`,
        '',
        countryGroup.country.defaultCurrency,
        countryCurr,
        'SUBTOTAL',
        '',
        ...periodos.map(p => countryGroup.monthlyTotals[p] ?? 0)
      ]);

      // Filas por seller
      sellersList.forEach(s => {
        rows.push([
          countryGroup.country.name,
          s.sellerName,
          s.sellerId,
          s.monedaOrigen,
          currencyView === 'ORIGINAL' ? s.monedaOrigen : currencyView,
          s.isBaja ? 'Baja' : 'Activa',
          s.fechaIngreso || '',
          ...periodos.map(p => s.months[p]?.valor ?? '')
        ]);
      });
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    return {
      filename: `ventas_gmv_${currencyView.toLowerCase()}_${dateStr}`,
      sheetName: 'Ventas GMV',
      headers,
      rows
    };
  };

  return (
    <div className="space-y-6 pb-12 w-full h-full overflow-y-auto flex flex-col pr-2">
      <CurrentGmvNotice error={gmvError} />
      {/* 1. Header con Controles de Moneda y Variación */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row justify-between lg:items-center gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">Ventas del Cliente (GMV)</h1>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100/80 text-blue-700 border border-blue-200/60 flex items-center gap-1">
              <Globe size={12} /> Multimoneda & Segmentado
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Historial de facturación bruta mensual con opción de unificación cambiaria y segmentación por país.
          </p>
        </div>

        {/* Controles Principales */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Selector de Moneda Unificada */}
          <div className="flex items-center bg-slate-100/80 p-1 rounded-xl border border-slate-200 shadow-inner">
            <span className="text-[11px] font-bold text-slate-400 px-2 flex items-center gap-1">
              <Coins size={13} className="text-blue-500" /> Moneda:
            </span>
            <button
              onClick={() => setCurrencyView('USD')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${
                currencyView === 'USD'
                  ? 'bg-white text-blue-700 shadow-xs border border-blue-100 font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Unificar todas las cuentas a dólares estadounidenses según el tipo de cambio oficial de cada mes"
            >
              <DollarSign size={14} className="text-emerald-600 shrink-0" />
              <span>USD (Unificado)</span>
            </button>
            <button
              onClick={() => setCurrencyView('ORIGINAL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                currencyView === 'ORIGINAL'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Visualizar cada cliente en su moneda nativa (ARS, COP, CLP, MXN, USD)"
            >
              <Coins size={14} className="text-amber-500 shrink-0" />
              <span>Moneda Origen</span>
            </button>
            <button
              onClick={() => setCurrencyView('ARS')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
                currencyView === 'ARS'
                  ? 'bg-white text-blue-700 shadow-xs border border-blue-100 font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Unificar todas las cuentas a pesos argentinos"
            >
              <CountryFlag code="AR" size="sm" />
              <span>ARS (Unificado)</span>
            </button>
          </div>

          {/* Selector de Tipo de Valor (Absoluto / Relativo) */}
          <div className="flex items-center bg-slate-100/80 p-1 rounded-xl border border-slate-200 shadow-inner">
            <button
              onClick={() => setValueType('absolute')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                valueType === 'absolute' ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60 font-bold' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Absoluto ($)
            </button>
            <button
              onClick={() => setValueType('relative')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                valueType === 'relative' ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60 font-bold' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Relativo (%)
            </button>
          </div>

          {/* Selector de Variación (Mensual / Anual) */}
          <div className="flex items-center bg-slate-100/80 p-1 rounded-xl border border-slate-200 shadow-inner">
            <button
              onClick={() => setVariationType('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                variationType === 'monthly' ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60 font-bold' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Var. Mensual
            </button>
            <button
              onClick={() => setVariationType('yearly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                variationType === 'yearly' ? 'bg-white text-slate-900 shadow-xs border border-slate-200/60 font-bold' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Var. Anual
            </button>
          </div>
        </div>
      </div>

      {/* 2. KPI Cards de Resumen */}
      {kpiHighlights && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                GMV Último Mes Real ({kpiHighlights.latestMonthName})
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5">
                {formatMoney(kpiHighlights.latestMonthTotal, kpiHighlights.currency, true)}
              </p>
              <div className="flex items-center gap-1 mt-1">
                {kpiHighlights.latestMonthVar !== 0 ? (
                  <span className={`text-[11px] font-bold flex items-center ${kpiHighlights.latestMonthVar > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {kpiHighlights.latestMonthVar > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                    {kpiHighlights.latestMonthVar > 0 ? '+' : ''}{(kpiHighlights.latestMonthVar * 100).toFixed(1)}% MoM
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">Estable</span>
                )}
                <span className="text-[10px] text-slate-400">vs mes anterior</span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <DollarSign size={20} />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                País Líder en Ventas
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5 flex items-center gap-2">
                <CountryFlag code={kpiHighlights.topCountry.code} size="md" />
                <span>{kpiHighlights.topCountry.name}</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Volumen acumulado: <strong className="text-slate-800">{formatMoney(kpiHighlights.topCountry.total, kpiHighlights.currency, true)}</strong>
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <Globe size={20} />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Seller Top Volúmen
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5 truncate max-w-[180px]" title={kpiHighlights.topSeller.name}>
                {kpiHighlights.topSeller.name}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Último mes: <strong className="text-slate-800">{formatMoney(kpiHighlights.topSeller.valor, kpiHighlights.currency, true)}</strong>
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
              <Building2 size={20} />
            </div>
          </div>

          <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Cuentas Activas Con Facturación
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5">
                {Object.keys(processedData.sellersGroups).length} Sellers
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Segmentados en <strong>5 países</strong>
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Layers size={20} />
            </div>
          </div>
        </div>
      )}

      {/* 3. Filtro Rápido de País y Búsqueda */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 bg-white p-3 rounded-xl border border-slate-200/80 shadow-xs">
        {/* Pills de Países */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setSelectedCountryFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              selectedCountryFilter === 'ALL'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <CountryFlag code="ALL" size="sm" />
            <span>Todos los Países ({Object.keys(processedData.sellersGroups).length})</span>
          </button>
          {Object.values(COUNTRY_CONFIG).map(c => {
            const count = processedData.countriesData[c.code]?.sellers.length || 0;
            const isSelected = selectedCountryFilter === c.code;
            return (
              <button
                key={c.code}
                onClick={() => setSelectedCountryFilter(c.code)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-xs font-bold'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <CountryFlag code={c.code} size="sm" />
                <span>{c.name}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-blue-700 text-white' : 'bg-slate-200/70 text-slate-600'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Input de Búsqueda y Exportar */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative min-w-[240px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por cliente o seller..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50/70 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            )}
          </div>
          <TableExportButton getData={getFacturacionExportData} label="Exportar" variant="compact" />
        </div>
      </div>

      {/* 5. Tabla de Facturación Segmentada por País */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden flex-1 flex flex-col min-h-[460px] shrink-0">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between sm:items-center gap-2 bg-slate-50/50">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers size={16} className="text-blue-600" />
              Detalle Segmentado por País
            </h3>
            <p className="text-xs text-slate-500">
              {currencyView === 'USD' 
                ? 'Moneda de visualización: USD (Unificada con tipos de cambio mensuales oficiales).'
                : currencyView === 'ORIGINAL'
                ? 'Moneda de visualización: Moneda local nativa de cada cliente.'
                : 'Moneda de visualización: ARS (Unificada en Pesos Argentinos).'}
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <PeriodFilterSelector
              selectedFilter={periodFilter}
              onChangeFilter={setPeriodFilter}
              range24M={range24M}
            />
            <div className="h-4 w-px bg-slate-200 hidden md:block" />
            <span className="text-[11px] text-slate-500 font-medium">
              Mostrando {countriesToDisplay.length} {countriesToDisplay.length === 1 ? 'país' : 'países'}
            </span>
            <TableExportButton getData={getFacturacionExportData} label="Exportar Tabla" variant="compact" />
          </div>
        </div>

        <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-210px)] min-h-[720px] flex-1 relative border-t border-slate-100 transition-all duration-200">
          <table className="w-full text-sm text-left text-slate-600 border-separate border-spacing-0">
            <thead className="text-xs text-slate-600 uppercase sticky top-0 z-20 shadow-[0_2px_4px_-1px_rgba(0,0,0,0.06)]">
              <tr className="bg-slate-100">
                <th scope="col" className="px-4 py-3 font-extrabold min-w-[260px] sticky left-0 top-0 bg-slate-100 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-b border-slate-200 text-slate-800">
                  Seller / Cliente
                </th>
                {visiblePeriodos.map((p) => {
                  const isProj = projectedPeriods.has(p);
                  const isCurrentLiveMonth = p === currentPeriodoMes && Boolean(latestDailySyncDate);
                  return (
                    <th key={p} scope="col" className={`px-4 py-3 font-bold text-right whitespace-nowrap min-w-[140px] border-l border-b border-slate-200 sticky top-0 z-20 ${isProj ? 'bg-orange-50/95 text-orange-950' : 'bg-slate-100 text-slate-700'}`}>
                      <div className="flex flex-col items-end">
                        <span>{formatMonthStr(p)}</span>
                        {isProj && (
                          <span
                            className="text-[9px] text-orange-600 font-extrabold uppercase tracking-wider"
                            title={isCurrentLiveMonth && latestDailySyncDate ? `Proyección diaria API actualizada al ${formatShortDayMonth(latestDailySyncDate)}` : undefined}
                          >
                            {isCurrentLiveMonth && latestDailySyncDate ? `⚡ PROY • ${formatShortDayMonth(latestDailySyncDate)}` : '*PROY'}
                          </span>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={visiblePeriodos.length + 1} className="px-6 py-16 text-center text-slate-400">
                    <div className="animate-pulse flex flex-col items-center gap-2">
                      <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                      <span>Cargando matriz de facturación segmentada...</span>
                    </div>
                  </td>
                </tr>
              ) : countriesToDisplay.length === 0 ? (
                <tr>
                  <td colSpan={visiblePeriodos.length + 1} className="px-6 py-12 text-center text-slate-400 text-xs">
                    No se encontraron clientes para el filtro o término de búsqueda ingresado.
                  </td>
                </tr>
              ) : (
                countriesToDisplay.map((cCode) => {
                  const countryGroup = processedData.countriesData[cCode];
                  const isCollapsed = !!collapsedCountries[cCode];
                  const sellersList = countryGroup.sellers.filter(s => {
                    if (searchTerm.trim() && !s.sellerName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
                    return true;
                  });

                  return (
                    <Fragment key={cCode}>
                      {/* Fila Encabezado de País (Colapsable) */}
                      <tr 
                        onClick={() => toggleCountryCollapse(cCode)}
                        className="bg-slate-100/90 hover:bg-slate-200/80 cursor-pointer transition-colors border-y border-slate-200 select-none"
                      >
                        <td className="px-4 py-3 sticky left-0 bg-slate-100 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-b border-slate-200 font-bold text-slate-900">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              {isCollapsed ? <ChevronRight size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                              <CountryFlag code={cCode} size="md" />
                              <span className="text-sm font-extrabold text-slate-900 tracking-tight">
                                {countryGroup.country.name}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                                {sellersList.length} {sellersList.length === 1 ? 'seller' : 'sellers'}
                              </span>
                            </div>
                            <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-200/80 text-slate-700">
                              Moneda: {currencyView === 'ORIGINAL' ? countryGroup.country.defaultCurrency : currencyView}
                            </span>
                          </div>
                        </td>

                        {/* Totales Mensuales del País en el Encabezado */}
                        {visiblePeriodos.map(p => {
                          const subtotalVal = countryGroup.monthlyTotals[p] || 0;
                          const varM = countryGroup.monthlyVarM[p] || 0;
                          const cCur = currencyView === 'ORIGINAL' ? countryGroup.country.defaultCurrency : currencyView;
                          return (
                            <td key={p} className="px-4 py-2.5 text-right font-extrabold text-slate-900 border-l border-b border-slate-200/80 whitespace-nowrap bg-slate-100/70">
                              <div className="text-xs">
                                {subtotalVal > 0 ? formatMoney(subtotalVal, cCur) : '-'}
                              </div>
                              {varM !== 0 && subtotalVal > 0 && (
                                <div className={`text-[10px] font-semibold flex items-center justify-end gap-0.5 ${varM > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {varM > 0 ? '+' : ''}{(varM * 100).toFixed(1)}%
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>

                      {/* Filas de Sellers del País */}
                      {!isCollapsed && sellersList.map((row: any) => {
                        const isSelected = selectedSeller === row.sellerName;
                        return (
                          <tr 
                            key={row.sellerId} 
                            onClick={() => setSelectedSeller(isSelected ? null : row.sellerName)}
                            className={`border-b border-slate-100 transition-colors group cursor-pointer ${
                              isSelected ? 'bg-blue-50/90' : 'bg-white hover:bg-slate-50/80'
                            }`}
                          >
                            <td className={`px-4 py-3 whitespace-nowrap sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-b border-slate-100 ${
                              isSelected ? 'bg-blue-50' : 'bg-white group-hover:bg-slate-50'
                            }`}>
                              <div className="flex items-center gap-2 pl-4">
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 text-[13px] group-hover:text-blue-700 transition-colors flex items-center gap-2">
                                    <span className={row.isBaja ? 'text-slate-600 line-through decoration-slate-300' : ''}>{row.sellerName}</span>
                                    {row.isBaja && (
                                      <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300" title={`Cuenta dada de baja${row.fechaEgreso ? ' el ' + row.fechaEgreso : ''}`}>
                                        Baja {row.fechaEgreso ? `(${row.fechaEgreso.slice(0, 7)})` : ''}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5 font-mono">
                                    <span>ID: {row.sellerId}</span>
                                    <span>•</span>
                                    <span>Origen: {row.monedaOrigen}</span>
                                    {row.fechaIngreso && (
                                      <>
                                        <span>•</span>
                                        <span title="Fecha de alta/ingreso">Alta: {row.fechaIngreso.slice(0, 7)}</span>
                                      </>
                                    )}
                                    {currencyView !== 'ORIGINAL' && (
                                      <span className="text-blue-600 font-bold">→ Mostrado en {currencyView}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            
                            {visiblePeriodos.map((p) => {
                              const cellData = row.months[p];
                              const isProjected = cellData?.estado ? cellData.estado === 'PROYECTADO' : p >= currentPeriodoMes;
                              const cellKey = `${row.sellerId}_${p}`;
                              const isEditing = editingGmvCell?.sellerId === row.sellerId && editingGmvCell?.periodo === p;
                              const isSavingThis = savingGmvKey === cellKey;
                              const isJustSaved = justSavedGmvKey === cellKey;

                              const gmvAudit = gmvAuditLog.find(a => 
                                String(a.seller_id) === String(row.sellerId) && 
                                a.periodo.startsWith(p.substring(0, 7))
                              );

                              const hasNumericVal = cellData && typeof cellData.valor === 'number';
                              const isZeroExplicit = hasNumericVal && cellData.valor === 0 && (gmvAudit || cellData.estado === 'REAL' || cellData.rawValor !== undefined);

                              if (!cellData || (!hasNumericVal && cellData.valor !== 0) || (cellData.valor === 0 && !isZeroExplicit)) {
                                return (
                                  <td 
                                    key={p} 
                                    onDoubleClick={() => canEdit && (isProjected || p >= '2026-10-01') && handleStartEditGmv(row.sellerId, p, 0, isProjected ? 'PROYECTADO' : 'REAL')}
                                    className={`px-4 py-3 text-right border-l border-b border-slate-100 relative ${isProjected ? 'bg-orange-50/15' : ''}`}
                                  >
                                    {(isProjected || p >= '2026-10-01') && canEdit ? (
                                      <span 
                                        onClick={() => handleStartEditGmv(row.sellerId, p, 0, isProjected ? 'PROYECTADO' : 'REAL')}
                                        className="text-slate-300 hover:text-blue-600 font-mono text-xs cursor-pointer"
                                      >
                                        +Proyectar
                                      </span>
                                    ) : (
                                      <span className="text-slate-300 font-mono">-</span>
                                    )}
                                  </td>
                                );
                              }

                              const val = cellData.valor;
                              const variation = variationType === 'monthly' ? cellData.variacion_mensual : cellData.variacion_anual;
                              const barWidth = Math.min((val / row.maxVal) * 100, 100);

                              return (
                                <td 
                                  key={p} 
                                  onDoubleClick={() => canEdit && (isProjected || p >= '2026-10-01') && handleStartEditGmv(row.sellerId, p, val, cellData?.estado)}
                                  className={`px-4 py-3 text-right border-l border-b border-slate-100 relative group/cell transition-colors ${
                                    isProjected ? 'bg-orange-50/25' : ''
                                  } ${
                                    isJustSaved ? 'bg-emerald-100/90' : ''
                                  } ${
                                    canEdit && !isEditing ? 'hover:bg-blue-50/40 cursor-cell' : ''
                                  }`}
                                >
                                  <AuditTooltip
                                    audit={gmvAudit && !isEditing ? {
                                      usuario_email: gmvAudit.usuario_email,
                                      fecha: gmvAudit.created_at,
                                      valor_anterior: formatMoney(
                                        convertCurrency(gmvAudit.valor_anterior, row.monedaOrigen, row.monedaDisplay, p),
                                        row.monedaDisplay
                                      ),
                                      valor_nuevo: formatMoney(
                                        convertCurrency(gmvAudit.valor_nuevo, row.monedaOrigen, row.monedaDisplay, p),
                                        row.monedaDisplay
                                      ),
                                      moneda: row.monedaDisplay,
                                      label: `Ventas ${cellData?.estado === 'REAL' ? 'Reales (Cerrado)' : 'Proyectadas'} • ${row.sellerName}`
                                    } : null}
                                  >
                                    {/* Indicador de edición con auditoría (punto azul) */}
                                    {gmvAudit && !isEditing && (
                                      <span 
                                        className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-blue-600 shadow-2xs z-10 pointer-events-none" 
                                      />
                                    )}

                                    {/* Indicador de mes proyectado base si no tiene auditoría */}
                                    {isProjected && !gmvAudit && !isEditing && (
                                      <div className="absolute top-0 right-0 mt-1 mr-1 flex pointer-events-none">
                                        <span className="relative flex h-1.5 w-1.5">
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
                                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-orange-500"></span>
                                        </span>
                                      </div>
                                    )}

                                    {isEditing ? (
                                      <div className="flex items-center gap-1 justify-end py-0.5">
                                        <input
                                          ref={editGmvInputRef}
                                          type="text"
                                          value={editGmvValue}
                                          onChange={(e) => setEditGmvValue(e.target.value)}
                                          onKeyDown={(e) => handleKeyDownGmv(e, row.sellerId, row.sellerName, p, row.monedaOrigen, row.monedaDisplay, cellData?.estado)}
                                          className="w-24 px-1.5 py-1 text-xs font-bold font-mono text-right bg-white border-2 border-blue-500 rounded-lg shadow-xs focus:outline-none text-slate-900 focus:ring-2 focus:ring-blue-400"
                                        />
                                        <button
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleRequestSaveGmv(row.sellerId, row.sellerName, p, row.monedaOrigen, row.monedaDisplay, cellData?.estado);
                                          }}
                                          className="p-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors shrink-0"
                                          title="Confirmar y elegir estado (Enter)"
                                        >
                                          <Check size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleCancelEditGmv();
                                          }}
                                          className="p-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-600 transition-colors shrink-0"
                                          title="Cancelar (Esc)"
                                        >
                                          <X size={13} />
                                        </button>
                                      </div>
                                    ) : isSavingThis ? (
                                      <div className="flex items-center justify-end gap-1 text-orange-600 text-xs py-1">
                                        <span className="w-3 h-3 border-2 border-orange-600 border-t-transparent rounded-full animate-spin"></span>
                                        <span className="text-[10px] font-sans">Guardando...</span>
                                      </div>
                                    ) : isJustSaved ? (
                                      <div className="flex items-center justify-end gap-1 text-emerald-700 text-xs font-bold py-1">
                                        <Check size={12} />
                                        <span className="text-[10px]">Guardado</span>
                                      </div>
                                    ) : (
                                      <>
                                        <div className={`font-semibold text-[13px] mb-0.5 flex items-center justify-end gap-1 ${
                                          isProjected ? 'text-orange-950 font-bold' : 'text-slate-800'
                                        }`}>
                                          <span>{formatMoney(val, row.monedaDisplay)}</span>
                                          {isProjected && (
                                            <span className="text-[8px] font-bold uppercase shrink-0">
                                              {cellData?.seguimientoDiario ? (
                                                <span
                                                  title={`⚡ Proyección Dinámica Diaria (API Mercado Libre)\n• Actualizado al: ${formatShortDayMonth(cellData.seguimientoDiario.fecha)}\n• Ritmo real al día ${cellData.seguimientoDiario.dias_transcurridos} de ${getDaysInPeriod(p)}: ${formatMoney(convertCurrency(cellData.seguimientoDiario.facturacion_acumulada_mes, row.monedaOrigen, row.monedaDisplay, p), row.monedaDisplay)}\n• Promedio diario: ${formatMoney(convertCurrency(cellData.seguimientoDiario.promedio_diario, row.monedaOrigen, row.monedaDisplay, p), row.monedaDisplay)} / día\n• Proyección extrapolada a fin de mes: ${formatMoney(val, row.monedaDisplay)}`}
                                                  className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-200 cursor-help hover:bg-orange-200 transition-colors"
                                                >
                                                  ⚡*PROY
                                                </span>
                                              ) : (
                                                <span className="text-orange-600">*PROY</span>
                                              )}
                                            </span>
                                          )}
                                          {canEdit && (isProjected || p >= '2026-10-01') && (
                                            <Edit3 
                                              size={10} 
                                              onClick={(e: React.MouseEvent) => {
                                                e.stopPropagation();
                                                handleStartEditGmv(row.sellerId, p, val, cellData?.estado);
                                              }}
                                              className="opacity-0 group-hover/cell:opacity-100 text-slate-400 hover:text-blue-600 transition-opacity cursor-pointer shrink-0" 
                                            />
                                          )}
                                        </div>
                                        
                                        <div className="h-3 flex items-center justify-end">
                                          {variation !== null && variation !== 0 ? (
                                            <div className={`flex items-center gap-0.5 text-[10px] font-semibold ${
                                              variation > 0 ? (isProjected ? 'text-orange-600' : 'text-emerald-600') : 'text-rose-500'
                                            }`}>
                                              {variation > 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                                              {(Math.abs(variation) * 100).toFixed(1)}%
                                            </div>
                                          ) : (
                                            <span className="text-[10px] text-slate-300 font-mono">-</span>
                                          )}
                                        </div>
                                        
                                        <div className="w-full bg-slate-100 rounded-full h-1 mt-1.5 overflow-hidden flex justify-end">
                                          <div 
                                            className={`${isProjected ? 'bg-orange-400' : 'bg-blue-500'} h-1 rounded-full transition-all duration-500`} 
                                            style={{ width: `${barWidth}%` }}
                                          ></div>
                                        </div>
                                      </>
                                    )}
                                  </AuditTooltip>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })
              )}

              {/* Fila de TOTAL GLOBAL CONSOLIDADO */}
              {!loading && countriesToDisplay.length > 0 && (
                <tr className="bg-blue-50 border-t-2 border-b-2 border-blue-200 text-blue-950 font-black sticky bottom-0 z-20 shadow-xs">
                  <td className="px-5 py-3.5 sticky left-0 bg-blue-50 z-30 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] border-r border-blue-200 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <Globe size={18} className="text-blue-700" />
                      <span className="text-xs uppercase tracking-wider font-black text-blue-950">
                        TOTAL GLOBAL CONSOLIDADO ({processedData.globalCurrency})
                      </span>
                    </div>
                  </td>

                  {visiblePeriodos.map(p => {
                    const totalMonth = processedData.globalMonthlyTotals[p] || 0;
                    const varM = processedData.globalMonthlyVarM[p] || 0;
                    return (
                      <td key={p} className="px-4 py-3 text-right font-black border-l border-blue-200 whitespace-nowrap text-blue-950 bg-blue-50">
                        <div className="text-sm">
                          {totalMonth > 0 ? formatMoney(totalMonth, processedData.globalCurrency) : '-'}
                        </div>
                        {varM !== 0 && totalMonth > 0 && (
                          <div className={`text-[10px] font-bold flex items-center justify-end gap-0.5 ${varM > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {varM > 0 ? '+' : ''}{(varM * 100).toFixed(1)}%
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Gráfico: Evolución de Facturación por Seller (Ubicado debajo de la tabla) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 shrink-0">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center mb-4 gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Evolución de Facturación por Seller</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/60 uppercase">
                {currencyView === 'ORIGINAL' && selectedCountryFilter !== 'ALL'
                  ? `Moneda: ${COUNTRY_CONFIG[selectedCountryFilter]?.defaultCurrency}`
                  : `Unificado en: ${processedData.globalCurrency}`}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {selectedSeller 
                ? `Visualizando únicamente: ${selectedSeller}`
                : `Composición mensual con valores convertidos a escala unificada para análisis real.`}
            </p>
          </div>
          {selectedSeller && (
            <button
              onClick={() => setSelectedSeller(null)}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors border border-blue-200 flex items-center gap-1.5 self-start sm:self-auto"
            >
              <span>✕ Ver todos los clientes</span>
            </button>
          )}
        </div>

        <div className="h-[380px] w-full">
          {loading ? (
             <div className="animate-pulse w-full h-full bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 text-xs">
               Cargando gráfico...
             </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart 
                data={processedData.chartDataset} 
                margin={{ top: 10, right: 15, left: 10, bottom: 25 }} 
                stackOffset={valueType === 'relative' ? 'expand' : 'none'}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis 
                  dataKey="name" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 11, fill: '#64748B' }} 
                  dy={10} 
                />
                <YAxis 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 11, fill: '#64748B' }} 
                  tickFormatter={(value) => {
                    if (valueType === 'relative') return `${(value * 100).toFixed(0)}%`;
                    const cur = currencyView === 'ORIGINAL' && selectedCountryFilter !== 'ALL'
                      ? (COUNTRY_CONFIG[selectedCountryFilter]?.defaultCurrency || 'USD')
                      : processedData.globalCurrency;
                    return formatMoney(value, cur, true);
                  }} 
                />
                <Tooltip 
                  content={<CustomTooltip />} 
                  cursor={{ fill: 'rgba(73, 129, 251, 0.05)' }} 
                  wrapperStyle={{ zIndex: 50 }}
                />
                <Legend 
                  iconType="circle" 
                  wrapperStyle={{ fontSize: '11px', paddingTop: '16px', color: '#64748B' }} 
                />
                {processedData.chartSellerNames.filter(name => !selectedSeller || name === selectedSeller).map((name, index) => {
                  const colors = [
                    '#4981FB', '#FF5100', '#10B981', '#F59E0B', '#8B5CF6', 
                    '#06B6D4', '#EC4899', '#14B8A6', '#6366F1'
                  ];
                  const isOthers = name === 'Otros';
                  const color = isOthers ? '#94A3B8' : colors[index % colors.length];
                  return (
                    <Bar key={name} dataKey={name} stackId="a" fill={color}>
                      {processedData.chartDataset.map((entry, idx) => {
                         const isProjected = entry[`${name}_estado`] === 'PROYECTADO';
                         return (
                           <Cell 
                             key={`cell-${idx}`} 
                             fill={isProjected ? 'transparent' : color} 
                             stroke={color} 
                             strokeDasharray={isProjected ? "4 4" : undefined}
                             strokeWidth={isProjected ? 2 : 0} 
                           />
                         );
                      })}
                    </Bar>
                  );
                })}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 6. Estacionalidad Inferior (DOW, DOM, Mensual) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 shrink-0">
        {/* Gráfico Día de la Semana */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col h-[280px]">
          <div className="flex items-center gap-2 mb-3 text-slate-800">
            <LucideBarChart size={18} className="text-blue-500" />
            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-700">Estacionalidad: Día de la Semana</h3>
          </div>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartDOW} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#6B7280' }} dy={10} />
                <YAxis 
                  domain={['dataMin - 0.1', 'dataMax + 0.1']} 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fill: '#6B7280' }} 
                  tickFormatter={(val) => val.toFixed(2)}
                />
                <Tooltip 
                  contentStyle={{ borderRadius: '8px', border: '1px solid #F3F4F6', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                  formatter={(val: any) => [`Índice: ${val.toFixed(2)}`, 'Peso']}
                />
                <ReferenceLine y={1} stroke="#000000" strokeWidth={1} />
                <ReferenceLine y={avgDOW} stroke="#6B7280" strokeDasharray="3 3" />
                <Bar dataKey="value" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Gráfico Día del Mes */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col h-[280px]">
          <div className="flex items-center gap-2 mb-3 text-slate-800">
            <LucideBarChart size={18} className="text-emerald-500" />
            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-700">Estacionalidad: Día del Mes</h3>
          </div>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartDOM} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#6B7280' }} dy={10} interval="preserveStartEnd" minTickGap={20} />
                <YAxis 
                  domain={['dataMin - 0.1', 'dataMax + 0.1']} 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fill: '#6B7280' }} 
                  tickFormatter={(val) => val.toFixed(2)}
                />
                <Tooltip 
                  contentStyle={{ borderRadius: '8px', border: '1px solid #F3F4F6', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                  formatter={(val: any) => [`Índice: ${val.toFixed(2)}`, 'Peso']}
                />
                <ReferenceLine y={1} stroke="#000000" strokeWidth={1} />
                <ReferenceLine y={avgDOM} stroke="#6B7280" strokeDasharray="3 3" />
                <Bar dataKey="value" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Gráfico Mensual */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 flex flex-col h-[280px]">
          <div className="flex items-center gap-2 mb-3 text-slate-800">
            <LucideBarChart size={18} className="text-purple-500" />
            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-700">Estacionalidad: Mensual (12 Meses)</h3>
          </div>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartMensual} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#6B7280' }} dy={10} />
                <YAxis 
                  domain={['dataMin - 0.1', 'dataMax + 0.1']} 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 10, fill: '#6B7280' }} 
                  tickFormatter={(val) => val.toFixed(2)}
                />
                <Tooltip 
                  contentStyle={{ borderRadius: '8px', border: '1px solid #F3F4F6', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                  formatter={(val: any) => [`Índice: ${val.toFixed(2)}`, 'Peso']}
                />
                <ReferenceLine y={1} stroke="#000000" strokeWidth={1} />
                <ReferenceLine y={avgMensual} stroke="#6B7280" strokeDasharray="3 3" />
                <Bar dataKey="value" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* DIÁLOGO MODAL DE CONFIRMACIÓN - OPCIÓN B */}
      {confirmGmvDialog && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200/90 max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-150">
            
            {/* Header del Diálogo */}
            <div className="bg-slate-50/80 px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold shadow-xs">
                  <Sliders size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Confirmar Registro de Ventas
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {confirmGmvDialog.sellerName} • {formatMonthStr(confirmGmvDialog.periodo)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmGmvDialog(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-200/60 transition-colors"
                title="Cancelar (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            {/* Contenido */}
            <div className="p-6 space-y-4">
              
              {/* Tarjeta con el Monto Ingresado */}
              <div className="bg-slate-50/80 rounded-2xl p-4 border border-slate-200/80 text-center">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Monto a registrar ({confirmGmvDialog.displayMoneda})
                </span>
                <span className="text-3xl font-black text-slate-900 font-mono">
                  {formatMoney(confirmGmvDialog.numInput, confirmGmvDialog.displayMoneda)}
                </span>
                {currencyView !== 'ORIGINAL' && confirmGmvDialog.rowMonedaOrigen !== confirmGmvDialog.displayMoneda && (
                  <span className="text-[10px] text-blue-600 font-medium block mt-1">
                    (Se convertirá automáticamente a {confirmGmvDialog.rowMonedaOrigen} para la base de datos)
                  </span>
                )}
              </div>

              {/* Pregunta */}
              <div className="text-center pt-1">
                <p className="text-sm font-bold text-slate-800">
                  ¿Cómo deseas guardar este valor para {formatMonthStr(confirmGmvDialog.periodo)}?
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Seleccioná el estado contable que le corresponde a este registro:
                </p>
              </div>

              {/* Tarjetas de Acción / Selección de Estado */}
              <div className="grid grid-cols-1 gap-3 pt-1">
                
                {/* Opción 1: REAL (Cerrado) */}
                <button
                  type="button"
                  onClick={() => handleExecuteSaveGmv('REAL')}
                  className="group p-4 rounded-2xl border-2 border-slate-200 hover:border-blue-600 bg-white hover:bg-blue-50/40 text-left transition-all flex items-start gap-3.5 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-xs hover:shadow-md cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 font-bold group-hover:scale-105 transition-transform">
                    <ShieldCheck size={20} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold text-slate-900 group-hover:text-blue-700">
                        🔵 Guardar como Real (Cerrado)
                      </span>
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                        Mes Cerrado
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 leading-snug">
                      Facturación definitiva confirmada de cierre. La celda y el gráfico se mostrarán con la <strong>barra azul sólida</strong> de mes cerrado, sin etiqueta *PROY.
                    </p>
                  </div>
                </button>

                {/* Opción 2: PROYECTADO (Forecast) */}
                <button
                  type="button"
                  onClick={() => handleExecuteSaveGmv('PROYECTADO')}
                  className="group p-4 rounded-2xl border-2 border-slate-200 hover:border-orange-500 bg-white hover:bg-orange-50/40 text-left transition-all flex items-start gap-3.5 focus:outline-none focus:ring-2 focus:ring-orange-500 shadow-xs hover:shadow-md cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0 font-bold group-hover:scale-105 transition-transform">
                    <TrendingUp size={20} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-extrabold text-slate-900 group-hover:text-orange-700">
                        🟠 Guardar como Proyectado (Forecast)
                      </span>
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-200">
                        Estimación
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 leading-snug">
                      Estimación predictiva para análisis de cartera. Conservará la <strong>barra naranja</strong> y la etiqueta <strong>*PROY</strong> para seguimiento futuro.
                    </p>
                  </div>
                </button>

              </div>

            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-6 py-3.5 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-[11px] text-slate-400">
                Podrás volver a editar o cambiar el estado en cualquier momento.
              </span>
              <button
                type="button"
                onClick={() => setConfirmGmvDialog(null)}
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-200/50 text-slate-600 font-semibold transition-colors"
              >
                Cancelar (Esc)
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
