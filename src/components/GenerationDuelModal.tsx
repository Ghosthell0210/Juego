import React, { useState } from 'react';
import { GitCompare, Play, Save, Square, X } from 'lucide-react';
import {
  DuelConfig,
  DuelResultPayload,
  GenerationSnapshotSummary,
} from '../../shared/types.ts';

interface GenerationDuelModalProps {
  open: boolean;
  vault: GenerationSnapshotSummary[];
  duelConfig: DuelConfig | null;
  lastDuelResult: DuelResultPayload | null;
  canControl: boolean;
  currentGeneration: number;
  onSaveSnapshot: (label?: string) => void;
  onStartDuel: (snapAId: string, snapBId: string) => void;
  onStopDuel: () => void;
  onClose: () => void;
}

export const GenerationDuelModal: React.FC<GenerationDuelModalProps> = ({
  open,
  vault,
  duelConfig,
  lastDuelResult,
  canControl,
  currentGeneration,
  onSaveSnapshot,
  onStartDuel,
  onStopDuel,
  onClose,
}) => {
  const [snapA, setSnapA] = useState(vault[0]?.id ?? 'rookie_gen_1');
  const [snapB, setSnapB] = useState(vault[vault.length - 1]?.id ?? vault[0]?.id ?? 'rookie_gen_1');
  const [label, setLabel] = useState('');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Duelos entre Generaciones IA"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-2xl w-full max-w-xl max-h-[88dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#243044] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <GitCompare className="w-5 h-5 text-cyan-400" aria-hidden="true" />
            <div>
              <h2 className="font-display font-bold text-lg text-white leading-none">
                Duelos entre Generaciones
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Comparativa aislada A vs B · No sobrescribe tu evolución actual (Gen {currentGeneration})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar duelos"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#090D16] border border-[#243044] text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-slate-200">
              Guardar instantánea de Gen {currentGeneration} en la bóveda
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={32}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={`Etiqueta (ej. Gen ${currentGeneration} Élite)`}
                className="min-h-[42px] flex-1 bg-[#0F1420] border border-[#243044] rounded-lg px-3 text-xs text-white outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={() => {
                  onSaveSnapshot(label.trim() || undefined);
                  setLabel('');
                }}
                className="min-h-[42px] px-3.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-[#243044] text-xs font-semibold text-cyan-300 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                Guardar
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-cyan-300">Lado A (Escuadrón 1)</span>
              <select
                value={snapA}
                onChange={(e) => setSnapA(e.target.value)}
                className="min-h-[44px] w-full bg-[#090D16] border border-[#243044] rounded-lg px-3 text-xs text-white outline-none focus:border-cyan-400"
              >
                {vault.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} · Fit {Math.round(v.bestFitness)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-semibold text-amber-300">Lado B (Escuadrón 2)</span>
              <select
                value={snapB}
                onChange={(e) => setSnapB(e.target.value)}
                className="min-h-[44px] w-full bg-[#090D16] border border-[#243044] rounded-lg px-3 text-xs text-white outline-none focus:border-amber-400"
              >
                {vault.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} · Fit {Math.round(v.bestFitness)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {duelConfig?.active ? (
            <button
              type="button"
              onClick={onStopDuel}
              className="min-h-[46px] w-full rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 font-display font-bold text-sm flex items-center justify-center gap-2"
            >
              <Square className="w-4 h-4 fill-current" />
              Detener duelo ({duelConfig.snapshotALabel} vs {duelConfig.snapshotBLabel})
            </button>
          ) : (
            <button
              type="button"
              disabled={!canControl || vault.length === 0}
              onClick={() => onStartDuel(snapA, snapB)}
              className="min-h-[46px] w-full rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <Play className="w-4 h-4 fill-current" />
              Iniciar Duelo A vs B
            </button>
          )}

          {lastDuelResult && (
            <div className="bg-[#090D16] border border-[#243044] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-bold text-white">Último resultado</span>
                <span className="font-mono text-emerald-300">
                  Ganador: {lastDuelResult.winnerSide === 'draw' ? 'Empate' : lastDuelResult.winnerSide === 'A' ? lastDuelResult.snapshotALabel : lastDuelResult.snapshotBLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                <div className="bg-[#0F1420] border border-[#243044] rounded-lg p-3 space-y-1">
                  <div className="text-cyan-300 font-bold truncate">{lastDuelResult.statsA.label}</div>
                  <div>Bajas: {lastDuelResult.statsA.kills}</div>
                  <div>Daño: {lastDuelResult.statsA.damage}</div>
                  <div>Vivos: {lastDuelResult.statsA.survivors}</div>
                  <div>Fit Ø: {lastDuelResult.statsA.fitnessAvg}</div>
                </div>
                <div className="bg-[#0F1420] border border-[#243044] rounded-lg p-3 space-y-1">
                  <div className="text-amber-300 font-bold truncate">{lastDuelResult.statsB.label}</div>
                  <div>Bajas: {lastDuelResult.statsB.kills}</div>
                  <div>Daño: {lastDuelResult.statsB.damage}</div>
                  <div>Vivos: {lastDuelResult.statsB.survivors}</div>
                  <div>Fit Ø: {lastDuelResult.statsB.fitnessAvg}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
