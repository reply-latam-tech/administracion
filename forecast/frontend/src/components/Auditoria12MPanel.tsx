"use client";

import React, { useEffect, useMemo, useState } from "react";
import ReactECharts from "echarts-for-react";
import {
  Activity,
  AlertTriangle,
  Calendar,
  Filter,
  Layers,
  RefreshCw,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import CountryFlag from "@/components/CountryFlag";
import TableExportButton from "@/components/TableExportButton";
import { ExportData } from "@/lib/exportUtils";

interface SellerInfo {
  seller_id: number;
  nombre: string;
  pais: string;
  moneda: string;
  activo: boolean;
}

interface SnapshotRow {
  fecha_corte: string;
  seller_id: number;
  periodo_proyectado: string;
  valor_proyectado: number;
  estado?: string;
  moneda: string;
  es_api: boolean;
}

interface Auditoria12MResponse {
  currentPeriod: string;
  selectedPeriodo: string;
  availablePeriodos: string[];
  horizonPeriodos: string[];
  sellers: SellerInfo[];
  snapshots: SnapshotRow[];
  multiHorizonRaw: SnapshotRow[];
  realBySeller: Record<number, number>;
  rateByPeriodo: Record<string, Record<string, number>>;
}

type DisplayCurrency = "USD" | "ARS" | "ORIGIN";
type ApiFilter = "ALL" | "API" | "NO_API";
type ChartMode = "EVOLUTION" | "MULTI_HORIZON";
type CompareWindow = "FIRST" | "PREV_DAY" | "DAYS_7";

const MONTH_NAMES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function formatPeriodoLabel(periodo: string, currentPeriod: string): string {
  const [y, m] = periodo.split("-").map(Number);
  const [cy, cm] = currentPeriod.split("-").map(Number);
  const diff = (y - cy) * 12 + (m - cm);
  const tag = diff === 0 ? "T0" : diff > 0 ? `T+${diff}` : `T${diff}`;
  return `${MONTH_NAMES[m - 1]} ${y} (${tag})`;
}

function formatMoney(val: number, currency: string): string {
  const prefix = currency === "USD" ? "US$ " : "$ ";
  return (
    prefix +
    Math.round(val).toLocaleString("es-AR", {
      maximumFractionDigits: 0,
    })
  );
}

function convertValue(
  amount: number,
  fromCurrency: string,
  toCurrency: DisplayCurrency,
  periodo: string,
  rateByPeriodo: Record<string, Record<string, number>>
): number {
  const from = (fromCurrency || "ARS").toUpperCase();
  if (toCurrency === "ORIGIN" || from === toCurrency) return amount;
  const rates = rateByPeriodo[periodo] || rateByPeriodo[Object.keys(rateByPeriodo).sort().pop() || ""] || { USD: 1, ARS: 1 };
  const fromRate = rates[from] || 1;
  const usdVal = from === "USD" ? amount : amount / fromRate;
  if (toCurrency === "USD") return usdVal;
  const arsRate = rates["ARS"] || 1;
  return usdVal * arsRate;
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) {
    return <span className="text-[10px] text-slate-400">1 día</span>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 72;
  const h = 22;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (w - 4) + 2;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={w} height={h} className="inline-block overflow-visible">
      <polyline fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

export default function Auditoria12MPanel() {
  const [data, setData] = useState<Auditoria12MResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPeriodo, setSelectedPeriodo] = useState<string>("");
  const [paisFilter, setPaisFilter] = useState<string>("ALL");
  const [currency, setCurrency] = useState<DisplayCurrency>("USD");
  const [apiFilter, setApiFilter] = useState<ApiFilter>("ALL");
  const [selectedSellerId, setSelectedSellerId] = useState<string>("ALL");
  const [searchText, setSearchText] = useState<string>("");
  const [chartMode, setChartMode] = useState<ChartMode>("EVOLUTION");
  const [showTop5Breakdown, setShowTop5Breakdown] = useState<boolean>(false);
  const [compareWindow, setCompareWindow] = useState<CompareWindow>("FIRST");
  const [sortBy, setSortBy] = useState<"abs_pct" | "abs_diff" | "zscore" | "latest">("abs_pct");

  const loadData = async (periodoParam?: string) => {
    setLoading(true);
    setError(null);
    try {
      const q = periodoParam ? `?periodo=${encodeURIComponent(periodoParam)}` : "";
      const res = await fetch(`/api/admin/auditoria-12m${q}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error cargando auditoría 12M");
      setData(json);
      if (!periodoParam) {
        setSelectedPeriodo(json.selectedPeriodo);
      }
    } catch (e: any) {
      setError(e.message || "Error inesperado");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handlePeriodoChange = (newPeriodo: string) => {
    setSelectedPeriodo(newPeriodo);
    loadData(newPeriodo);
  };

  const canUseOriginCurrency = paisFilter !== "ALL" || selectedSellerId !== "ALL";

  useEffect(() => {
    if (!canUseOriginCurrency && currency === "ORIGIN") {
      setCurrency("USD");
    }
  }, [canUseOriginCurrency, currency]);

  const effectiveCurrencyLabel = useMemo(() => {
    if (currency !== "ORIGIN") return currency;
    if (selectedSellerId !== "ALL" && data) {
      const s = data.sellers.find((x) => String(x.seller_id) === selectedSellerId);
      return s?.moneda || "ARS";
    }
    if (paisFilter === "AR") return "ARS";
    if (paisFilter === "CL") return "CLP";
    if (paisFilter === "CO") return "COP";
    if (paisFilter === "MX") return "MXN";
    return "USD";
  }, [currency, paisFilter, selectedSellerId, data]);

  const computed = useMemo(() => {
    if (!data) return null;

    const sellerMap = new Map<number, SellerInfo>(data.sellers.map((s) => [s.seller_id, s]));

    // Filtrar snapshots por país, API y búsqueda (para tabla) + seller seleccionado (para gráfico)
    const filteredForTable = data.snapshots.filter((row) => {
      const s = sellerMap.get(row.seller_id);
      if (!s) return false;
      if (paisFilter !== "ALL" && s.pais !== paisFilter) return false;
      if (apiFilter === "API" && !row.es_api) return false;
      if (apiFilter === "NO_API" && row.es_api) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        if (!s.nombre.toLowerCase().includes(q) && !String(s.seller_id).includes(q)) return false;
      }
      return true;
    });

    const filteredForChart =
      selectedSellerId === "ALL"
        ? filteredForTable
        : filteredForTable.filter((r) => String(r.seller_id) === selectedSellerId);

    const allDates = Array.from(new Set(filteredForChart.map((r) => r.fecha_corte))).sort();
    const tableDates = Array.from(new Set(filteredForTable.map((r) => r.fecha_corte))).sort();

    const targetPeriodo = data.selectedPeriodo;

    // Serie agregada por fecha_corte
    const totalByDate = new Map<string, number>();
    for (const r of filteredForChart) {
      const val = convertValue(r.valor_proyectado, r.moneda, currency, targetPeriodo, data.rateByPeriodo);
      totalByDate.set(r.fecha_corte, (totalByDate.get(r.fecha_corte) || 0) + val);
    }

    // Cierre real agregado (solo si hay reales cargados para este período)
    const sellerIdsInChart = Array.from(new Set(filteredForChart.map((r) => r.seller_id)));
    let hasRealClose = false;
    let totalRealClose = 0;
    for (const sid of sellerIdsInChart) {
      if (data.realBySeller[sid] !== undefined) {
        hasRealClose = true;
        const s = sellerMap.get(sid);
        totalRealClose += convertValue(
          data.realBySeller[sid],
          s?.moneda || "ARS",
          currency,
          targetPeriodo,
          data.rateByPeriodo
        );
      }
    }

    // Construir serie por seller para tabla Top Movers & Z-Score
    const bySeller = new Map<number, { seller: SellerInfo; esApi: boolean; byDate: Map<string, number> }>();
    for (const r of filteredForTable) {
      const s = sellerMap.get(r.seller_id);
      if (!s) continue;
      if (!bySeller.has(r.seller_id)) {
        bySeller.set(r.seller_id, { seller: s, esApi: r.es_api, byDate: new Map() });
      }
      const val = convertValue(r.valor_proyectado, r.moneda, currency, targetPeriodo, data.rateByPeriodo);
      bySeller.get(r.seller_id)!.byDate.set(r.fecha_corte, val);
    }

    const latestDate = tableDates[tableDates.length - 1];
    let baseDate = tableDates[0];
    if (compareWindow === "PREV_DAY" && tableDates.length >= 2) {
      baseDate = tableDates[tableDates.length - 2];
    } else if (compareWindow === "DAYS_7" && tableDates.length >= 2) {
      const idx = Math.max(0, tableDates.length - 8);
      baseDate = tableDates[idx];
    }

    const rawRows = Array.from(bySeller.values()).map(({ seller, esApi, byDate }) => {
      const series = tableDates.map((d) => byDate.get(d) ?? null).filter((v): v is number => v !== null);
      const latestVal = latestDate ? (byDate.get(latestDate) ?? 0) : 0;
      const baseVal = baseDate ? (byDate.get(baseDate) ?? latestVal) : latestVal;

      const realRaw = data.realBySeller[seller.seller_id];
      const realVal =
        realRaw !== undefined
          ? convertValue(realRaw, seller.moneda, currency, targetPeriodo, data.rateByPeriodo)
          : null;

      // Métrica principal de desvío: contra Real si cerró, sino contra fecha base
      const refVal = realVal !== null ? realVal : baseVal;
      const diff = latestVal - refVal;
      const pct = refVal > 0 ? (diff / refVal) * 100 : latestVal > 0 && refVal === 0 ? 100 : 0;

      return {
        seller_id: seller.seller_id,
        nombre: seller.nombre,
        pais: seller.pais,
        moneda: seller.moneda,
        es_api: esApi,
        baseVal,
        latestVal,
        realVal,
        diff,
        pct,
        series,
      };
    });

    // Calcular Z-Score sobre `pct` entre las cuentas visibles
    const pcts = rawRows.map((r) => r.pct);
    const meanPct = pcts.length > 0 ? pcts.reduce((a, b) => a + b, 0) / pcts.length : 0;
    const variance =
      pcts.length > 1
        ? pcts.reduce((a, b) => a + Math.pow(b - meanPct, 2), 0) / pcts.length
        : 0;
    const stdPct = Math.sqrt(variance);

    const tableRows = rawRows.map((r) => {
      const zscore = stdPct > 0.0001 ? (r.pct - meanPct) / stdPct : 0;
      return { ...r, zscore };
    });

    tableRows.sort((a, b) => {
      if (sortBy === "abs_pct") return Math.abs(b.pct) - Math.abs(a.pct);
      if (sortBy === "abs_diff") return Math.abs(b.diff) - Math.abs(a.diff);
      if (sortBy === "zscore") return Math.abs(b.zscore) - Math.abs(a.zscore);
      return b.latestVal - a.latestVal;
    });

    // Top 5 cuentas para breakdown en el gráfico
    const top5Sellers = [...tableRows]
      .sort((a, b) => b.latestVal - a.latestVal)
      .slice(0, 5)
      .map((r) => bySeller.get(r.seller_id)!);

    // Multi-horizonte series
    const multiDates = Array.from(new Set(data.multiHorizonRaw.map((r) => r.fecha_corte))).sort();
    const multiByPeriodo = new Map<string, Map<string, number>>();
    for (const p of data.horizonPeriodos) {
      multiByPeriodo.set(p, new Map());
    }
    for (const r of data.multiHorizonRaw) {
      const s = sellerMap.get(r.seller_id);
      if (!s) continue;
      if (paisFilter !== "ALL" && s.pais !== paisFilter) continue;
      if (apiFilter === "API" && !r.es_api) continue;
      if (apiFilter === "NO_API" && r.es_api) continue;
      if (selectedSellerId !== "ALL" && String(r.seller_id) !== selectedSellerId) continue;
      const val = convertValue(r.valor_proyectado, r.moneda, currency, r.periodo_proyectado, data.rateByPeriodo);
      const mapP = multiByPeriodo.get(r.periodo_proyectado);
      if (mapP) {
        mapP.set(r.fecha_corte, (mapP.get(r.fecha_corte) || 0) + val);
      }
    }

    // KPIs consolidados del filtro de gráfico
    const chartLatestVal = allDates.length ? totalByDate.get(allDates[allDates.length - 1]) || 0 : 0;
    const chartBaseDate =
      compareWindow === "PREV_DAY" && allDates.length >= 2
        ? allDates[allDates.length - 2]
        : compareWindow === "DAYS_7" && allDates.length >= 2
        ? allDates[Math.max(0, allDates.length - 8)]
        : allDates[0];
    const chartBaseVal = chartBaseDate ? totalByDate.get(chartBaseDate) || 0 : chartLatestVal;
    const chartDeltaPct = chartBaseVal > 0 ? ((chartLatestVal - chartBaseVal) / chartBaseVal) * 100 : 0;

    // MAPE si hay cierre real
    const realRowsOnly = tableRows.filter((r) => r.realVal !== null && r.realVal > 0);
    const mape =
      realRowsOnly.length > 0
        ? realRowsOnly.reduce((sum, r) => sum + Math.abs(r.pct), 0) / realRowsOnly.length
        : null;

    const outliers = tableRows.filter((r) => Math.abs(r.zscore) >= 2);

    return {
      allDates,
      tableDates,
      latestDate,
      baseDate,
      totalByDate,
      hasRealClose,
      totalRealClose,
      tableRows,
      top5Sellers,
      multiDates,
      multiByPeriodo,
      chartLatestVal,
      chartDeltaPct,
      mape,
      outliers,
      apiCount: tableRows.filter((r) => r.es_api).length,
      noApiCount: tableRows.filter((r) => !r.es_api).length,
    };
  }, [data, paisFilter, currency, apiFilter, selectedSellerId, searchText, compareWindow, sortBy]);

  const chartOption = useMemo(() => {
    if (!data || !computed) return {};

    if (chartMode === "MULTI_HORIZON") {
      const colors = ["#2563eb", "#f59e0b", "#10b981", "#8b5cf6"];
      return {
        tooltip: {
          trigger: "axis",
          valueFormatter: (v: number) => formatMoney(Number(v || 0), effectiveCurrencyLabel),
        },
        legend: { top: 0, textStyle: { fontSize: 11 } },
        grid: { left: 16, right: 20, top: 38, bottom: 24, containLabel: true },
        xAxis: {
          type: "category",
          data: computed.multiDates,
          axisLabel: { fontSize: 11, color: "#64748b" },
        },
        yAxis: {
          type: "value",
          axisLabel: {
            fontSize: 11,
            color: "#64748b",
            formatter: (v: number) =>
              v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : `${v}`,
          },
          splitLine: { lineStyle: { color: "#f1f5f9" } },
        },
        series: data.horizonPeriodos.map((p, i) => ({
          name: formatPeriodoLabel(p, data.currentPeriod),
          type: "line",
          smooth: true,
          symbolSize: 7,
          lineStyle: { width: 2.5, color: colors[i % colors.length] },
          itemStyle: { color: colors[i % colors.length] },
          data: computed.multiDates.map((d) => Math.round(computed.multiByPeriodo.get(p)?.get(d) || 0)),
        })),
      };
    }

    // Modo EVOLUTION
    const mainSeriesData = computed.allDates.map((d) => Math.round(computed.totalByDate.get(d) || 0));
    const series: any[] = [
      {
        name:
          selectedSellerId === "ALL"
            ? `Total ${paisFilter === "ALL" ? "Consolidado" : paisFilter}`
            : data.sellers.find((s) => String(s.seller_id) === selectedSellerId)?.nombre || "Cuenta",
        type: "line",
        smooth: true,
        symbolSize: 8,
        lineStyle: { width: 3, color: "#2563eb" },
        itemStyle: { color: "#2563eb" },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(37, 99, 235, 0.18)" },
              { offset: 1, color: "rgba(37, 99, 235, 0.01)" },
            ],
          },
        },
        data: mainSeriesData,
        ...(computed.hasRealClose
          ? {
              markLine: {
                symbol: "none",
                lineStyle: { type: "dashed", color: "#10b981", width: 2 },
                label: {
                  formatter: `Cierre REAL: ${formatMoney(computed.totalRealClose, effectiveCurrencyLabel)}`,
                  position: "insideEndTop",
                  color: "#059669",
                  fontWeight: "bold",
                },
                data: [{ yAxis: Math.round(computed.totalRealClose) }],
              },
            }
          : {}),
      },
    ];

    if (showTop5Breakdown && selectedSellerId === "ALL") {
      const palette = ["#f59e0b", "#10b981", "#8b5cf6", "#ec4899", "#06b6d4"];
      computed.top5Sellers.forEach((item, idx) => {
        series.push({
          name: item.seller.nombre,
          type: "line",
          smooth: true,
          symbolSize: 5,
          lineStyle: { width: 1.75, type: "dashed", color: palette[idx % palette.length] },
          itemStyle: { color: palette[idx % palette.length] },
          data: computed.allDates.map((d) => Math.round(item.byDate.get(d) || 0)),
        });
      });
    }

    return {
      tooltip: {
        trigger: "axis",
        valueFormatter: (v: number) => formatMoney(Number(v || 0), effectiveCurrencyLabel),
      },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      grid: { left: 16, right: 20, top: 38, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: computed.allDates,
        axisLabel: { fontSize: 11, color: "#64748b" },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          fontSize: 11,
          color: "#64748b",
          formatter: (v: number) =>
            v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : `${v}`,
        },
        splitLine: { lineStyle: { color: "#f1f5f9" } },
      },
      series,
    };
  }, [data, computed, chartMode, effectiveCurrencyLabel, selectedSellerId, paisFilter, showTop5Breakdown]);

  const getExportData = (): ExportData => {
    if (!computed || !data) {
      return { filename: "auditoria_12m", headers: [], rows: [] };
    }
    return {
      filename: `auditoria_12m_${data.selectedPeriodo}_${effectiveCurrencyLabel}`,
      headers: [
        "ID Seller",
        "Cuenta",
        "País",
        "API",
        `Base (${computed.baseDate || "-"})`,
        `Último (${computed.latestDate || "-"})`,
        "Cierre Real",
        "Desvío",
        "Desvío %",
        "Z-Score",
      ],
      rows: computed.tableRows.map((r) => [
        r.seller_id,
        r.nombre,
        r.pais,
        r.es_api ? "SÍ" : "NO",
        Math.round(r.baseVal),
        Math.round(r.latestVal),
        r.realVal !== null ? Math.round(r.realVal) : "",
        Math.round(r.diff),
        `${r.pct.toFixed(2)}%`,
        r.zscore.toFixed(2),
      ]),
    };
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm">
        <RefreshCw className="animate-spin mx-auto mb-2 text-blue-600" size={24} />
        Cargando evolución diaria de proyecciones 12M...
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-700 text-sm">
        Error cargando Auditoría 12M: {error}
      </div>
    );
  }

  if (!data || !computed) return null;

  const selectedSellerObj =
    selectedSellerId !== "ALL"
      ? data.sellers.find((s) => String(s.seller_id) === selectedSellerId)
      : null;

  return (
    <div className="space-y-5">
      {/* Barra de Filtros Globales */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-wrap items-center gap-3">
        {/* Mes proyectado */}
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
          <Calendar size={14} className="text-blue-600" />
          <span className="text-slate-500 font-medium">Mes Proyectado:</span>
          <select
            value={selectedPeriodo}
            onChange={(e) => handlePeriodoChange(e.target.value)}
            className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
          >
            {(data.availablePeriodos.length > 0 ? data.availablePeriodos : [data.selectedPeriodo]).map((p) => (
              <option key={p} value={p}>
                {formatPeriodoLabel(p, data.currentPeriod)}
              </option>
            ))}
          </select>
        </div>

        {/* País */}
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
          <Filter size={13} className="text-slate-500" />
          <span className="text-slate-500 font-medium">País:</span>
          <select
            value={paisFilter}
            onChange={(e) => {
              setPaisFilter(e.target.value);
              setSelectedSellerId("ALL");
            }}
            className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
          >
            <option value="ALL">Todos (Consolidado)</option>
            <option value="AR">Argentina (AR)</option>
            <option value="CL">Chile (CL)</option>
            <option value="CO">Colombia (CO)</option>
            <option value="MX">México (MX)</option>
            <option value="US">USA (US)</option>
          </select>
        </div>

        {/* Moneda */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
          {(["USD", "ARS", "ORIGIN"] as DisplayCurrency[]).map((c) => {
            const disabled = c === "ORIGIN" && !canUseOriginCurrency;
            return (
              <button
                key={c}
                disabled={disabled}
                onClick={() => setCurrency(c)}
                title={disabled ? "Filtrá un país o cuenta para ver en moneda origen" : ""}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  currency === c ? "bg-blue-600 text-white shadow-2xs" : "text-slate-600 hover:bg-white"
                }`}
              >
                {c === "ORIGIN" ? "Moneda Origen" : c}
              </button>
            );
          })}
        </div>

        {/* API vs Manual */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
          {(
            [
              { id: "ALL", label: "Todas" },
              { id: "API", label: "Con API" },
              { id: "NO_API", label: "Sin API" },
            ] as { id: ApiFilter; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              onClick={() => setApiFilter(opt.id)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                apiFilter === opt.id ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Ventana de comparación */}
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
          <span className="text-slate-500 font-medium">Comparar:</span>
          <select
            value={compareWindow}
            onChange={(e) => setCompareWindow(e.target.value as CompareWindow)}
            className="bg-transparent font-bold text-slate-800 focus:outline-hidden cursor-pointer"
          >
            <option value="FIRST">Último vs. Primer Corte</option>
            <option value="PREV_DAY">Último vs. Día Anterior</option>
            <option value="DAYS_7">Último vs. Hace 7 días</option>
          </select>
        </div>

        {/* Buscador */}
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs flex-1 min-w-[180px]">
          <Search size={13} className="text-slate-400" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar cuenta o ID..."
            className="w-full bg-transparent text-slate-800 focus:outline-hidden"
          />
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>Proyección Último Corte ({computed.latestDate || "-"})</span>
            <Activity size={15} className="text-blue-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5">
            {formatMoney(computed.chartLatestVal, effectiveCurrencyLabel)}
          </div>
          <div className="text-xs mt-1 flex items-center gap-1">
            {computed.chartDeltaPct >= 0 ? (
              <TrendingUp size={13} className="text-emerald-600" />
            ) : (
              <TrendingDown size={13} className="text-rose-600" />
            )}
            <span className={computed.chartDeltaPct >= 0 ? "text-emerald-600 font-semibold" : "text-rose-600 font-semibold"}>
              {computed.chartDeltaPct >= 0 ? "+" : ""}
              {computed.chartDeltaPct.toFixed(2)}%
            </span>
            <span className="text-slate-400">vs. corte base</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>Cierre Real & Desvío</span>
            <Target size={15} className="text-emerald-600" />
          </div>
          {computed.hasRealClose ? (
            <>
              <div className="text-xl font-bold text-emerald-700 mt-1.5">
                {formatMoney(computed.totalRealClose, effectiveCurrencyLabel)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                MAPE cartera: <strong className="text-slate-800">{computed.mape?.toFixed(2)}%</strong>
              </div>
            </>
          ) : (
            <>
              <div className="text-base font-bold text-amber-700 mt-2">Mes en curso / futuro</div>
              <div className="text-xs text-slate-400 mt-1">
                {computed.allDates.length} {computed.allDates.length === 1 ? "día" : "días"} muestreados en snapshot
              </div>
            </>
          )}
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>Outliers Estadísticos (|Z| ≥ 2)</span>
            <AlertTriangle size={15} className="text-amber-500" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5">
            {computed.outliers.length} {computed.outliers.length === 1 ? "cuenta" : "cuentas"}
          </div>
          <div className="text-xs text-slate-500 mt-1 truncate">
            {computed.outliers.length > 0
              ? `Mayor desvío: ${computed.outliers[0].nombre} (Z=${computed.outliers[0].zscore.toFixed(1)})`
              : "Sin anomalías fuera de 2σ"}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            <span>Cobertura del Filtro</span>
            <Zap size={15} className="text-indigo-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5">
            {computed.tableRows.length} Cuentas
          </div>
          <div className="text-xs text-slate-500 mt-1">
            <span className="text-emerald-700 font-semibold">{computed.apiCount} Con API</span> ·{" "}
            <span className="text-slate-600">{computed.noApiCount} Sin API</span>
          </div>
        </div>
      </div>

      {/* Gráfico Principal Único */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-slate-900">
                {chartMode === "EVOLUTION"
                  ? `Evolución Diaria — ${formatPeriodoLabel(data.selectedPeriodo, data.currentPeriod)}`
                  : "Arrastre Multi-Horizonte (T0 vs T+1..T+3)"}
              </h2>
              {selectedSellerObj && (
                <button
                  onClick={() => setSelectedSellerId("ALL")}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-xs font-bold hover:bg-blue-200 cursor-pointer"
                >
                  <span>Cuenta: {selectedSellerObj.nombre}</span>
                  <X size={12} />
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Eje X = fecha de corte diaria · Valores en {effectiveCurrencyLabel} · Hacé clic en cualquier fila abajo para aislar una cuenta.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {chartMode === "EVOLUTION" && selectedSellerId === "ALL" && (
              <button
                onClick={() => setShowTop5Breakdown((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  showTop5Breakdown
                    ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                    : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-white"
                }`}
              >
                {showTop5Breakdown ? "Ocultar Top 5" : "+ Ver Top 5 cuentas"}
              </button>
            )}

            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
              <button
                onClick={() => setChartMode("EVOLUTION")}
                className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                  chartMode === "EVOLUTION" ? "bg-blue-600 text-white" : "text-slate-600"
                }`}
              >
                Mes puntual
              </button>
              <button
                onClick={() => setChartMode("MULTI_HORIZON")}
                className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer flex items-center gap-1 ${
                  chartMode === "MULTI_HORIZON" ? "bg-blue-600 text-white" : "text-slate-600"
                }`}
              >
                <Layers size={12} />
                Multi-horizonte
              </button>
            </div>
          </div>
        </div>

        <div className="h-[320px] w-full">
          <ReactECharts option={chartOption} style={{ height: "100%", width: "100%" }} notMerge />
        </div>
      </div>

      {/* Tabla Top Movers & Desvíos Estadísticos */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Ranking de Movimientos y Desvíos por Cuenta ({computed.tableRows.length})
            </h3>
            <p className="text-xs text-slate-500">
              Ordenado por impacto para detectar qué cuentas movieron la aguja sin revisar 47 gráficos.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <option value="abs_pct">Ordenar por |Desvío %|</option>
              <option value="abs_diff">Ordenar por |Desvío $|</option>
              <option value="zscore">Ordenar por |Z-Score|</option>
              <option value="latest">Ordenar por GMV Proyectado</option>
            </select>
            <TableExportButton getData={getExportData} label="Exportar Desvíos" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Cuenta</th>
                <th className="px-3 py-3 text-center">Conexión</th>
                <th className="px-3 py-3 text-right">Corte Base ({computed.baseDate || "-"})</th>
                <th className="px-3 py-3 text-right">Último Corte ({computed.latestDate || "-"})</th>
                {computed.hasRealClose && <th className="px-3 py-3 text-right">Cierre REAL</th>}
                <th className="px-3 py-3 text-right">Desvío %</th>
                <th className="px-3 py-3 text-center">Z-Score</th>
                <th className="px-4 py-3 text-center">Tendencia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {computed.tableRows.map((row) => {
                const isSelected = String(row.seller_id) === selectedSellerId;
                const zAbs = Math.abs(row.zscore);
                const zBadge =
                  zAbs >= 2
                    ? "bg-rose-100 text-rose-800 border-rose-200"
                    : zAbs >= 1.5
                    ? "bg-amber-100 text-amber-800 border-amber-200"
                    : "bg-slate-100 text-slate-600 border-slate-200";

                return (
                  <tr
                    key={row.seller_id}
                    onClick={() =>
                      setSelectedSellerId(isSelected ? "ALL" : String(row.seller_id))
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-blue-50/80 hover:bg-blue-100/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <CountryFlag code={row.pais} />
                        <div>
                          <div className="font-bold text-slate-800">{row.nombre}</div>
                          <div className="text-[10px] text-slate-400">
                            ID: {row.seller_id} · {row.moneda}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {row.es_api ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          API
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                          Manual
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                      {formatMoney(row.baseVal, effectiveCurrencyLabel)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                      {formatMoney(row.latestVal, effectiveCurrencyLabel)}
                    </td>
                    {computed.hasRealClose && (
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                        {row.realVal !== null ? formatMoney(row.realVal, effectiveCurrencyLabel) : "-"}
                      </td>
                    )}
                    <td
                      className={`px-3 py-2.5 text-right font-bold ${
                        row.pct > 0 ? "text-emerald-600" : row.pct < 0 ? "text-rose-600" : "text-slate-500"
                      }`}
                    >
                      {row.pct > 0 ? "+" : ""}
                      {row.pct.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${zBadge}`}>
                        {row.zscore >= 0 ? "+" : ""}
                        {row.zscore.toFixed(2)}σ
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <Sparkline
                        values={row.series}
                        color={row.pct >= 0 ? "#10b981" : "#f43f5e"}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
