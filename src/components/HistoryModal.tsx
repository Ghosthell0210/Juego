import React, { useEffect, useState } from 'react';
import { Award, History, Trophy, X } from 'lucide-react';
import { PublicMatchSummary, PublicTrackRecordSummary } from '../../shared/types.ts';
import {
  fetchPersistentHistory,
  PersistentBetItem,
  PersistentLeaderboardItem,
} from '../lib/firestoreStore.ts';

interface HistoryModalProps {
  open: boolean;
  onClose: () => void;
  googleUid: string | null;
}

type TabKey = 'matches' | 'bets' | 'leaderboard' | 'records';

const TRACK_LABELS: Record<string, string> = {
  oval: 'Óvalo Técnico',
  s_curves: 'Curvas en S',
  urban: 'Circuito Urbano',
  procedural: 'Procedural',
  bunker: 'Búnker Central',
  ruins: 'Ruinas Cruzadas',
  compound: 'Complejo Urbano',
  nexus: 'Nexo Táctico',
  arena_proc: 'Arena Procedural',
};

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

export const HistoryModal: React.FC<HistoryModalProps> = ({ open, onClose, googleUid }) => {
  const [tab, setTab] = useState<TabKey>('matches');
  const [loading, setLoading] = useState(false);
  const [matches, setMatches] = useState<PublicMatchSummary[]>([]);
  const [bets, setBets] = useState<PersistentBetItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<PersistentLeaderboardItem[]>([]);
  const [records, setRecords] = useState<PublicTrackRecordSummary[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);

    const load = async () => {
      try {
        const pubRes = await fetch('/api/public/summary');
        const pubJson = pubRes.ok ? await pubRes.json() : { matches: [], trackRecords: [] };

        if (googleUid) {
          const fsData = await fetchPersistentHistory(googleUid);
          if (!cancelled) {
            setMatches(fsData.matches.length > 0 ? fsData.matches : pubJson.matches || []);
            setBets(fsData.bets);
            setLeaderboard(fsData.leaderboard);
            setRecords(
              fsData.trackRecords.length > 0 ? fsData.trackRecords : pubJson.trackRecords || []
            );
          }
        } else if (!cancelled) {
          setMatches(pubJson.matches || []);
          setRecords(pubJson.trackRecords || []);
          setBets([]);
          setLeaderboard([]);
        }
      } catch (err) {
        console.error('Error cargando historial:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [open, googleUid]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#243044]">
          <h2 id="history-modal-title" className="text-lg font-display font-bold text-white">
            Historial, Ranking y Récords
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar historial y récords"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 ${focusRing}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Secciones de historial"
          className="flex items-center gap-1.5 p-2 bg-[#090D16] border-b border-[#243044] overflow-x-auto"
        >
          {(
            [
              { key: 'matches', label: 'Últimas partidas', icon: History },
              { key: 'bets', label: 'Mis apuestas', icon: Award },
              { key: 'leaderboard', label: 'Ranking global', icon: Trophy },
              { key: 'records', label: 'Récords por arena', icon: Trophy },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.key)}
                className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${focusRing} ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-300">
              Cargando telemetría histórica...
            </div>
          ) : (
            <>
              {tab === 'matches' && (
                <div className="space-y-2">
                  {matches.length === 0 ? (
                    <p className="text-sm text-slate-300 text-center py-8">
                      Aún no se han completado combates en esta sesión.
                    </p>
                  ) : (
                    matches.map((m) => (
                      <div
                        key={m.matchId}
                        className="bg-[#090D16] border border-[#243044] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-display font-bold text-sm text-white">
                            Ganador: {m.winnerCarName}
                          </div>
                          <div className="text-slate-300 mt-0.5">
                            {m.gameMode === 'arena' ? 'Arena' : 'Carrera'} ·{' '}
                            {TRACK_LABELS[m.trackKey] || m.trackKey} ·{' '}
                            {m.weather === 'wet'
                              ? m.gameMode === 'arena'
                                ? 'Tormenta'
                                : 'Mojado'
                              : m.gameMode === 'arena'
                              ? 'Despejado'
                              : 'Seco'}{' '}
                            · Sala {m.roomCode}
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums">
                          <div className="text-cyan-300 font-semibold">
                            {(m.finishTimeMs / 1000).toFixed(2)}s · Gen {m.generationReached}
                          </div>
                          <div className="text-amber-300 mt-0.5">
                            Pozo {m.totalPool.toLocaleString()} pts
                            {m.jackpotRolloverOut > 0 ? ' (Acumulado al bote)' : ''}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'bets' && (
                <div className="space-y-2">
                  {!googleUid ? (
                    <p className="text-sm text-slate-300 text-center py-8">
                      Inicia sesión con Google para guardar y consultar tu historial persistente de apuestas.
                    </p>
                  ) : bets.length === 0 ? (
                    <p className="text-sm text-slate-300 text-center py-8">
                      Todavía no tienes apuestas registradas en tu cuenta.
                    </p>
                  ) : (
                    bets.map((b) => (
                      <div
                        key={b.betId}
                        className="bg-[#090D16] border border-[#243044] rounded-lg px-4 py-3 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-semibold text-white">
                            {b.carName} · {TRACK_LABELS[b.trackKey] || b.trackKey}
                          </div>
                          <div className="text-slate-300 mt-0.5">
                            Apostado: <span className="font-mono tabular-nums">{b.amount} pts</span>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <span
                            className={
                              b.status === 'won'
                                ? 'text-emerald-300 font-semibold'
                                : b.status === 'rolled_over'
                                ? 'text-amber-300'
                                : 'text-rose-300'
                            }
                          >
                            {b.status === 'won'
                              ? `+${b.payout.toLocaleString()} pts`
                              : b.status === 'rolled_over'
                              ? 'Al bote'
                              : 'Perdida'}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'leaderboard' && (
                <div className="space-y-2">
                  {!googleUid ? (
                    <p className="text-sm text-slate-300 text-center py-8">
                      Inicia sesión con Google para consultar el ranking global persistente.
                    </p>
                  ) : leaderboard.length === 0 ? (
                    <p className="text-sm text-slate-300 text-center py-8">
                      Aún no hay jugadores clasificados.
                    </p>
                  ) : (
                    leaderboard.map((u, idx) => (
                      <div
                        key={u.uid}
                        className="bg-[#090D16] border border-[#243044] rounded-lg px-4 py-3 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold text-slate-300 w-5">
                            #{idx + 1}
                          </span>
                          <div>
                            <div className="font-semibold text-white">{u.displayName}</div>
                            <div className="text-slate-300">
                              {u.matchesPlayed} partidas · {u.betsWon} aciertos
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={`font-semibold ${
                              u.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {u.netProfit >= 0 ? '+' : ''}
                            {u.netProfit.toLocaleString()} pts neto
                          </div>
                          <div className="text-amber-300">{u.credits.toLocaleString()} pts saldo</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'records' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {records.length === 0 ? (
                    <p className="text-sm text-slate-300 text-center py-8 col-span-full">
                      Aún no hay récords registrados. Completa el primer combate para establecer marca.
                    </p>
                  ) : (
                    records.map((r) => (
                      <div
                        key={r.recordId}
                        className="bg-[#090D16] border border-[#243044] rounded-lg p-3.5 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display font-bold text-sm text-white">
                            {TRACK_LABELS[r.trackKey] || r.trackKey}
                          </span>
                          <span className={r.weather === 'wet' ? 'text-cyan-300' : 'text-amber-300'}>
                            {r.gameMode === 'arena'
                              ? r.weather === 'wet'
                                ? 'Tormenta'
                                : 'Despejado'
                              : r.weather === 'wet'
                              ? 'Mojado'
                              : 'Seco'}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums text-lg font-bold text-cyan-300">
                          {(r.bestTimeMs / 1000).toFixed(2)}s
                        </div>
                        <div className="text-slate-300">
                          {r.bestCarName} · Generación {r.bestGeneration}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
