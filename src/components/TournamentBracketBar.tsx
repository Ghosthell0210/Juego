import React from 'react';
import { Trophy } from 'lucide-react';
import { SquadMeta, TournamentBracket } from '../../shared/types.ts';

interface TournamentBracketBarProps {
  tournament: TournamentBracket;
  squadsMeta: SquadMeta[];
}

export const TournamentBracketBar: React.FC<TournamentBracketBarProps> = ({
  tournament,
  squadsMeta,
}) => {
  const nameOf = (teamIdx: number) => {
    if (teamIdx < 0) return 'TBD';
    const sq = squadsMeta.find((s) => s.index === teamIdx);
    return (sq?.name ?? `Eq.${teamIdx + 1}`).replace('Escuadrón ', '');
  };

  const maxRound = Math.max(1, ...tournament.matches.map((m) => m.round));
  const rounds = Array.from({ length: maxRound }, (_, i) => i + 1);

  return (
    <div
      className="bg-[#0F1420] border border-[#243044] rounded-xl px-3.5 py-2.5 space-y-2"
      aria-label="Cuadro del Torneo"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-display font-bold text-white flex items-center gap-1.5">
          <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
          Torneo · {tournament.totalTeams} escuadrones
        </span>
        <span className="font-mono text-amber-300">
          {tournament.championTeam >= 0
            ? `Campeón: ${nameOf(tournament.championTeam)}`
            : `Ronda ${tournament.currentRound}/${maxRound}`}
        </span>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-1">
        {rounds.map((r) => {
          const matches = tournament.matches.filter((m) => m.round === r);
          return (
            <div key={r} className="min-w-[148px] shrink-0 space-y-1.5">
              <div className="text-[11px] font-mono text-slate-400">
                {r === maxRound ? 'Final' : `Ronda ${r}`}
              </div>
              {matches.map((m) => {
                const isActive = m.status === 'active';
                return (
                  <div
                    key={m.matchId}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-mono space-y-0.5 ${
                      isActive
                        ? 'bg-cyan-500/15 border-cyan-400 text-white'
                        : m.status === 'done'
                          ? 'bg-[#090D16] border-[#243044] text-slate-300'
                          : 'bg-[#090D16]/60 border-[#243044]/70 text-slate-500'
                    }`}
                  >
                    <div className={m.winnerTeam === m.teamA && m.teamA >= 0 ? 'text-emerald-300 font-bold' : ''}>
                      {nameOf(m.teamA)}
                    </div>
                    <div className="text-slate-600 text-[10px]">vs</div>
                    <div className={m.winnerTeam === m.teamB && m.teamB >= 0 ? 'text-emerald-300 font-bold' : ''}>
                      {m.status === 'bye' ? 'BYE' : nameOf(m.teamB)}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
