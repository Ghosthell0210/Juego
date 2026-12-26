import React from 'react';
import { Crosshair, HeartPulse, Shield, Skull } from 'lucide-react';
import {
  AMMO_CATALOG,
  ROLE_LABELS,
  SoldierSnapshot,
  SquadMeta,
  WEAPON_CATALOG,
  WEAPON_CLASS_LABELS,
} from '../../shared/types.ts';

interface ArenaLeaderboardProps {
  soldiers: SoldierSnapshot[];
  squadPools: number[];
  squadsMeta: SquadMeta[];
  focusedSoldierId: number;
  myBetSquadIndex?: number;
  onSelectSoldier: (id: number) => void;
}

const SquadShapeIcon: React.FC<{ shape: SquadMeta['shape']; color: string }> = ({
  shape,
  color,
}) => {
  if (shape === 'diamond') {
    return (
      <span
        className="w-2.5 h-2.5 rotate-45 inline-block shrink-0"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
    );
  }
  if (shape === 'triangle') {
    return (
      <span
        className="inline-block w-0 h-0 shrink-0"
        style={{
          borderLeft: '5px solid transparent',
          borderRight: '5px solid transparent',
          borderBottom: `10px solid ${color}`,
        }}
        aria-hidden="true"
      />
    );
  }
  if (shape === 'square') {
    return (
      <span
        className="w-2.5 h-2.5 rounded-[2px] inline-block shrink-0"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
    );
  }
  if (shape === 'star') {
    return (
      <svg className="w-3 h-3 shrink-0" viewBox="0 0 16 16" fill={color} aria-hidden="true">
        <polygon points="8,1 10.2,5.6 15.2,6.3 11.6,9.8 12.5,14.8 8,12.4 3.5,14.8 4.4,9.8 0.8,6.3 5.8,5.6" />
      </svg>
    );
  }
  if (shape === 'pentagon') {
    return (
      <svg className="w-3 h-3 shrink-0" viewBox="0 0 16 16" fill={color} aria-hidden="true">
        <polygon points="8,1 15,6 12.4,14.5 3.6,14.5 1,6" />
      </svg>
    );
  }
  return (
    <svg className="w-3 h-3 shrink-0" viewBox="0 0 16 16" fill={color} aria-hidden="true">
      <polygon points="8,1 14.5,4.7 14.5,11.3 8,15 1.5,11.3 1.5,4.7" />
    </svg>
  );
};

export const ArenaLeaderboard: React.FC<ArenaLeaderboardProps> = React.memo(({
  soldiers,
  squadPools,
  squadsMeta,
  focusedSoldierId,
  myBetSquadIndex,
  onSelectSoldier,
}) => {
  return (
    <section
      aria-label="Telemetría de escuadrones y soldados en vivo"
      className="bg-[#0F1420] border border-[#243044] rounded-xl p-4 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between border-b border-[#243044] pb-2.5">
        <h3 className="text-sm font-display font-bold text-white flex items-center gap-1.5">
          <Crosshair className="w-4 h-4 text-cyan-400" aria-hidden="true" />
          Escuadrones en combate
        </h3>
        <span className="text-xs font-mono tabular-nums text-slate-300">
          {soldiers.length || squadsMeta.length * 5} soldados
        </span>
      </div>

      <div className="space-y-3">
        {squadsMeta.map((sq) => {
          const teamSoldiers = soldiers.filter((s) => s.team === sq.index);
          const aliveCount = teamSoldiers.filter((s) => s.alive && !s.downed).length;
          const totalKills = teamSoldiers.reduce((acc, s) => acc + s.kills, 0);
          const pool = squadPools[sq.index] || 0;
          const isMyBet = myBetSquadIndex === sq.index;

          return (
            <div
              key={sq.index}
              className="bg-[#090D16] border border-[#243044] rounded-lg p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs pb-1 border-b border-[#1E293B]">
                <div className="flex items-center gap-2 min-w-0">
                  <SquadShapeIcon shape={sq.shape} color={sq.color} />
                  <span className="font-display font-bold text-white truncate">{sq.name}</span>
                  {isMyBet && (
                    <span className="text-[11px] font-semibold text-amber-300 shrink-0">
                      · Apuesta
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                  {pool > 0 && <span className="text-[11px] text-amber-300">{pool} pts</span>}
                  <span
                    className={`font-semibold ${
                      aliveCount > 0 ? 'text-emerald-300' : 'text-rose-400'
                    }`}
                  >
                    {aliveCount}/5 · {totalKills}B
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                {teamSoldiers.map((s) => {
                  const isFocused = s.id === focusedSoldierId;
                  const hpPct = Math.max(0, Math.min(100, Math.round((s.hp / Math.max(1, s.maxHp)) * 100)));
                  const roleInfo = ROLE_LABELS[s.role];
                  const wSpec = s.weaponId ? WEAPON_CATALOG[s.weaponId] : undefined;
                  const aSpec = s.ammoType ? AMMO_CATALOG[s.ammoType] : undefined;

                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={isFocused}
                      aria-label={`Enfocar ${sq.name} soldado ${(s.id % 5) + 1}, rol ${roleInfo.name}, salud ${s.hp} de ${s.maxHp}`}
                      onClick={() => onSelectSoldier(s.id)}
                      className={`min-h-[44px] w-full text-left px-2.5 py-1.5 rounded-md border transition-colors flex flex-col gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                        isFocused
                          ? 'bg-slate-800/90 border-cyan-400'
                          : 'bg-[#0F1420] border-[#1E293B] hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-bold text-slate-300">
                            {sq.code}
                            {(s.id % 5) + 1}
                          </span>
                          <span className="font-mono font-semibold text-cyan-300">
                            {roleInfo.short}
                          </span>
                          <span className="text-slate-200 truncate">
                            {wSpec
                              ? `${wSpec.shortName} · ${WEAPON_CLASS_LABELS[wSpec.weaponClass] ?? ''}${aSpec ? ` · ${aSpec.label}` : ''}`
                              : roleInfo.name}
                          </span>
                          {s.inCover && s.alive && !s.downed && (
                            <Shield className="w-3 h-3 text-sky-400 shrink-0" aria-label="En cobertura" />
                          )}
                          {s.healing && s.alive && (
                            <HeartPulse className="w-3 h-3 text-emerald-400 shrink-0" aria-label="Curando" />
                          )}
                          {s.alive && s.downed && (
                            <span className="text-[10px] font-mono font-bold text-amber-300 shrink-0">
                              CAÍDO
                            </span>
                          )}
                          {s.alive && !s.downed && s.braced && (
                            <span className="text-[10px] font-mono font-bold text-sky-300 shrink-0" title="Apoyado en cobertura">
                              APOYO
                            </span>
                          )}
                          {s.alive && !s.downed && s.flashed && (
                            <span className="text-[10px] font-mono font-bold text-white shrink-0" title="Aturdido por flashbang">
                              FLASH
                            </span>
                          )}
                          {s.alive && !s.downed && (s.bleedRate ?? 0) > 0 && (
                            <span className="text-[10px] font-mono font-bold text-rose-400 shrink-0" title="Sangrado activo">
                              SANG
                            </span>
                          )}
                          {s.alive && !s.downed && s.stunned && (
                            <span className="text-[10px] font-mono font-bold text-fuchsia-300 shrink-0" title="Aturdido por PEM">
                              PEM
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                          {s.alive && !s.downed && (
                            <span
                              className={`text-[10px] ${
                                s.reloading
                                  ? 'text-amber-300 font-semibold'
                                  : s.ammo === 0
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                              title="Munición y granadas"
                            >
                              {s.reloading ? 'REC' : `${s.ammo}/${s.maxAmmo}`} · {s.grenadesLeft}G
                            </span>
                          )}
                          {s.kills > 0 && (
                            <span className="text-amber-300 font-semibold">{s.kills}B</span>
                          )}
                          {s.alive && s.streak >= 2 && (
                            <span
                              className="text-[10px] font-bold text-rose-300"
                              title={`Racha de ${s.streak} bajas`}
                            >
                              R{s.streak}
                            </span>
                          )}
                          {!s.alive ? (
                            <span className="text-rose-400 font-semibold inline-flex items-center gap-1">
                              <Skull className="w-3 h-3" aria-hidden="true" />
                              KIA
                            </span>
                          ) : s.downed ? (
                            <span className="text-amber-300 font-semibold w-12 text-right">
                              {Math.ceil(s.downedTimer ?? 0)}s
                            </span>
                          ) : (
                            <span className="text-slate-100 font-semibold w-12 text-right">
                              {s.hp}/{s.maxHp}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-all duration-150"
                          style={{
                            width: `${hpPct}%`,
                            backgroundColor: !s.alive
                              ? '#475569'
                              : s.downed
                              ? '#F59E0B'
                              : hpPct > 50
                              ? sq.color
                              : hpPct > 25
                              ? '#FBBF24'
                              : '#F43F5E',
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
