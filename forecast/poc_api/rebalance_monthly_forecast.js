/**
 * rebalance_monthly_forecast.js
 * 
 * Rebalanceo Diario/Mensual Automático de Estacionalidad y Proyecciones Futuras (T+1..T+11)
 * + Snapshot Diario de 12 Meses (T0..T+11) en fact_proyecciones_diarias_12m.
 * 
 * Se ejecuta diariamente después de sync_daily_all.js (08:00 ART) y el día 1 de cada mes (09:00 ART).
 * 
 * Metodología:
 * 1. Lee historia REAL + T0 proyectado del día (deflactados a moneda constante en facturacion_real_historica).
 * 2. Recalcula pesos de estacionalidad mensual incorporando T0 ponderado por el avance del mes (día/días_del_mes)
 *    y actualiza estacionalidad_mensual mediante PATCH in-place (sin insertar filas duplicadas).
 * 3. Determina el volumen base desestacionalizado en moneda constante (promedio últimos 3 meses cerrados REAL).
 * 4. Actualiza en public.facturacion los meses futuros (T+1..T+11, > currentPeriod) con estacionalidad + inflación.
 * 5. Guarda una foto diaria de los 12 meses (T0..T+11) de todas las cuentas activas en fact_proyecciones_diarias_12m.
 */

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://hnowniqxrtxrrujgnhqj.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_KEY) {
    console.error("ERROR: SUPABASE_SERVICE_ROLE_KEY no está configurada.");
    process.exit(1);
}

const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json'
};

async function fetchJson(endpoint, options = {}) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
        headers,
        ...options
    });
    if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Error en ${endpoint} [${res.status}]: ${txt}`);
    }
    return res.json();
}

function getArgentinaDateInfo() {
    const now = new Date();
    const dStr = now.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }); // YYYY-MM-DD
    const [yearStr, monthStr, dayStr] = dStr.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const day = parseInt(dayStr, 10);
    const daysInMonth = new Date(year, month, 0).getDate();
    return {
        fechaCorte: dStr,
        currentPeriod: `${yearStr}-${monthStr}-01`,
        currentMonthNum: month,
        dayOfMonth: day,
        daysInMonth,
        alphaT0: Math.min(1, Math.max(0, day / daysInMonth))
    };
}

function addMonths(periodStr, n) {
    const [y, m] = periodStr.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

async function upsertEstacionalidadInPlace(sellerId, weights) {
    const existing = await fetchJson(
        `estacionalidad_mensual?seller_id=eq.${sellerId}&select=id,mes&order=id.asc`
    );

    const byMes = new Map();
    const duplicateIds = [];
    for (const row of existing) {
        if (!byMes.has(row.mes)) {
            byMes.set(row.mes, row.id);
        } else {
            duplicateIds.push(row.id);
        }
    }

    // Limpiar duplicados históricos si existieran
    if (duplicateIds.length > 0) {
        await fetch(
            `${SUPABASE_URL}/rest/v1/estacionalidad_mensual?id=in.(${duplicateIds.join(',')})`,
            { method: 'DELETE', headers }
        );
    }

    const toInsert = [];
    for (let m = 1; m <= 12; m++) {
        const w = weights[m];
        const existingId = byMes.get(m);
        if (existingId) {
            const patchRes = await fetch(
                `${SUPABASE_URL}/rest/v1/estacionalidad_mensual?id=eq.${existingId}`,
                {
                    method: 'PATCH',
                    headers: { ...headers, 'Prefer': 'return=minimal' },
                    body: JSON.stringify({ indice_peso: w })
                }
            );
            if (!patchRes.ok) {
                throw new Error(`PATCH estacionalidad id=${existingId}: ${await patchRes.text()}`);
            }
        } else {
            toInsert.push({ seller_id: sellerId, mes: m, indice_peso: w });
        }
    }

    if (toInsert.length > 0) {
        const insRes = await fetch(`${SUPABASE_URL}/rest/v1/estacionalidad_mensual`, {
            method: 'POST',
            headers: { ...headers, 'Prefer': 'return=minimal' },
            body: JSON.stringify(toInsert)
        });
        if (!insRes.ok) {
            throw new Error(`POST estacionalidad seller=${sellerId}: ${await insRes.text()}`);
        }
    }
}

async function saveDaily12MSnapshot({ fechaCorte, currentPeriod, sellers }) {
    const endPeriod = addMonths(currentPeriod, 11); // T0..T+11 = 12 meses
    console.log(`\n4. Guardando snapshot diario 12M (${currentPeriod} .. ${endPeriod}) para fecha ${fechaCorte}...`);

    // Detectar sellers con API consultando la tabla base 'ordenes' (1 fila reciente por seller, rápido y sin timeout)
    const prevMonth = addMonths(currentPeriod, -1);
    const apiSellerIds = new Set();
    await Promise.all(sellers.map(async (s) => {
        const sid = Number(s.id_seller);
        try {
            const r = await fetchJson(`ordenes?seller_id=eq.${sid}&date_created=gte.${prevMonth}&select=seller_id&limit=1`);
            if (Array.isArray(r) && r.length > 0) apiSellerIds.add(sid);
        } catch (_) {}
    }));

    const factRows = await fetchJson(
        `facturacion?select=seller_id,periodo,valor_facturado,estado&periodo=gte.${currentPeriod}&periodo=lte.${endPeriod}&limit=5000`
    );

    const sellerMap = new Map(sellers.map(s => [Number(s.id_seller), s]));
    const factMap = new Map();
    for (const f of factRows) {
        factMap.set(`${f.seller_id}|${f.periodo}`, f);
    }

    const snapshots = [];
    for (const s of sellers) {
        const sid = Number(s.id_seller);
        const moneda = s.moneda || 'ARS';
        const esApi = apiSellerIds.has(sid);
        for (let i = 0; i < 12; i++) {
            const p = addMonths(currentPeriod, i);
            const f = factMap.get(`${sid}|${p}`);
            if (!f) continue;
            snapshots.push({
                fecha_corte: fechaCorte,
                seller_id: sid,
                periodo_proyectado: p,
                valor_proyectado: Number(f.valor_facturado || 0),
                estado: f.estado || 'PROYECTADO',
                moneda,
                es_api: esApi
            });
        }
    }

    if (snapshots.length === 0) {
        console.log("   ⚠️ No se encontraron filas en public.facturacion para el horizonte 12M.");
        return;
    }

    const batchSize = 500;
    for (let i = 0; i < snapshots.length; i += batchSize) {
        const batch = snapshots.slice(i, i + batchSize);
        const res = await fetch(
            `${SUPABASE_URL}/rest/v1/fact_proyecciones_diarias_12m?on_conflict=fecha_corte,seller_id,periodo_proyectado`,
            {
                method: 'POST',
                headers: {
                    ...headers,
                    'Prefer': 'resolution=merge-duplicates,return=minimal'
                },
                body: JSON.stringify(batch)
            }
        );

        if (!res.ok) {
            const txt = await res.text();
            if (res.status === 404 || txt.includes('PGRST205') || txt.includes('does not exist')) {
                console.warn("   ⚠️ Tabla fact_proyecciones_diarias_12m aún no existe en Supabase. Ejecutá forecast/backend/migrations/17_tabla_proyecciones_diarias_12m.sql en SQL Editor.");
                return;
            }
            throw new Error(`Error guardando snapshot diario 12M [${res.status}]: ${txt}`);
        }
    }

    console.log(`   ✅ Snapshot diario 12M guardado: ${snapshots.length} filas (${sellers.length} sellers activos, fecha ${fechaCorte}).`);
}

async function main() {
    console.log("==================================================================");
    console.log("🚀 INICIANDO REBALANCEO DIARIO DE ESTACIONALIDAD Y FORECAST T+1..T+11");
    console.log("==================================================================");

    const { fechaCorte, currentPeriod, currentMonthNum, dayOfMonth, daysInMonth, alphaT0 } = getArgentinaDateInfo();
    console.log(`Fecha corte: ${fechaCorte} | Mes corriente (T0): ${currentPeriod} (día ${dayOfMonth}/${daysInMonth}, peso T0 α=${alphaT0.toFixed(3)})`);

    // 1. Obtener Sellers activos
    console.log("\n1. Obteniendo sellers registrados...");
    const sellers = await fetchJson('dim_sellers?select=id_seller,nombre_seller,pais,moneda&estado=eq.true');
    console.log(`Se encontraron ${sellers.length} sellers activos.`);

    // 2. Obtener curva de inflación
    console.log("\n2. Leyendo proyecciones de inflación...");
    const inflacionData = await fetchJson('inflacion?select=periodo,valor_inflacion,estado&order=periodo.asc');
    const maxInfPeriodo = inflacionData.reduce((max, r) => r.periodo > max ? r.periodo : max, '');
    console.log(`Curva de inflación cargada hasta el período: ${maxInfPeriodo}`);

    function getFactorInflacion(periodoOrigen) {
        let factor = 1.0;
        for (const r of inflacionData) {
            if (r.periodo > periodoOrigen && r.periodo <= maxInfPeriodo) {
                factor *= (1.0 + parseFloat(r.valor_inflacion));
            }
        }
        return factor;
    }

    // 3. Recalcular estacionalidad y proyectar para cada seller
    console.log("\n3. Procesando estacionalidad diaria (REAL + T0) y forecast futuro por seller...\n");
    let totalFilasActualizadas = 0;

    for (const seller of sellers) {
        const sellerId = seller.id_seller;
        const nombre = seller.nombre_seller;

        // A. Traer datos reales históricos + mes corriente T0 en moneda constante
        const allRows = await fetchJson(
            `facturacion_real_historica?seller_id=eq.${sellerId}&or=(estado.eq.REAL,periodo_origen.eq.${currentPeriod})&order=periodo_origen.desc`
        );

        const closedRealRows = (allRows || []).filter(r => r.estado === 'REAL' && r.periodo_origen < currentPeriod);
        const currentT0Row = (allRows || []).find(r => r.periodo_origen === currentPeriod);

        if (closedRealRows.length === 0 && !currentT0Row) {
            console.log(`--> ⚠️ Seller ${nombre} (${sellerId}): Sin historial REAL ni T0. Omitiendo.`);
            continue;
        }

        // B. Calcular pesos estacionales para los 12 meses (REAL histórico + T0 ponderado por α)
        const monthMap = {};
        for (let m = 1; m <= 12; m++) monthMap[m] = [];
        for (const r of closedRealRows) {
            const m = parseInt(r.periodo_origen.split('-')[1], 10);
            monthMap[m].push(parseFloat(r.valor_real));
        }

        const monthAvg = {};
        let totalAvg = 0;
        let countMonthsWithData = 0;
        for (let m = 1; m <= 12; m++) {
            const histVals = monthMap[m];
            const includeT0 = m === currentMonthNum && currentT0Row && currentT0Row.valor_real != null;

            if (histVals.length > 0 || includeT0) {
                let sum = histVals.reduce((a, b) => a + b, 0);
                let denom = histVals.length;
                if (includeT0) {
                    const weightT0 = histVals.length > 0 ? alphaT0 : 1.0;
                    sum += weightT0 * parseFloat(currentT0Row.valor_real);
                    denom += weightT0;
                }
                const avg = denom > 0 ? (sum / denom) : 0;
                monthAvg[m] = avg;
                totalAvg += avg;
                countMonthsWithData++;
            } else {
                monthAvg[m] = null;
            }
        }

        const globalAvg = countMonthsWithData > 0 ? (totalAvg / countMonthsWithData) : 1;
        const weights = {};
        for (let m = 1; m <= 12; m++) {
            weights[m] = monthAvg[m] !== null && globalAvg > 0 ? (monthAvg[m] / globalAvg) : 1.0;
        }

        // Actualizar estacionalidad_mensual IN-PLACE (PATCH por id, sin duplicar filas)
        try {
            await upsertEstacionalidadInPlace(sellerId, weights);
        } catch (e) {
            console.log(`    Aviso: No se pudo actualizar estacionalidad_mensual para ${sellerId}: ${e.message}`);
        }

        // C. Calcular Volumen Base Real Puro (promedio de los últimos 3 meses cerrados REAL)
        const baseSource = closedRealRows.length > 0 ? closedRealRows.slice(0, 3) : [currentT0Row];
        const volumenBaseReal = baseSource.reduce((sum, r) => sum + parseFloat(r.valor_real), 0) / baseSource.length;
        const ultimoMesReal = baseSource[0].periodo_origen;

        console.log(`📌 Seller: ${nombre} (${sellerId}) | Último real: ${ultimoMesReal} | Base constante: $${Math.round(volumenBaseReal).toLocaleString('es-AR')}`);

        // D. Generar y actualizar proyecciones para meses FUTUROS (> currentPeriod)
        const proyeccionesFuturas = [];
        const currentFactRes = await fetchJson(
            `facturacion?select=valor_facturado&seller_id=eq.${sellerId}&periodo=eq.${currentPeriod}`
        );
        let prevPeriodVal = currentFactRes?.[0]?.valor_facturado || null;

        for (const infRow of inflacionData) {
            const mesFuturo = infRow.periodo;
            if (mesFuturo <= currentPeriod) continue;

            const mesNum = parseInt(mesFuturo.split('-')[1], 10);
            const peso = weights[mesNum] || 1.0;
            const volumenRealEsperado = volumenBaseReal * peso;
            const factorInf = getFactorInflacion(mesFuturo);
            const volumenNominalProyectado = Math.round(volumenRealEsperado / factorInf);

            let varM = null;
            if (prevPeriodVal && prevPeriodVal > 0) {
                varM = parseFloat(((volumenNominalProyectado - prevPeriodVal) / prevPeriodVal).toFixed(4));
            }

            proyeccionesFuturas.push({
                seller_id: sellerId,
                periodo: mesFuturo,
                valor_facturado: volumenNominalProyectado,
                variacion_mensual: varM,
                estado: 'PROYECTADO'
            });

            prevPeriodVal = volumenNominalProyectado;
        }

        if (proyeccionesFuturas.length > 0) {
            const delRes = await fetch(
                `${SUPABASE_URL}/rest/v1/facturacion?seller_id=eq.${sellerId}&periodo=gt.${currentPeriod}&estado=eq.PROYECTADO`,
                { method: 'DELETE', headers }
            );
            if (!delRes.ok) {
                console.error(`    ❌ Error limpiando proyecciones previas de ${sellerId}:`, await delRes.text());
                continue;
            }

            const upsertRes = await fetch(`${SUPABASE_URL}/rest/v1/facturacion`, {
                method: 'POST',
                headers: {
                    ...headers,
                    'Prefer': 'return=minimal'
                },
                body: JSON.stringify(proyeccionesFuturas)
            });

            if (upsertRes.ok) {
                totalFilasActualizadas += proyeccionesFuturas.length;
                console.log(`    ✅ Proyectados ${proyeccionesFuturas.length} meses futuros (${proyeccionesFuturas[0].periodo} .. ${proyeccionesFuturas[proyeccionesFuturas.length - 1].periodo})`);
            } else {
                console.error(`    ❌ Error al guardar en facturacion:`, await upsertRes.text());
            }
        }
    }

    // 4. Guardar snapshot diario 12M (T0..T+11) de todas las cuentas activas
    await saveDaily12MSnapshot({ fechaCorte, currentPeriod, sellers });

    console.log("\n==================================================================");
    console.log(`🎉 REBALANCEO FINALIZADO CON ÉXITO: ${totalFilasActualizadas} meses futuros actualizados.`);
    console.log("==================================================================");
}

main().catch(err => {
    console.error("Error fatal en rebalanceo:", err);
    process.exit(1);
});
