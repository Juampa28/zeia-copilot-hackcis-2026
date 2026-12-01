import { useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Fan,
  Lightbulb,
  Moon,
  Plug,
  Snowflake,
  TrendingUp,
} from "lucide-react";
import { formatPEN, postToggleAction } from "@/lib/api";
import type {
  BusinessAreaCard,
  DashboardPayload,
  ForensicBreakdown,
  SavingsLedgerItem,
} from "@/lib/types";

export const number = (value: number, digits = 1) =>
  value.toLocaleString("es-PE", { maximumFractionDigits: digits });

export const areaTitles: Record<string, string> = {
  iluminacion: "Iluminación",
  climatizacion: "Climatización",
  ventilacion: "Ventilación",
  servicios: "Servicios generales",
  no_medido: "Sin medición propia",
};

type AreaMeta = {
  icon: typeof Lightbulb;
  title: string;
  detail: string;
  reviewStep: string;
};

const opportunities: Record<string, AreaMeta> = {
  iluminacion: {
    icon: Lightbulb,
    title: "Revisar la iluminación de madrugada",
    detail: "Confirmar qué luces necesita la tienda para vigilancia y limpieza después del cierre.",
    reviewStep:
      "Separar las luces mínimas de seguridad del salón de ventas y validar el apagado general al cierre de tienda.",
  },
  climatizacion: {
    icon: Snowflake,
    title: "Escalonar el encendido de los enfriadores",
    detail: "Evitar arranques simultáneos en hora punta que elevan el cargo por potencia de todo el mes.",
    reviewStep:
      "Acordar con mantenimiento un encendido escalonado del aire acondicionado central durante la franja de mayor tarifa.",
  },
  ventilacion: {
    icon: Fan,
    title: "Corregir recargos evitables en ventilación",
    detail: "Eliminar penalidades mensuales del recibo causadas por equipos de extracción operando sin pausa.",
    reviewStep:
      "Solicitar a mantenimiento revisar los horarios de extractores y la compensación eléctrica de esta área.",
  },
  servicios: {
    icon: Plug,
    title: "Reducir servicios no esenciales al cierre",
    detail: "Distinguir los equipos críticos de tienda de las cargas generales que permanecen encendidas de noche.",
    reviewStep:
      "Establecer una rutina de cierre para apagar equipos de apoyo que no deben operar sin atención al público.",
  },
};

function getAreaMeta(item: SavingsLedgerItem): AreaMeta {
  if (item.area_id in opportunities) {
    return opportunities[item.area_id];
  }
  return {
    icon: Plug,
    title: item.title || `Revisar ${item.area_name}`,
    detail: item.event_impact_text || "Oportunidad de optimización identificada para este período.",
    reviewStep: "Validar con el equipo de operaciones y mantenimiento el horario de uso de esta área.",
  };
}

function getPatternBadge(item: SavingsLedgerItem): { label: string; tone: "amber" | "green" } {
  if (item.tariff_axis === "ENERGIA_NOCTURNA") {
    return { label: "Consumo en madrugada", tone: "amber" };
  }
  if (item.tariff_axis === "DEMANDA_HORA_PUNTA_15M") {
    return { label: "Pico en hora punta", tone: "amber" };
  }
  if (item.tariff_axis === "MULTA_ENERGIA_DESPERDICIADA") {
    return { label: "Recargo evitable en recibo", tone: "amber" };
  }
  return { label: "Oportunidad operativa", tone: "green" };
}

function getBarSegments(row: ForensicBreakdown) {
  const total = Math.max(0, row.total_bill_pen);
  if (total <= 0) return { basePct: 100, marketPct: 0, wastePct: 0 };
  const waste = Math.max(0, Math.min(row.desperdicio_total_pen, total));
  const market = Math.max(0, Math.min(row.efecto_mercado_pen, total - waste));
  const base = Math.max(0, total - waste - market);
  return {
    basePct: (100 * base) / total,
    marketPct: (100 * market) / total,
    wastePct: (100 * waste) / total,
  };
}

export function EnergyReport({
  data,
  onInspect,
  onMonth,
  onApproval,
}: {
  data: DashboardPayload;
  onInspect: (area: string) => void;
  onMonth: (month: string) => void;
  onApproval: (siteId: string, actionId: string, approved: boolean) => void;
}) {
  const [saving, setSaving] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const current = data.current_kpis;
  const months = data.monthly_forensic;
  const currentIndex = months.findIndex((row) => row.ym === current.ym);
  const previous = currentIndex > 0 ? months[currentIndex - 1] : undefined;

  const billChangePct =
    previous && previous.total_bill_pen > 0
      ? 100 * (current.total_bill_pen / previous.total_bill_pen - 1)
      : null;

  const energyChangePct =
    previous && previous.medidor_kwh > 0 && current.medidor_kwh > 0
      ? 100 * (current.medidor_kwh / previous.medidor_kwh - 1)
      : null;

  // Regla oficial Zeia: alerta cuando el consumo supera +30 % frente al mes anterior (respaldo por monto si no hay kWh)
  const exceedsEnergy30 = energyChangePct !== null && energyChangePct >= 30;
  const exceedsBill30 = billChangePct !== null && billChangePct >= 30;
  const thresholdActive = exceedsEnergy30 || (energyChangePct === null && exceedsBill30);

  // Oportunidades ordenadas estrictamente de mayor a menor ahorro en soles
  const available = [...data.savings_ledger]
    .filter((item) => item.monthly_savings_pen > 0)
    .sort((a, b) => b.monthly_savings_pen - a.monthly_savings_pen);

  const areaById = new Map<string, BusinessAreaCard>(
    data.business_areas.map((area) => [area.area_id, area]),
  );

  const recoverableMonthly =
    available.length > 0
      ? available.reduce((sum, item) => sum + item.monthly_savings_pen, 0)
      : Math.max(0, current.desperdicio_total_pen);

  const recoverableAnnual =
    available.length > 0
      ? available.reduce(
          (sum, item) =>
            sum + (item.annual_savings_pen > 0 ? item.annual_savings_pen : item.monthly_savings_pen * 12),
          0,
        )
      : recoverableMonthly * 12;

  const approvedItems = available.filter((item) => item.approved);
  const approvedMonthly = approvedItems.reduce((sum, item) => sum + item.monthly_savings_pen, 0);
  const approvedAnnual = approvedItems.reduce(
    (sum, item) =>
      sum + (item.annual_savings_pen > 0 ? item.annual_savings_pen : item.monthly_savings_pen * 12),
    0,
  );
  const planProgressPct =
    recoverableMonthly > 0 ? Math.min(100, (100 * approvedMonthly) / recoverableMonthly) : 0;

  // KPI 3: Alza externa de tarifa vs. Desperdicio controlable
  const marketEffectPen = current.efecto_mercado_pen;
  const controllableWastePen =
    current.desperdicio_total_pen > 0 ? current.desperdicio_total_pen : recoverableMonthly;
  const positiveMarket = Math.max(0, marketEffectPen);
  const splitDenominator = Math.max(1, positiveMarket + controllableWastePen);
  const marketSplitPct = (100 * positiveMarket) / splitDenominator;
  const wasteSplitPct = (100 * controllableWastePen) / splitDenominator;

  // Gráfico de historial + referencia +30 % sobre factura del mes anterior
  const thresholdBillPen =
    previous && previous.total_bill_pen > 0 ? previous.total_bill_pen * 1.3 : null;
  const maxBill = Math.max(
    1,
    ...months.map((row) => row.total_bill_pen),
    thresholdBillPen ? thresholdBillPen * 1.06 : 0,
  );
  const thresholdTopPx =
    thresholdBillPen !== null
      ? Math.max(8, Math.min(114, Math.round(16 + 104 * (1 - thresholdBillPen / maxBill))))
      : null;

  // Anticípate a tu factura (proyección 30 días)
  const projectedBaseline30d =
    data.forecast_30d && data.forecast_30d.projected_30d_pen > 0
      ? data.forecast_30d.projected_30d_pen
      : current.total_bill_pen;

  const usingActivePlan = approvedMonthly > 0;
  const projectedWithPlan30d = usingActivePlan
    ? Math.max(0, projectedBaseline30d - approvedMonthly)
    : data.forecast_30d && data.forecast_30d.optimized_30d_pen > 0
      ? data.forecast_30d.optimized_30d_pen
      : Math.max(0, projectedBaseline30d - recoverableMonthly);

  const projectedDelta30d = Math.max(0, projectedBaseline30d - projectedWithPlan30d);
  const projectedReductionPct =
    projectedBaseline30d > 0 ? (100 * projectedDelta30d) / projectedBaseline30d : 0;

  // Áreas ordenadas por mayor gasto en soles (dejando "no_medido" al final con transparencia)
  const sortedAreas = [...data.business_areas].sort((a, b) => {
    if (a.area_id === "no_medido") return 1;
    if (b.area_id === "no_medido") return -1;
    return b.cost_pen - a.cost_pen;
  });

  // Patrones de Jesús Ramírez: madrugada + comparativo entre pisos
  const nightSharePct = (() => {
    if (data.historical_metrics && data.historical_metrics.night_share_pct > 0) {
      return data.historical_metrics.night_share_pct;
    }
    if (data.hourly_profile.length > 0) {
      const totalKw = data.hourly_profile.reduce((sum, pt) => sum + Math.max(0, pt.total_kw), 0);
      const nightKw = data.hourly_profile
        .filter((pt) => pt.hr >= 0 && pt.hr <= 6)
        .reduce((sum, pt) => sum + Math.max(0, pt.total_kw), 0);
      if (totalKw > 0) return (100 * nightKw) / totalKw;
    }
    return null;
  })();

  const sortedFloors = [...data.floor_comparison].sort(
    (a, b) => b.est_night_pen - a.est_night_pen || b.est_total_pen - a.est_total_pen,
  );
  const highestFloor = sortedFloors[0];
  const measured = Boolean(highestFloor && data.telemetry_month === data.selected_month);
  const maxFloorSpend = Math.max(
    1,
    ...sortedFloors.map((floor) => (floor.est_night_pen > 0 ? floor.est_night_pen : floor.est_total_pen)),
  );

  function toggleExpand(actionId: string) {
    setExpandedIds((prev) => ({ ...prev, [actionId]: !prev[actionId] }));
  }

  async function toggle(item: SavingsLedgerItem) {
    if (saving) return;
    setSaving(item.action_id);
    setApprovalError("");
    onApproval(data.site_id, item.action_id, !item.approved);
    try {
      const result = await postToggleAction({
        site_id: data.site_id,
        action_id: item.action_id,
        approved: !item.approved,
      });
      onApproval(result.site_id, result.action_id, result.approved);
    } catch (cause) {
      onApproval(data.site_id, item.action_id, item.approved);
      setApprovalError(cause instanceof Error ? cause.message : "No se pudo guardar la medida en el plan.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      {/* 1. IMPACTO ECONÓMICO PRIMERO: 4 KPIs EJECUTIVOS */}
      <section className="exec-kpis" aria-label="Resumen económico del mes">
        <article className="kpi-card kpi-card--primary">
          <div className="kpi-head">
            <span className="kpi-label">{data.is_simulated ? "Factura proyectada" : "Factura del mes"}</span>
            {billChangePct !== null && (
              <span className={`kpi-delta ${billChangePct > 0 ? "is-up" : "is-down"}`}>
                {billChangePct > 0 ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />}
                {billChangePct > 0 ? "+" : ""}
                {number(billChangePct)} %
              </span>
            )}
          </div>
          {data.has_invoice === false ? (
            <p className="kpi-empty">Sin recibo en este período</p>
          ) : (
            <strong className="kpi-value">{formatPEN(current.total_bill_pen)}</strong>
          )}
          <p className="kpi-sub">
            {previous
              ? `Frente a ${previous.label} (${formatPEN(previous.total_bill_pen)})`
              : "Sede activa · período seleccionado"}
          </p>
          {data.has_invoice !== false && (
            <details className="kpi-conversion no-print">
              <summary>Cómo se calcula en soles</summary>
              <p>
                Los cargos en dólares se convierten a S/ {number(data.exchange_rate, 4)} por US$ 1 y se suman a los
                cargos en soles del recibo.
              </p>
            </details>
          )}
        </article>

        <article className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Ahorro recuperable detectado</span>
            {current.total_bill_pen > 0 && recoverableMonthly > 0 && (
              <span className="kpi-delta is-good">
                {number((100 * recoverableMonthly) / current.total_bill_pen)} % del recibo
              </span>
            )}
          </div>
          <strong className="kpi-value kpi-value--green">
            {formatPEN(recoverableMonthly)}
            <small>/mes</small>
          </strong>
          <p className="kpi-sub">
            Proyección anual: <strong>{formatPEN(recoverableAnnual)}/año</strong>
          </p>
          <p className="kpi-hint">Suma de {available.length} oportunidades detectadas en tienda.</p>
        </article>

        <article className="kpi-card">
          <div className="kpi-head">
            <span className="kpi-label">Tarifa externa vs. gasto controlable</span>
          </div>
          <div className="kpi-split-values">
            <div>
              <small>Alza de tarifa externa</small>
              <strong>{marketEffectPen > 0 ? `+${formatPEN(marketEffectPen)}` : formatPEN(Math.max(0, marketEffectPen))}</strong>
            </div>
            <div>
              <small>Desperdicio controlable</small>
              <strong className="text-waste">{formatPEN(controllableWastePen)}</strong>
            </div>
          </div>
          <div className="kpi-split-bar" aria-hidden="true">
            <span className="split-market" style={{ width: `${marketSplitPct}%` }} />
            <span className="split-waste" style={{ width: `${wasteSplitPct}%` }} />
          </div>
          <p className="kpi-hint">
            {marketEffectPen > controllableWastePen && marketEffectPen > 0
              ? "La mayor parte del alza viene del precio de energía; el desperdicio interno sí se puede recuperar."
              : "El ahorro inmediato depende de corregir horarios y picos dentro de la tienda."}
          </p>
        </article>

        <article className="kpi-card kpi-card--plan">
          <div className="kpi-head">
            <span className="kpi-label">Ahorro en tu plan Zeia</span>
            <span className="kpi-delta is-good">
              {approvedItems.length}/{available.length} medidas
            </span>
          </div>
          <strong className="kpi-value kpi-value--green">
            {formatPEN(approvedMonthly)}
            <small>/mes</small>
          </strong>
          <p className="kpi-sub">
            {approvedMonthly > 0 ? (
              <>
                Equivale a <strong>{formatPEN(approvedAnnual)}/año</strong> en tu plan activo.
              </>
            ) : (
              "Incluye medidas abajo para construir tu plan de ahorro."
            )}
          </p>
          <div className="plan-progress" aria-label={`Avance del plan: ${number(planProgressPct, 0)} por ciento`}>
            <span style={{ width: `${planProgressPct}%` }} />
          </div>
        </article>
      </section>

      {/* 2. UMBRAL OFICIAL +30 % E HISTORIAL + ANTICÍPATE A TU FACTURA (30 DÍAS) */}
      <section className="report-grid" aria-label="Historial de facturación y proyección de cierre">
        <div className="exec-panel">
          <div className="panel-header">
            <div>
              <h2>Historial de la factura y umbral +30 %</h2>
              <p>Haz clic en cualquier mes para auditar su recibo y su origen de costo.</p>
            </div>
            <span
              className={`threshold-pill ${
                !previous ? "is-neutral" : thresholdActive ? "is-alert" : exceedsBill30 ? "is-warn" : "is-ok"
              }`}
            >
              {!previous
                ? "Regla +30 %: requiere mes anterior"
                : exceedsEnergy30
                  ? `Sobreconsumo +${number(energyChangePct ?? 0, 0)} % (supera +30 %)`
                  : exceedsBill30
                    ? `Factura +${number(billChangePct ?? 0, 0)} % (alza tarifaria)`
                    : "Consumo dentro del umbral +30 %"}
            </span>
          </div>

          <div className="history-legend" aria-label="Leyenda del historial">
            <span>
              <i className="dot-base" /> Consumo base
            </span>
            <span>
              <i className="dot-market" /> Alza de tarifa
            </span>
            <span>
              <i className="dot-waste" /> Desperdicio evitable
            </span>
            {thresholdBillPen !== null && (
              <span className="legend-threshold">
                <i className="dot-threshold" /> Referencia +30 % ({formatPEN(thresholdBillPen)})
              </span>
            )}
          </div>

          <div className="bill-bars-stage">
            {thresholdTopPx !== null && (
              <div className="threshold-line" style={{ top: `${thresholdTopPx}px` }} aria-hidden="true">
                <span>+30 %</span>
              </div>
            )}
            <div className="bill-bars bill-bars--exec" role="group" aria-label="Elegir mes por factura">
              {months.map((row, idx) => {
                const prevRow = idx > 0 ? months[idx - 1] : undefined;
                const rowEnergyPct =
                  prevRow && prevRow.medidor_kwh > 0 && row.medidor_kwh > 0
                    ? 100 * (row.medidor_kwh / prevRow.medidor_kwh - 1)
                    : null;
                const rowBillPct =
                  prevRow && prevRow.total_bill_pen > 0
                    ? 100 * (row.total_bill_pen / prevRow.total_bill_pen - 1)
                    : null;
                const rowOver30 =
                  (rowEnergyPct !== null && rowEnergyPct >= 30) ||
                  (rowEnergyPct === null && rowBillPct !== null && rowBillPct >= 30);
                const segments = getBarSegments(row);

                return (
                  <button
                    key={row.ym}
                    type="button"
                    onClick={() => onMonth(row.ym)}
                    aria-pressed={row.ym === current.ym}
                    aria-label={`${row.label}, ${formatPEN(row.total_bill_pen)}${rowOver30 ? ", supera umbral 30 %" : ""}`}
                  >
                    <span className="bar-track bar-track--exec">
                      <span
                        className={`bar-fill bar-fill--stacked ${rowOver30 ? "is-over30" : ""}`}
                        style={{ height: `${Math.max(6, (100 * row.total_bill_pen) / maxBill)}%` }}
                      >
                        <b>{number(row.total_bill_pen / 1000, 0)}k</b>
                        {segments.wastePct > 0 && (
                          <span className="seg-waste" style={{ height: `${segments.wastePct}%` }} />
                        )}
                        {segments.marketPct > 0 && (
                          <span className="seg-market" style={{ height: `${segments.marketPct}%` }} />
                        )}
                        <span className="seg-base" style={{ height: `${segments.basePct}%` }} />
                      </span>
                    </span>
                    <span className="bar-month">
                      {row.label}
                      {rowOver30 && <em className="bar-flag" title="Supera +30 % respecto al mes anterior">!</em>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="panel-footnote">
            {previous ? (
              energyChangePct !== null ? (
                <>
                  Criterio Zeia: frente a {previous.label}, el consumo eléctrico varió{" "}
                  <strong>
                    {energyChangePct > 0 ? "+" : ""}
                    {number(energyChangePct)} %
                  </strong>{" "}
                  y la factura{" "}
                  <strong>
                    {billChangePct !== null && billChangePct > 0 ? "+" : ""}
                    {billChangePct !== null ? `${number(billChangePct)} %` : "—"}
                  </strong>
                  .
                </>
              ) : (
                <>
                  Frente a {previous.label}, la factura varió{" "}
                  <strong>
                    {billChangePct !== null && billChangePct > 0 ? "+" : ""}
                    {billChangePct !== null ? `${number(billChangePct)} %` : "—"}
                  </strong>{" "}
                  (umbral de referencia +30 % sobre el período previo).
                </>
              )
            ) : (
              "Carga el recibo de un mes anterior desde Herramientas para activar la comparación y la alerta de sobreconsumo +30 %."
            )}
          </p>
        </div>

        <div className="exec-panel forecast-card">
          <div className="panel-header">
            <div>
              <h2>Anticípate a tu factura</h2>
              <p>Proyección de cierre a 30 días con datos reales de la sede.</p>
            </div>
            <span className="forecast-tag">
              <TrendingUp size={14} aria-hidden="true" />
              30 días
            </span>
          </div>

          <div className="forecast-compare">
            <div className="forecast-row">
              <div className="forecast-row-head">
                <span>Sin cambios (tendencia actual)</span>
                <strong>{formatPEN(projectedBaseline30d)}</strong>
              </div>
              <div className="forecast-bar-track">
                <span className="forecast-bar-baseline" style={{ width: "100%" }} />
              </div>
            </div>

            <div className="forecast-row">
              <div className="forecast-row-head">
                <span>
                  {usingActivePlan
                    ? `Con tu plan Zeia (${approvedItems.length} ${approvedItems.length === 1 ? "medida" : "medidas"})`
                    : "Con plan completo Zeia (potencial)"}
                </span>
                <strong className="text-green">{formatPEN(projectedWithPlan30d)}</strong>
              </div>
              <div className="forecast-bar-track">
                <span
                  className="forecast-bar-optimized"
                  style={{
                    width: `${projectedBaseline30d > 0 ? Math.max(8, (100 * projectedWithPlan30d) / projectedBaseline30d) : 100}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="forecast-callout">
            <div>
              <small>{usingActivePlan ? "Ahorro proyectado con tu plan" : "Ahorro potencial próximos 30 días"}</small>
              <strong>
                {formatPEN(projectedDelta30d)}
                {projectedReductionPct > 0 && <span> ({number(projectedReductionPct)} % menos)</span>}
              </strong>
            </div>
            <p>
              {usingActivePlan
                ? `Equivale a ${formatPEN(projectedDelta30d * 12)} al año si mantienes estas medidas en operación.`
                : "Incluye medidas en la sección inferior para ver cómo baja tu cierre proyectado en tiempo real."}
            </p>
          </div>
        </div>
      </section>

      {/* 3. DÓNDE SE VA TU PRESUPUESTO + PATRONES DE JESÚS RAMÍREZ (CERO JERGA ELÉCTRICA) */}
      <section className="patterns-grid" aria-label="Distribución del gasto y patrones detectados">
        <div className="exec-panel">
          <div className="panel-header">
            <div>
              <h2>Dónde se va tu presupuesto</h2>
              <p>Gasto mensual estimado por área de la tienda en soles.</p>
            </div>
          </div>

          {sortedAreas.length > 0 ? (
            <ul className="area-breakdown">
              {sortedAreas.map((area) => {
                const isUnmeasured = area.area_id === "no_medido";
                const share = Math.max(0, Math.min(100, area.share_pct));
                return (
                  <li key={area.area_id} className="area-row">
                    <div className="area-row-head">
                      <div>
                        <strong>{area.name || areaTitles[area.area_id] || area.area_id}</strong>
                        <small>{area.subtitle}</small>
                      </div>
                      <div className="area-row-figures">
                        <strong>{formatPEN(area.cost_pen)}</strong>
                        <small>{number(share, 1)} %</small>
                      </div>
                    </div>
                    <div className="area-row-bar">
                      <span
                        data-area-tone={area.area_id}
                        style={{ width: `${Math.max(share > 0 ? 3 : 0, share)}%` }}
                      />
                    </div>
                    {!isUnmeasured && area.monthly_savings_pen > 0 && (
                      <div className="area-row-meta">
                        <span>Ahorro potencial: {formatPEN(area.monthly_savings_pen)}/mes</span>
                        <button
                          type="button"
                          className="inline-map-link no-print"
                          onClick={() => onInspect(area.area_id)}
                        >
                          Ver en mapa <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="panel-footnote">
              Aún no hay desglose por áreas para esta sede. Carga el histórico de consumo para ver qué equipos concentran el presupuesto.
            </p>
          )}

          {current.covered_pct > 0 && current.unmetered_pct > 0 && (
            <p className="panel-footnote">
              Cobertura medida: <strong>{number(current.covered_pct, 1)} %</strong> del medidor principal; el{" "}
              <strong>{number(current.unmetered_pct, 1)} %</strong> restante corresponde a cargas generales sin medición individual.
            </p>
          )}
        </div>

        <div className="exec-panel">
          <div className="panel-header">
            <div>
              <h2>Patrones clave detectados</h2>
              <p>Comportamientos que explican dónde se escapa la energía sin jerga técnica.</p>
            </div>
          </div>

          <div className="pattern-box">
            <div className="pattern-box-head">
              <span className="pattern-icon">
                <Moon size={18} aria-hidden="true" />
              </span>
              <div>
                <h3>Consumo a puertas cerradas ({data.site.closed_doors_window || "00:00-06:59"})</h3>
                <p>
                  {nightSharePct !== null ? (
                    <>
                      Durante la madrugada se concentra <strong>{number(nightSharePct, 1)} %</strong> de la energía de
                      la tienda
                      {current.desperdicio_nocturno_pen > 0
                        ? `, con ${formatPEN(current.desperdicio_nocturno_pen)}/mes de gasto evitable.`
                        : "."}
                    </>
                  ) : current.desperdicio_nocturno_pen > 0 ? (
                    <>
                      Se estiman <strong>{formatPEN(current.desperdicio_nocturno_pen)}/mes</strong> en consumo fuera del
                      horario comercial de atención.
                    </>
                  ) : (
                    "Carga el archivo histórico de lecturas para medir con exactitud el consumo de madrugada."
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="pattern-box pattern-box--floors">
            <div className="pattern-floors-head">
              <h3>Comparativo entre pisos</h3>
              {highestFloor && (
                <p>
                  <strong>{highestFloor.floor_label}</strong> lidera el gasto nocturno con{" "}
                  <strong>{formatPEN(highestFloor.est_night_pen)}/mes</strong>
                  {highestFloor.share_night_pct > 0
                    ? ` (${number(highestFloor.share_night_pct, 0)} % del consumo de madrugada).`
                    : "."}
                </p>
              )}
            </div>

            {sortedFloors.length > 0 ? (
              <ul className="floor-bars">
                {sortedFloors.map((floor) => {
                  const spend = floor.est_night_pen > 0 ? floor.est_night_pen : floor.est_total_pen;
                  const widthPct = Math.max(6, (100 * spend) / maxFloorSpend);
                  const isTop = highestFloor?.circuit_id === floor.circuit_id;
                  return (
                    <li key={floor.circuit_id} className={isTop ? "is-top" : undefined}>
                      <div className="floor-bar-label">
                        <span>
                          <strong>{floor.floor_label}</strong>
                          {floor.zone_desc ? ` · ${floor.zone_desc}` : ""}
                        </span>
                        <strong>
                          {formatPEN(spend)}
                          {floor.share_night_pct > 0 && <small> ({number(floor.share_night_pct, 0)} %)</small>}
                        </strong>
                      </div>
                      <div className="floor-bar-track">
                        <span style={{ width: `${widthPct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="panel-footnote">
                El comparativo por pisos se activa automáticamente al incorporar lecturas por nivel de la tienda.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 4. OPORTUNIDADES ACCIONABLES + DESCARGAR INFORME EJECUTIVO */}
      <section className="opportunities opportunities--exec" aria-label="Oportunidades de ahorro accionables">
        <div className="section-intro section-intro--exec">
          <div>
            <h2>Oportunidades de ahorro</h2>
            <p>
              Ordenadas de mayor a menor impacto económico. Incluye medidas en tu plan para proyectar el ahorro y
              exportar el informe ejecutivo.
            </p>
          </div>
          <button
            type="button"
            className="print-button no-print"
            onClick={() => window.print()}
          >
            <Download size={16} aria-hidden="true" />
            Descargar informe ejecutivo
          </button>
        </div>

        {approvalError && (
          <p role="alert" className="status-note">
            {approvalError}
          </p>
        )}

        <div className="opp-list">
          {available.map((item) => {
            const action = getAreaMeta(item);
            const Icon = action.icon;
            const areaCard = areaById.get(item.area_id);
            const badge = getPatternBadge(item);
            const isExpanded = Boolean(expandedIds[item.action_id]);
            const annualSavings =
              item.annual_savings_pen > 0 ? item.annual_savings_pen : item.monthly_savings_pen * 12;
            const billShare =
              current.total_bill_pen > 0 ? (100 * item.monthly_savings_pen) / current.total_bill_pen : 0;

            const summaryLine =
              item.area_id === "iluminacion" && measured && highestFloor
                ? `${highestFloor.floor_label} concentra el mayor gasto de iluminación de madrugada (${formatPEN(highestFloor.est_night_pen)}/mes). Revisar qué luces deben quedar encendidas.`
                : action.detail;

            const detectedPattern = areaCard?.plain_diagnosis || item.event_impact_text || summaryLine;
            const reviewAction = areaCard?.plain_strategy || action.reviewStep;

            return (
              <article
                className={`opp-card ${item.approved ? "is-in-plan" : ""}`}
                key={item.action_id}
              >
                <div className="opp-main">
                  <span className="area-icon">
                    <Icon size={21} aria-hidden="true" />
                  </span>

                  <div className="action-text">
                    <div className="opp-tags">
                      <span className={`opp-badge is-${badge.tone}`}>{badge.label}</span>
                      <span className="opp-area-tag">{areaTitles[item.area_id] || item.area_name}</span>
                      {areaCard?.status === "critical" && (
                        <span className="opp-badge is-critical">Prioridad alta</span>
                      )}
                    </div>
                    <strong>{action.title}</strong>
                    <span>{summaryLine}</span>
                  </div>

                  <div className="op-amount">
                    <strong>{formatPEN(item.monthly_savings_pen)}</strong>
                    <small>al mes · {formatPEN(annualSavings)}/año</small>
                  </div>

                  <div className="op-controls no-print">
                    <button
                      type="button"
                      className="opp-expand-btn"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpand(item.action_id)}
                    >
                      Ver patrón y por qué
                      {isExpanded ? (
                        <ChevronUp size={15} aria-hidden="true" />
                      ) : (
                        <ChevronDown size={15} aria-hidden="true" />
                      )}
                    </button>

                    <button
                      className="op-arrow"
                      type="button"
                      onClick={() => onInspect(item.area_id)}
                    >
                      Ver en mapa <ArrowUpRight size={15} aria-hidden="true" />
                    </button>

                    <button
                      className="approval-button"
                      type="button"
                      aria-pressed={item.approved}
                      aria-label={`${item.approved ? "En plan de ahorro" : "Incluir en plan"} · ${item.area_name}`}
                      disabled={saving !== null}
                      onClick={() => void toggle(item)}
                    >
                      {item.approved ? (
                        <span className="approval-check">
                          <Check size={14} aria-hidden="true" /> En plan de ahorro
                        </span>
                      ) : (
                        "Incluir en plan"
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="opp-details">
                    <div>
                      <small>Qué detectamos</small>
                      <p>{detectedPattern}</p>
                    </div>
                    <div>
                      <small>Por qué te cuesta dinero</small>
                      <p>
                        Representa <strong>{formatPEN(item.monthly_savings_pen)} al mes</strong> (
                        <strong>{formatPEN(annualSavings)}/año</strong>
                        {billShare > 0 ? `, equivalente al ${number(billShare, 1)} % de tu factura actual` : ""}).
                      </p>
                    </div>
                    <div>
                      <small>Qué revisar en tienda</small>
                      <p>{reviewAction}</p>
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {!available.length && (
            <p className="panel-footnote">Este período todavía no tiene oportunidades cuantificadas.</p>
          )}
        </div>
      </section>
    </>
  );
}
