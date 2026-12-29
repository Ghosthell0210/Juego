import React, { useState } from 'react';
import { Award, CheckCircle2, Target, X } from 'lucide-react';
import {
  AchievementId,
  MissionId,
  ProgressionSnapshot,
} from '../../shared/types.ts';

interface MissionsModalProps {
  open: boolean;
  progression: ProgressionSnapshot | null;
  onClaimMission: (id: MissionId) => void;
  onClaimAchievement: (id: AchievementId) => void;
  onClose: () => void;
}

export const MissionsModal: React.FC<MissionsModalProps> = ({
  open,
  progression,
  onClaimMission,
  onClaimAchievement,
  onClose,
}) => {
  const [tab, setTab] = useState<'missions' | 'achievements'>('missions');

  if (!open) return null;

  const claimableMissions = progression?.missions.filter((m) => m.status === 'claimable').length ?? 0;
  const claimableAchievements = progression?.achievements.filter((a) => a.unlocked && !a.claimed).length ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Misiones Diarias y Logros"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-2xl w-full max-w-xl max-h-[88dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#243044] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <div>
              <h2 className="font-display font-bold text-lg text-white leading-none">
                Misiones y Logros
              </h2>
              <p className="text-xs font-mono text-slate-400 mt-1">
                Reinicio diario · {progression?.dayKey ?? 'Sincronizando'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar misiones"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#090D16] border border-[#243044] text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-4 flex gap-2 border-b border-[#243044] pb-3">
          <button
            type="button"
            onClick={() => setTab('missions')}
            className={`min-h-[42px] px-4 rounded-lg border text-xs font-semibold flex items-center gap-2 whitespace-nowrap ${
              tab === 'missions'
                ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-bold'
                : 'bg-[#090D16] border-[#243044] text-slate-300'
            }`}
          >
            <Target className="w-4 h-4" />
            Diarias {claimableMissions > 0 ? `(${claimableMissions})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('achievements')}
            className={`min-h-[42px] px-4 rounded-lg border text-xs font-semibold flex items-center gap-2 whitespace-nowrap ${
              tab === 'achievements'
                ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                : 'bg-[#090D16] border-[#243044] text-slate-300'
            }`}
          >
            <Award className="w-4 h-4" />
            Logros {claimableAchievements > 0 ? `(${claimableAchievements})` : ''}
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 flex-1">
          {!progression ? (
            <p className="text-sm text-slate-400 text-center py-8">
              Inicia sesión para seguir tu progreso diario y desbloquear recompensas.
            </p>
          ) : tab === 'missions' ? (
            progression.missions.map((m) => {
              const pct = Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100));
              return (
                <div
                  key={m.id}
                  className="bg-[#090D16] border border-[#243044] rounded-xl p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-display font-bold text-white">{m.title}</span>
                      <span className="text-xs font-mono tabular-nums text-amber-300">
                        +{m.rewardCredits} pts
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{m.description}</p>
                    <div className="flex items-center gap-2.5">
                      <div className="h-2 flex-1 bg-[#0F1420] rounded-full overflow-hidden border border-[#243044]">
                        <div className="h-full bg-cyan-400 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
                        {m.progress}/{m.target}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {m.status === 'claimed' ? (
                      <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        Cobrada
                      </span>
                    ) : m.status === 'claimable' ? (
                      <button
                        type="button"
                        onClick={() => onClaimMission(m.id)}
                        className="min-h-[42px] px-4 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs whitespace-nowrap"
                      >
                        Cobrar
                      </button>
                    ) : (
                      <span className="text-xs font-mono text-slate-500">En curso</span>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            progression.achievements.map((a) => {
              const pct = Math.min(100, Math.round((a.progress / Math.max(1, a.target)) * 100));
              return (
                <div
                  key={a.id}
                  className="bg-[#090D16] border border-[#243044] rounded-xl p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-display font-bold text-white">{a.title}</span>
                      <span className="text-xs font-mono tabular-nums text-amber-300">
                        +{a.rewardCredits} pts
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{a.description}</p>
                    <div className="flex items-center gap-2.5">
                      <div className="h-2 flex-1 bg-[#0F1420] rounded-full overflow-hidden border border-[#243044]">
                        <div className="h-full bg-amber-400 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
                        {a.progress}/{a.target}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {a.claimed ? (
                      <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-4 h-4" />
                        Reclamado
                      </span>
                    ) : a.unlocked ? (
                      <button
                        type="button"
                        onClick={() => onClaimAchievement(a.id)}
                        className="min-h-[42px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs whitespace-nowrap"
                      >
                        Reclamar
                      </button>
                    ) : (
                      <span className="text-xs font-mono text-slate-500">Bloqueado</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
