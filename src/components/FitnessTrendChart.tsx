import React, { useMemo } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Database, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react';
import { summarizeFitnessHistory } from '../../shared/evolutionStats.ts';
import { FitnessHistoryPoint } from '../../shared/types.ts';

interface FitnessTrendChartProps {
  history: FitnessHistoryPoint[];
  generation: number;
  canReset?: boolean;
  isGlobalRoom?: boolean;
  onResetEvolution?: () => void;
  className?: string;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    dataKey?: string;
    payload?: FitnessHistoryPoint;
  }>;
  label?: number | string;
}

const CustomFitnessTooltip: React.FC<ChartTooltipProps> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-[#090D16] border border-[#2E3C54] rounded-lg px-3 py-2 shadow-xl text-xs">
      <div className="font-mono font-bold text-white mb-1">Generación {label ?? point.generation}</div>
      <div className="flex items-center justify-between gap-4 text-cyan-300 font-mono tabular-nums">
        <span>Fitness media:</span>
        <span className="font-bold">{point.avgFitness.toLocaleString()}</span>
      </div>
      <div className="flex items-center justify-between gap-4 text-amber-300 font-mono tabular-nums">
        <span>Mejor individuo:</span>
        <span className="font-bold">{point.bestFitness.toLocaleString()}</span>
      </div>
      <div className="flex items-center justify-between gap-4 text-slate-400 font-mono tabular-nums mt-0.5 pt-0.5 border-t border-[#243044]">
        <span>Mutación:</span>
        <span>{point.mutationRate}%</span>
      </div>
    </div>
  );
};

export const FitnessTrendChart: React.FC<FitnessTrendChartProps> = React.memo(({
  history,
  generation,
  canReset = false,
  isGlobalRoom = true,
  onResetEvolution,
  className = '',
}) => {
  const [confirmReset, setConfirmReset] = React.useState(false);
  const summary = useMemo(() => summarizeFitnessHistory(history), [history]);
  const deltaPositive = summary.avgDeltaPct >= 0;

  React.useEffect(() => {
    setConfirmReset(false);
  }, [generation]);

  return (
    <section
      aria-label="Evolución histórica de fitness neuronal por generación"
      data-testid="fitness-trend-chart"
      className={`bg-[#0F1420] border border-[#243044] rounded-xl p-3.5 space-y-3 ${className}`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-[#243044] pb-2.5">
        <div className="min-w-0">
          <h3 className="text-xs font-display font-bold text-white flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>Tendencia de Aprendizaje</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Fitness media y récord de soldados por generación
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
          Gen {generation}
        </span>
      </div>

      {/* Métricas clave compactas */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-[#090D16] border border-[#243044] rounded-lg px-2.5 py-2">
          <div className="text-[10px] text-slate-400 uppercase tracking-wide">Media</div>
          <div className="text-sm font-mono font-bold tabular-nums text-cyan-300 mt-0.5">
            {summary.count > 0 ? summary.latestAvg.toLocaleString() : '—'}
          </div>
        </div>
        <div className="bg-[#090D16] border border-[#243044] rounded-lg px-2.5 py-2">
          <div className="text-[10px] text-slate-400 uppercase tracking-wide">Récord</div>
          <div className="text-sm font-mono font-bold tabular-nums text-amber-300 mt-0.5">
            {summary.count > 0 ? summary.peakBest.toLocaleString() : '—'}
          </div>
        </div>
        <div className="bg-[#090D16] border border-[#243044] rounded-lg px-2.5 py-2">
          <div className="text-[10px] text-slate-400 uppercase tracking-wide">Progreso</div>
          <div
            className={`text-sm font-mono font-bold tabular-nums mt-0.5 flex items-center gap-1 ${
              summary.count < 2
                ? 'text-slate-400'
                : deltaPositive
                ? 'text-emerald-300'
                : 'text-rose-300'
            }`}
          >
            {summary.count >= 2 &&
              (deltaPositive ? (
                <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ))}
            <span>
              {summary.count >= 2
                ? `${deltaPositive ? '+' : ''}${summary.avgDeltaPct}%`
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Gráfico Recharts */}
      {history.length === 0 ? (
        <div className="h-40 bg-[#090D16] border border-[#243044] rounded-lg flex flex-col items-center justify-center px-4 text-center">
          <p className="text-xs font-semibold text-slate-300">
            Sin generaciones completadas todavía
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Completa al menos 1 ronda o inicia el entrenamiento automático para graficar la curva de fitness.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="h-44 w-full min-w-0 bg-[#090D16] border border-[#243044] rounded-lg pt-2 pr-2 pb-1 pl-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart data={history} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="avgFitnessFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22D3EE" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22D3EE" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="generation"
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: '#243044' }}
                  minTickGap={16}
                />
                <YAxis
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
                />
                <Tooltip content={<CustomFitnessTooltip />} />
                <Area
                  type="monotone"
                  dataKey="avgFitness"
                  name="Fitness media"
                  stroke="#22D3EE"
                  strokeWidth={2}
                  fill="url(#avgFitnessFill)"
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="bestFitness"
                  name="Mejor individuo"
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  dot={history.length <= 20 ? { r: 2.5, fill: '#F59E0B' } : false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" aria-hidden="true" />
                Media
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <span className="w-2.5 h-0.5 bg-amber-400 inline-block" aria-hidden="true" />
                Récord
              </span>
            </div>
            <span className="font-mono tabular-nums">
              {history.length} {history.length === 1 ? 'gen.' : 'gens.'}
            </span>
          </div>
        </div>
      )}

      {/* Indicador de persistencia y reinicio opcional explícito */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#243044] text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5 text-emerald-300/90">
          <Database className="w-3 h-3 shrink-0" aria-hidden="true" />
          {isGlobalRoom ? 'Evolución global guardada' : 'Evolución aislada en sala privada'}
        </span>
        {canReset && onResetEvolution && (generation > 1 || history.length > 0) && (
          confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  onResetEvolution();
                }}
                className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/50 text-rose-200 font-semibold hover:bg-rose-500/30"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-1.5 py-0.5 rounded text-slate-400 hover:text-white"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 transition-colors"
              title="Borrar pesos guardados y reiniciar desde Generación 1"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Reiniciar Gen 1
            </button>
          )
        )}
      </div>
    </section>
  );
});
