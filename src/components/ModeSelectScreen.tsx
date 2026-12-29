import React from 'react';
import {
  Award,
  BarChart3,
  CloudRain,
  Crosshair,
  Gift,
  LogOut,
  MapPin,
  Play,
  Shield,
  Sun,
  Users,
  Zap,
} from 'lucide-react';
import {
  ArenaMapKey,
  ArenaSubMode,
  clampTeamCount,
  DEFAULT_TEAM_COUNT,
  MATCH_MODE_LABELS,
  MatchMode,
  RoomSnapshot,
  WeatherMode,
} from '../../shared/types.ts';

interface ModeSelectScreenProps {
  room: RoomSnapshot | null;
  myCredits: number;
  displayName: string;
  isHostOrGlobal: boolean;
  wsReady: boolean;
  onSelectMode: (arenaSubMode: ArenaSubMode) => void;
  onSelectMatchMode?: (matchMode: MatchMode) => void;
  onConfigRoom: (cfg: {
    arenaMapKey?: ArenaMapKey;
    weather?: WeatherMode;
    teamCount?: number;
  }) => void;
  onOpenRooms: () => void;
  onOpenHistory: () => void;
  onOpenMissions?: () => void;
  onOpenCustomizer?: () => void;
  onOpenDuels?: () => void;
  onResumeBattle: () => void;
  onClaimBonus: () => void;
  onLogout: () => void;
}

const ARENA_OPTIONS: { key: ArenaMapKey; label: string }[] = [
  { key: 'bunker', label: 'Búnker Central' },
  { key: 'ruins', label: 'Ruinas Cruzadas' },
  { key: 'compound', label: 'Complejo Urbano' },
  { key: 'nexus', label: 'Nexo Táctico' },
  { key: 'arena_proc', label: 'Arena Procedural' },
];

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

export const ModeSelectScreen: React.FC<ModeSelectScreenProps> = ({
  room,
  myCredits,
  displayName,
  isHostOrGlobal,
  wsReady,
  onSelectMode,
  onSelectMatchMode,
  onConfigRoom,
  onOpenRooms,
  onOpenHistory,
  onOpenMissions,
  onOpenCustomizer,
  onOpenDuels,
  onResumeBattle,
  onClaimBonus,
  onLogout,
}) => {
  const activeMapKey = room?.arenaMap.key ?? 'bunker';
  const activeWeather = room?.weather ?? 'dry';
  const activeMatchMode: MatchMode = room?.matchMode ?? 'elimination';
  const activeTeamCount = clampTeamCount(room?.teamCount ?? room?.squadsMeta?.length, DEFAULT_TEAM_COUNT);
  const battleInProgress = room?.phase === 'RACING';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#06080D] text-slate-100 safe-pt safe-pb safe-px">
      {/* Barra superior del Menú Principal */}
      <header className="min-h-[60px] border-b border-[#243044] bg-[#0B0F19] px-3 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
            <Crosshair className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-white block leading-none truncate">
              EvoRace Bet
            </span>
            <span className="text-[11px] text-slate-400 font-mono truncate block">
              Menú Principal · Fuerzas Especiales {activeTeamCount}×5
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3">
          <button
            type="button"
            onClick={onOpenRooms}
            disabled={!room}
            className={`min-h-[42px] px-2.5 sm:px-3 rounded-lg bg-[#0F1420] hover:bg-slate-800 border border-[#243044] text-xs font-semibold text-slate-200 flex items-center gap-1.5 disabled:opacity-40 ${focusRing}`}
          >
            <Users className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[90px] sm:max-w-none">
              Salas {room ? `(${room.roomCode})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            aria-label="Abrir historial, ranking y récords"
            className={`min-h-[42px] min-w-[42px] px-2.5 sm:px-3 rounded-lg bg-[#0F1420] hover:bg-slate-800 border border-[#243044] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 ${focusRing}`}
          >
            <BarChart3 className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Historial</span>
          </button>

          <div className="text-right px-2 sm:px-2.5 py-1 rounded-lg bg-[#0F1420] border border-[#243044]">
            <div className="text-xs font-mono font-bold tabular-nums text-amber-300">
              {myCredits.toLocaleString()} pts
            </div>
            <div className="text-[11px] text-slate-400 truncate max-w-[85px] sm:max-w-[115px]">{displayName}</div>
          </div>

          {myCredits === 0 && (
            <button
              type="button"
              onClick={onClaimBonus}
              className={`min-h-[40px] px-3 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1.5 ${focusRing}`}
            >
              <Gift className="w-4 h-4" aria-hidden="true" />
              +500
            </button>
          )}

          <button
            type="button"
            onClick={onLogout}
            aria-label="Cambiar cuenta o cerrar sesión"
            title="Cerrar sesión"
            className={`min-h-[40px] min-w-[40px] flex items-center justify-center bg-[#0F1420] hover:bg-slate-800 border border-[#243044] rounded-lg text-slate-300 hover:text-white ${focusRing}`}
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Cuerpo del Menú Principal (Sin canvas ni interfaz de partida detrás) */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="max-w-4xl w-full flex flex-col gap-6">
          {/* Título de bienvenida */}
          <div className="text-center space-y-2">
            <h1 className="font-display font-bold text-3xl sm:text-4xl text-white tracking-tight">
              Centro de Operaciones Tácticas
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl mx-auto leading-relaxed">
              Prepara el escenario, elige el modo de combate o entrenamiento y despliégate en la arena 3D con balística real y neuroevolución a 60 Hz.
            </p>
          </div>

          {battleInProgress && (
            <div className="bg-amber-500/10 border border-amber-400/50 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-amber-200 font-medium">
                Hay un combate en curso en la sala <strong>{room?.roomCode}</strong> (Gen {room?.arenaGeneration}).
              </div>
              <button
                type="button"
                onClick={onResumeBattle}
                className={`min-h-[40px] px-4 bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs sm:text-sm rounded-lg flex items-center gap-1.5 ${focusRing}`}
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                Volver al Combate en Vivo
              </button>
            </div>
          )}

          {/* Configuración previa de mapa y clima */}
          <section
            aria-label="Configuración previa del escenario"
            className="bg-[#0F1420] border border-[#243044] rounded-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <MapPin className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                <span>Escenario de Despliegue</span>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {wsReady ? `Sala ${room?.roomCode ?? 'GLOBAL'} · Gen ${room?.arenaGeneration ?? 1}` : 'Conectando...'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {ARENA_OPTIONS.map((opt) => {
                const active = activeMapKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={!room || !isHostOrGlobal || battleInProgress}
                    onClick={() => onConfigRoom({ arenaMapKey: opt.key })}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${focusRing} ${
                      active
                        ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-bold'
                        : 'bg-[#090D16] border-[#243044] text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#243044]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-300">Escuadrones en combate</span>
                <span className="text-xs font-mono tabular-nums text-cyan-300">
                  {activeTeamCount * 5} bots
                </span>
              </div>
              <div
                className="grid grid-cols-5 gap-1.5 w-full sm:w-auto"
                role="group"
                aria-label="Seleccionar cantidad de equipos"
              >
                {[2, 3, 4, 5, 6].map((cnt) => {
                  const active = activeTeamCount === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      disabled={!room || !isHostOrGlobal || battleInProgress}
                      aria-pressed={active}
                      onClick={() => onConfigRoom({ teamCount: cnt })}
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-mono font-bold whitespace-nowrap transition-colors disabled:opacity-50 ${focusRing} ${
                        active
                          ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                          : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                      }`}
                    >
                      {cnt} eq
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#243044]">
              <span className="text-xs font-semibold text-slate-300">Condición Climática</span>
              <div className="grid grid-cols-2 gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={!room || !isHostOrGlobal || battleInProgress}
                  onClick={() => onConfigRoom({ weather: 'dry' })}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 ${focusRing} ${
                    activeWeather === 'dry'
                      ? 'bg-amber-400 text-slate-950 border-amber-300 font-bold'
                      : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  Despejado
                </button>
                <button
                  type="button"
                  disabled={!room || !isHostOrGlobal || battleInProgress}
                  onClick={() => onConfigRoom({ weather: 'wet' })}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 ${focusRing} ${
                    activeWeather === 'wet'
                      ? 'bg-cyan-400 text-slate-950 border-cyan-300 font-bold'
                      : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                  }`}
                >
                  <CloudRain className="w-3.5 h-3.5" aria-hidden="true" />
                  Tormenta Nocturna
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#243044]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">Modo de Juego</span>
                <span className="text-xs text-slate-400">
                  {MATCH_MODE_LABELS[activeMatchMode].desc}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['elimination', 'domination', 'demolition', 'tournament'] as MatchMode[]).map((m) => {
                  const active = activeMatchMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={!room || !isHostOrGlobal || battleInProgress}
                      aria-pressed={active}
                      onClick={() => onSelectMatchMode?.(m)}
                      className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${focusRing} ${
                        active
                          ? 'bg-emerald-400 text-slate-950 border-emerald-300 font-bold'
                          : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                      }`}
                    >
                      {MATCH_MODE_LABELS[m].label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {onOpenCustomizer && (
                  <button
                    type="button"
                    onClick={onOpenCustomizer}
                    className={`min-h-[40px] px-3 rounded-lg border border-[#243044] bg-[#090D16] hover:border-cyan-400 text-xs font-semibold text-slate-200 whitespace-nowrap ${focusRing}`}
                  >
                    Personalizar escuadrones
                  </button>
                )}
                {onOpenMissions && (
                  <button
                    type="button"
                    onClick={onOpenMissions}
                    className={`min-h-[40px] px-3 rounded-lg border border-[#243044] bg-[#090D16] hover:border-amber-400 text-xs font-semibold text-amber-200 whitespace-nowrap ${focusRing}`}
                  >
                    Misiones y logros
                  </button>
                )}
                {onOpenDuels && (
                  <button
                    type="button"
                    onClick={onOpenDuels}
                    className={`min-h-[40px] px-3 rounded-lg border border-[#243044] bg-[#090D16] hover:border-cyan-400 text-xs font-semibold text-cyan-200 whitespace-nowrap ${focusRing}`}
                  >
                    Duelos entre generaciones
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Tarjetas principales de selección de modo (entran a la pantalla de Juego) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onSelectMode('rookie')}
              disabled={!room}
              className={`group bg-[#0F1420] hover:bg-[#131B2E] border border-[#243044] hover:border-emerald-400 rounded-2xl p-6 text-left flex flex-col justify-between transition-all duration-200 shadow-xl disabled:opacity-50 ${focusRing}`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform">
                    <Shield className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1 rounded-md">
                    Arena {activeTeamCount}×5
                  </span>
                </div>
                <h2 className="font-display font-bold text-xl text-white">
                  Combate Novatos ({activeTeamCount}×5)
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Despliega {activeTeamCount} escuadrones de Fuerzas Especiales (Asalto, Francotirador, Médico y CQB) con armas balísticas reales, apuestas en vivo y evolución en tiempo real.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-[#243044] flex items-center justify-between text-xs sm:text-sm font-bold text-emerald-400">
                <span>Modo Juego Estándar</span>
                <span>Entrar al Combate &rarr;</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onSelectMode('training')}
              disabled={!room}
              className={`group bg-[#0F1420] hover:bg-[#131B2E] border border-[#243044] hover:border-amber-400 rounded-2xl p-6 text-left flex flex-col justify-between transition-all duration-200 shadow-xl relative overflow-hidden disabled:opacity-50 ${focusRing}`}
            >
              <div className="absolute top-0 right-0 bg-amber-400 text-slate-950 font-bold text-[10px] px-3 py-1 rounded-bl-lg tracking-wider uppercase">
                Turbo x100
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform">
                  <Zap className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 className="font-display font-bold text-xl text-white">
                  Entrenamiento Turbo
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Abre una sala privada a velocidad x100 e inicia lotes automáticos de 109 rondas para evolucionar la IA táctica con gráfica de fitness e informe por rol.
                </p>
              </div>
              <div className="mt-6 pt-4 border-t border-[#243044] flex items-center justify-between text-xs sm:text-sm font-bold text-amber-400">
                <span>Laboratorio Privado Automático</span>
                <span>Iniciar Entrenamiento &rarr;</span>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-slate-400 pt-2">
            <span className="flex items-center gap-1.5">
              <Award className="w-4 h-4 text-cyan-400" aria-hidden="true" />
              Vista táctica 2D y 3D con cámara al hombro, física ragdoll y armas reales
            </span>
          </div>
        </div>
      </main>
    </div>
  );
};
