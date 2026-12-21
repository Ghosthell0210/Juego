import React, { useEffect } from 'react';
import { Award, Flame, RotateCcw, Trophy, X } from 'lucide-react';
import { RaceFinishPayload, SQUAD_ROSTER } from '../../shared/types.ts';

interface RaceResultModalProps {
  result: RaceFinishPayload | null;
  myClientId: string;
  myUid?: string | null;
  myParticipantKey?: string | null;
  isHostOrGlobal: boolean;
  onNextRound: () => void;
  onDismiss: () => void;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

export const RaceResultModal: React.FC<RaceResultModalProps> = ({
  result,
  myClientId,
  myUid,
  myParticipantKey,
  isHostOrGlobal,
  onNextRound,
  onDismiss,
}) => {
  useEffect(() => {
    if (!result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [result, onDismiss]);

  if (!result) return null;

  const winnerMeta = SQUAD_ROSTER[result.winnerCarIndex];
  const mySettlement = result.settlements.find(
    (s) =>
      (myUid && !s.isGuest && s.uid === myUid) ||
      (myParticipantKey && s.participantKey === myParticipantKey) ||
      s.clientId === myClientId
  );
  const myPickName = mySettlement ? SQUAD_ROSTER[mySettlement.carIndex]?.name ?? 'Escuadrón' : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="race-result-title"
      className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-xl max-w-md w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-4 my-auto">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
            <div>
              <h3 id="race-result-title" className="text-lg font-display font-bold text-white">
                Victoria: {result.winnerCarName}
              </h3>
              <p className="text-xs text-slate-300 font-mono tabular-nums">
                {(result.finishTimeMs / 1000).toFixed(2)}s · Generación {result.generationReached}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar resumen de partida"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 ${focusRing}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {result.isNewRecord && (
          <div className="bg-cyan-500/15 border border-cyan-400/50 rounded-lg px-3 py-2 flex items-center gap-2 text-xs text-cyan-200 font-semibold">
            <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
            Nuevo récord de victoria rápida en esta arena
          </div>
        )}

        <div className="bg-[#090D16] border border-[#243044] rounded-lg p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-300">Escuadrón vencedor</span>
            <span className="font-semibold text-white flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-sm"
                style={{ backgroundColor: winnerMeta?.color }}
                aria-hidden="true"
              />
              {result.winnerCarName}
            </span>
          </div>
          {result.mvpName && (
            <div className="flex items-center justify-between">
              <span className="text-slate-300">MVP del combate</span>
              <span className="font-mono font-semibold text-cyan-300">{result.mvpName}</span>
            </div>
          )}
          <div className="flex items-center justify-between font-mono tabular-nums">
            <span className="text-slate-300">Pozo en juego</span>
            <span className="text-amber-300 font-semibold">
              {result.totalPool.toLocaleString()} pts
            </span>
          </div>
          {result.jackpotRolloverOut > 0 && (
            <div className="flex items-center justify-between text-amber-200 font-mono tabular-nums pt-1 border-t border-[#243044]">
              <span className="flex items-center gap-1 font-sans">
                <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Nadie acertó · Bote acumulado
              </span>
              <span className="font-bold">+{result.jackpotRolloverOut.toLocaleString()} pts</span>
            </div>
          )}
        </div>

        {mySettlement && (
          <div
            className={`rounded-lg px-3.5 py-2.5 border text-xs flex items-center justify-between ${
              mySettlement.status === 'won'
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                : mySettlement.status === 'rolled_over'
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                : 'bg-rose-500/15 border-rose-400/50 text-rose-200'
            }`}
          >
            <span>
              {mySettlement.status === 'won'
                ? `Acertaste a ${myPickName}`
                : mySettlement.status === 'rolled_over'
                ? 'Tu apuesta pasó al bote acumulado'
                : `Apostaste a ${myPickName}`}
            </span>
            <span className="font-mono font-bold tabular-nums">
              {mySettlement.status === 'won'
                ? `+${mySettlement.payout.toLocaleString()} pts`
                : `-${mySettlement.amount.toLocaleString()} pts`}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onDismiss}
            className={`min-h-[44px] flex-1 py-2.5 px-4 bg-[#090D16] hover:bg-slate-800 border border-[#2E3C54] text-slate-100 text-sm font-semibold rounded-lg ${focusRing}`}
          >
            Ver arena
          </button>
          {isHostOrGlobal && (
            <button
              type="button"
              onClick={onNextRound}
              className={`min-h-[44px] flex-1 py-2.5 px-4 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-sm rounded-lg flex items-center justify-center gap-1.5 ${focusRing}`}
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Siguiente Ronda
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
