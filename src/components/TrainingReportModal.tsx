import React, { useEffect } from 'react';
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
import { Brain, CheckCircle2, Play, Shield, TrendingDown, TrendingUp, X } from 'lucide-react';
import { SQUAD_ROSTER, TrainingReportPayload } from '../../shared/types.ts';

interface TrainingReportModalProps {
  report: TrainingReportPayload | null;
  onClose: () => void;
  onRunAnother: (rounds: number) => void;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1420]';

export const TrainingReportModal: React.FC<TrainingReportModalProps> = ({
  report,
  onClose,
  onRunAnother,
}) => {
  useEffect(() => {
    if (!report) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [report, onClose]);

  if (!report) return null;

  const avgDeltaPositive = report.avgImprovementPct >= 0;
  const bestDeltaPositive = report.bestImprovementPct >= 0;
  const durationSec = (report.durationMs / 1000).toFixed(1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="training-report-title"
      data-testid="training-report-modal"
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-2xl w-full max-w-2xl max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-3.5 shadow-2xl my-auto">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-4 border-b border-[#243044] pb-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            </div>
            <div>
              <span className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                {report.stoppedEarly ? 'Entrenamiento Detenido' : 'Evolución Completada'}
              </span>
              <h2
                id="training-report-title"
                className="font-display font-bold text-xl text-white mt-0.5"
              >
                Informe tras {report.roundsCompleted}{' '}
                {report.roundsCompleted === 1 ? 'ronda' : 'rondas'} automáticas
              </h2>
              <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5">
                Gen {report.startGeneration} → Gen {report.endGeneration} · Duración {durationSec}s
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar informe de evolución"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#090D16] border border-[#243044] text-slate-300 hover:text-white ${focusRing}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Resumen narrativo */}
        <div className="bg-[#090D16] border border-cyan-500/30 rounded-xl p-3 flex items-start gap-2.5">
          <Brain className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{report.verdict}</p>
        </div>

        {/* KPIs principales */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3">
            <div className="text-xs text-slate-400">Fitness Media (Inicio → Final)</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-base font-mono font-bold tabular-nums text-white">
                {report.initialAvgFitness.toLocaleString()} → {report.finalAvgFitness.toLocaleString()}
              </span>
              <span
                className={`text-xs font-mono font-bold tabular-nums inline-flex items-center gap-0.5 ${
                  avgDeltaPositive ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {avgDeltaPositive ? (
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {avgDeltaPositive ? '+' : ''}
                {report.avgImprovementPct}%
              </span>
            </div>
          </div>

          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3">
            <div className="text-xs text-slate-400">Mejor Soldado (Inicio → Final)</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-base font-mono font-bold tabular-nums text-amber-300">
                {report.initialBestFitness.toLocaleString()} → {report.finalBestFitness.toLocaleString()}
              </span>
              <span
                className={`text-xs font-mono font-bold tabular-nums ${
                  bestDeltaPositive ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {bestDeltaPositive ? '+' : ''}
                {report.bestImprovementPct}%
              </span>
            </div>
          </div>

          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3">
            <div className="text-xs text-slate-400">Tasa de Mutación Adaptativa</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-base font-mono font-bold tabular-nums text-cyan-300">
                {report.initialMutationRate}% → {report.finalMutationRate}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {report.roundsCompleted}/{report.targetRounds}
              </span>
            </div>
          </div>
        </div>

        {/* Curva de aprendizaje del lote */}
        {report.history.length > 0 && (
          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Curva de Fitness del Entrenamiento</span>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1 text-cyan-300">
                  <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" aria-hidden="true" />
                  Media
                </span>
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <span className="w-2.5 h-0.5 bg-amber-400 inline-block" aria-hidden="true" />
                  Récord
                </span>
              </div>
            </div>
            <div className="h-36 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <ComposedChart data={report.history} margin={{ top: 6, right: 8, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="reportAvgFill" x1="0" y1="0" x2="0" y2="1">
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
                  />
                  <YAxis
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1420',
                      borderColor: '#2E3C54',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    labelStyle={{ color: '#FFFFFF', fontWeight: 700 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="avgFitness"
                    name="Fitness media"
                    stroke="#22D3EE"
                    strokeWidth={2}
                    fill="url(#reportAvgFill)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="bestFitness"
                    name="Mejor individuo"
                    stroke="#F59E0B"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Desglose por rol y victorias por escuadrón */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3.5 space-y-2">
            <h3 className="text-xs font-display font-bold text-white flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              Evolución por Rol Táctico
            </h3>
            <div className="space-y-1.5">
              {report.roleStats.map((rs) => {
                const pos = rs.improvementPct >= 0;
                return (
                  <div
                    key={rs.role}
                    className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-[#0F1420] border border-[#243044]"
                  >
                    <div>
                      <div className="font-semibold text-white">{rs.label}</div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400">
                        {rs.totalKills} bajas · {rs.totalDamage.toLocaleString()} daño
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-slate-200">
                        {rs.startAvgFitness} → {rs.endAvgFitness}
                      </div>
                      <div className={pos ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                        {pos ? '+' : ''}
                        {rs.improvementPct}%
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3.5 space-y-2 flex flex-col justify-between">
            <div className="space-y-2">
              <h3 className="text-xs font-display font-bold text-white">
                Victorias por Escuadrón
              </h3>
              <div className="space-y-2">
                {(report.squadWins || []).map((wins, idx) => {
                  const sq = SQUAD_ROSTER[idx] ?? {
                    index: idx,
                    code: String.fromCharCode(65 + idx),
                    name: `Escuadrón ${idx + 1}`,
                    color: '#94A3B8',
                  };
                  const pct =
                    report.roundsCompleted > 0
                      ? Math.round((wins / report.roundsCompleted) * 100)
                      : 0;
                  return (
                    <div key={sq.index} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200 flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-sm inline-block"
                            style={{ backgroundColor: sq.color }}
                            aria-hidden="true"
                          />
                          {sq.name}
                        </span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {wins} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-[#0F1420] border border-[#243044] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: sq.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="text-[11px] text-slate-400 pt-2 border-t border-[#243044]">
              Los cerebros evolucionados permanecen activos en la sala para seguir entrenando o apostar en combates reales.
            </div>
          </div>
        </div>

        {/* Acciones */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#243044]">
          <button
            type="button"
            onClick={() => onRunAnother(report.targetRounds)}
            className={`min-h-[44px] px-4 py-2 bg-[#090D16] hover:bg-slate-800 border border-[#243044] hover:border-amber-400 text-amber-300 font-semibold text-sm rounded-lg inline-flex items-center gap-2 transition-colors ${focusRing}`}
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            Entrenar {report.targetRounds} rondas más
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[44px] px-5 py-2 bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm rounded-lg transition-colors ${focusRing}`}
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
