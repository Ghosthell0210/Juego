import React, { useState } from 'react';
import {
  BarChart3,
  Brain,
  CloudRain,
  Eye,
  Flame,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Sun,
  Zap,
} from 'lucide-react';
import {
  ArenaMapKey,
  ArenaSubMode,
  BetMarketType,
  getSquadsMeta,
  MATCH_MODE_LABELS,
  MatchMode,
  RoomSnapshot,
  SimSpeed,
  SQUAD_ROSTER,
  SquadMeta,
  WEAPON_CLASS_SHORT_ES,
  WeatherMode,
} from '../../shared/types.ts';
import { TournamentBracketBar } from './TournamentBracketBar.tsx';

interface BettingPanelProps {
  room: RoomSnapshot;
  myClientId: string;
  myParticipantKey?: string | null;
  myCredits: number;
  selectedSquadId: number;
  onSelectSquad: (team: number) => void;
  onConfigRoom: (cfg: {
    arenaSubMode?: ArenaSubMode;
    arenaMapKey?: ArenaMapKey;
    weather?: WeatherMode;
    teamCount?: number;
    newSeed?: boolean;
  }) => void;
  onPlaceBet: (squadIndex: number, amount: number) => void;
  onCancelBet: () => void;
  onStartRace: () => void;
  onNextRound: () => void;
  onSetControls: (ctrl: {
    simSpeed?: SimSpeed;
    showSensorsRoom?: boolean;
  }) => void;
  showSensorsLocal: boolean;
  onToggleSensorsLocal: () => void;
  onStartTrainingBatch: (rounds: number) => void;
  onStopTrainingBatch: () => void;
  onOpenTrainingReport: () => void;
  onLaunchTurboTraining?: (rounds?: number) => void;
  onSelectMatchMode?: (mode: MatchMode) => void;
  onPlaceSideBet?: (market: Exclude<BetMarketType, 'winner'>, selection: string, amount: number) => void;
  onOpenCustomizer?: () => void;
  onOpenMissions?: () => void;
  onOpenDuels?: () => void;
  showAiOverlay?: boolean;
  onToggleAiOverlay?: () => void;
}

const ARENA_OPTIONS: { key: ArenaMapKey; label: string }[] = [
  { key: 'bunker', label: 'Búnker Central' },
  { key: 'ruins', label: 'Ruinas Cruzadas' },
  { key: 'compound', label: 'Complejo Urbano' },
  { key: 'nexus', label: 'Nexo Táctico' },
  { key: 'arena_proc', label: 'Arena Procedural' },
];

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F1420]';

const SquadShapeBadge: React.FC<{ shape: SquadMeta['shape']; color: string }> = ({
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

export const BettingPanel: React.FC<BettingPanelProps> = React.memo(({
  room,
  myClientId,
  myParticipantKey,
  myCredits,
  selectedSquadId,
  onSelectSquad,
  onConfigRoom,
  onPlaceBet,
  onCancelBet,
  onStartRace,
  onNextRound,
  onSetControls,
  showSensorsLocal,
  onToggleSensorsLocal,
  onStartTrainingBatch,
  onStopTrainingBatch,
  onOpenTrainingReport,
  onLaunchTurboTraining,
  onSelectMatchMode,
  onPlaceSideBet,
  onOpenCustomizer,
  onOpenMissions,
  onOpenDuels,
  showAiOverlay = false,
  onToggleAiOverlay,
}) => {
  const [amountInput, setAmountInput] = useState<string>('100');
  const [trainingRoundsInput, setTrainingRoundsInput] = useState<string>('109');
  const [sideMarket, setSideMarket] = useState<Exclude<BetMarketType, 'winner'>>('first_blood');
  const [sideWeaponClass, setSideWeaponClass] = useState<string>('carbine');

  const isTrainingMode = room.arenaSubMode === 'training';
  const batch = room.trainingBatch;
  const rawRounds = Number(trainingRoundsInput);
  const hasValidRounds =
    trainingRoundsInput.trim() !== '' && Number.isFinite(rawRounds) && Math.floor(rawRounds) >= 1;
  const parsedRounds = hasValidRounds ? Math.max(1, Math.min(1000, Math.floor(rawRounds))) : 0;
  const batchPct =
    batch && batch.targetRounds > 0
      ? Math.min(100, Math.round((batch.completedRounds / batch.targetRounds) * 100))
      : 0;
  const isPrivateHost = !room.isGlobal && room.hostClientId === myClientId;
  const isHostOrGlobal = room.isGlobal || isPrivateHost;
  const myBet = room.bets.find(
    (b) => (myParticipantKey && b.participantKey === myParticipantKey) || b.clientId === myClientId
  );
  const currentPool = room.carPools.reduce((acc, v) => acc + v, 0);
  const totalPotWithJackpot = currentPool + room.rolloverPot;

  const activeSquads = room.squadsMeta?.length ? room.squadsMeta : getSquadsMeta(room.teamCount);
  const currentTeamCount = activeSquads.length;
  const safeSelectedSquadId = selectedSquadId >= 0 && selectedSquadId < currentTeamCount ? selectedSquadId : 0;
  const selectedPool = room.carPools[safeSelectedSquadId] || 0;
  const selectedMeta = activeSquads[safeSelectedSquadId] ?? SQUAD_ROSTER[0];

  const numericAmount = Math.max(0, Math.floor(Number(amountInput) || 0));
  const projectedPool =
    totalPotWithJackpot + (myBet ? Math.max(0, numericAmount - myBet.amount) : numericAmount);
  const projectedStake =
    selectedPool +
    (myBet && myBet.carIndex === safeSelectedSquadId
      ? numericAmount - myBet.amount
      : numericAmount);
  const estimatedMultiplier =
    projectedStake > 0 ? (projectedPool / projectedStake).toFixed(2) : '—';

  const applyPreset = (val: number) => {
    setAmountInput(String(Math.max(10, val)));
  };

  return (
    <section
      aria-label="Panel de configuración y apuestas"
      className="bg-[#0F1420] border border-[#243044] rounded-xl p-4 flex flex-col gap-4"
    >
      {/* Encabezado de Pozo y Bote Acumulado */}
      <div className="flex items-center justify-between border-b border-[#243044] pb-3">
        <div>
          <span className="text-xs font-medium text-slate-300 block">
            Pozo de combate
          </span>
          <span className="text-xl font-mono font-bold tabular-nums text-amber-400">
            {totalPotWithJackpot.toLocaleString()} pts
          </span>
        </div>
        {room.rolloverPot > 0 && (
          <div className="text-right">
            <span className="text-xs text-amber-300 flex items-center justify-end gap-1 font-medium">
              <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Bote acumulado
            </span>
            <span className="text-sm font-mono font-semibold tabular-nums text-amber-300">
              +{room.rolloverPot.toLocaleString()} pts
            </span>
          </div>
        )}
      </div>

      {/* Configuración de Escenario (Pre-partida) */}
      {room.phase === 'LOBBY' && (
        <div className="space-y-3 border-b border-[#243044] pb-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Arena y visibilidad</span>
            {!isHostOrGlobal && (
              <span className="text-xs text-slate-400">Controlado por el anfitrión</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Seleccionar arena táctica">
            {ARENA_OPTIONS.map((m) => {
              const active = room.arenaMapKey === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={!isHostOrGlobal}
                  aria-pressed={active}
                  onClick={() => onConfigRoom({ arenaMapKey: m.key })}
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap truncate border ${focusRing} ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#090D16] border-[#243044] text-slate-200 hover:border-slate-500'
                  } disabled:opacity-60`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex-1 grid grid-cols-2 gap-1 p-1 bg-[#090D16] border border-[#243044] rounded-lg"
              role="group"
              aria-label="Seleccionar clima"
            >
              <button
                type="button"
                disabled={!isHostOrGlobal}
                aria-pressed={room.weather === 'dry'}
                onClick={() => onConfigRoom({ weather: 'dry' })}
                className={`min-h-[40px] flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${focusRing} ${
                  room.weather === 'dry'
                    ? 'bg-amber-500/25 text-amber-200'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sun className="w-4 h-4" aria-hidden="true" />
                Despejado
              </button>
              <button
                type="button"
                disabled={!isHostOrGlobal}
                aria-pressed={room.weather === 'wet'}
                onClick={() => onConfigRoom({ weather: 'wet' })}
                className={`min-h-[40px] flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${focusRing} ${
                  room.weather === 'wet'
                    ? 'bg-cyan-500/25 text-cyan-200'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <CloudRain className="w-4 h-4" aria-hidden="true" />
                Tormenta
              </button>
            </div>

            {room.arenaMapKey === 'arena_proc' && isHostOrGlobal && (
              <button
                type="button"
                onClick={() => onConfigRoom({ newSeed: true })}
                aria-label="Generar nueva arena procedural"
                className={`min-h-[44px] px-3 py-2 bg-[#090D16] border border-[#243044] hover:border-cyan-400 rounded-lg text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 ${focusRing}`}
              >
                <RefreshCw className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                Nueva arena
              </button>
            )}
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Escuadrones en combate</span>
              <span className="font-mono tabular-nums text-cyan-300">
                {currentTeamCount} × 5 ({currentTeamCount * 5} bots)
              </span>
            </div>
            <div
              className="grid grid-cols-5 gap-1 p-1 bg-[#090D16] border border-[#243044] rounded-lg"
              role="group"
              aria-label="Seleccionar cantidad de equipos"
            >
              {[2, 3, 4, 5, 6].map((cnt) => {
                const active = currentTeamCount === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    disabled={!isHostOrGlobal}
                    aria-pressed={active}
                    onClick={() => onConfigRoom({ teamCount: cnt })}
                    className={`min-h-[40px] rounded-md text-xs font-mono font-bold whitespace-nowrap transition-colors ${focusRing} ${
                      active
                        ? 'bg-cyan-400 text-slate-950'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                    } disabled:opacity-50`}
                  >
                    {cnt} eq
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <span className="text-xs font-semibold text-slate-200 block">Modo de juego</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#090D16] border border-[#243044] rounded-lg">
              {(['elimination', 'domination', 'demolition', 'tournament'] as MatchMode[]).map((m) => {
                const active = (room.matchMode ?? 'elimination') === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={!isHostOrGlobal}
                    onClick={() => onSelectMatchMode?.(m)}
                    className={`min-h-[38px] px-2 rounded text-[11px] font-semibold whitespace-nowrap ${focusRing} ${
                      active
                        ? 'bg-emerald-400 text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    } disabled:opacity-50`}
                  >
                    {MATCH_MODE_LABELS[m].short}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {room.tournament && (
        <TournamentBracketBar tournament={room.tournament} squadsMeta={activeSquads} />
      )}

      {room.objectives && room.matchMode === 'domination' && (
        <div className="bg-[#090D16] border border-[#243044] rounded-lg px-3 py-2 space-y-1.5 text-xs font-mono">
          <div className="flex items-center justify-between text-slate-300">
            <span>Dominación · Meta {room.objectives.targetScore}</span>
            <span>Zonas: {room.objectives.zones.map((z) => z.label).join(' / ')}</span>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
            {activeSquads.map((sq) => (
              <span key={sq.index} style={{ color: sq.color }}>
                {sq.code}: {room.objectives?.teamScores[sq.index] ?? 0}
              </span>
            ))}
          </div>
        </div>
      )}

      {room.objectives?.bomb && room.matchMode === 'demolition' && (
        <div className="bg-[#090D16] border border-amber-400/40 rounded-lg px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-amber-300">
            {room.objectives.bomb.phase === 'planted'
              ? `Bomba ${room.objectives.bomb.siteLabel} activa`
              : room.objectives.bomb.phase === 'carried'
                ? 'Bomba en transporte'
                : room.objectives.bomb.phase === 'defused'
                  ? 'Bomba desactivada'
                  : room.objectives.bomb.phase === 'detonated'
                    ? 'Bomba detonada'
                    : 'Bomba sin recoger'}
          </span>
          <span className="text-white font-bold">
            {room.objectives.bomb.phase === 'planted'
              ? `${room.objectives.bomb.timer.toFixed(1)}s`
              : `${room.objectives.bomb.sites.map((s) => s.label).join('/')}`}
          </span>
        </div>
      )}

      {/* Boleta de Apuesta */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SquadShapeBadge
              shape={selectedMeta?.shape || 'diamond'}
              color={selectedMeta?.color || '#06B6D4'}
            />
            <span className="text-sm font-display font-bold text-white">
              {selectedMeta?.name}
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-300">
            Cuota est. {estimatedMultiplier}x
          </span>
        </div>

        {/* Selector de escuadrón (2..6) */}
        <div className="space-y-1.5" role="group" aria-label="Elegir escuadrón para apostar">
          {activeSquads.map((sq) => {
            const selected = safeSelectedSquadId === sq.index;
            const hasMyBet = myBet?.carIndex === sq.index;
            const sqPool = room.carPools[sq.index] || 0;
            return (
              <button
                key={sq.index}
                type="button"
                aria-pressed={selected}
                aria-label={`Apostar por ${sq.name}${hasMyBet ? ' (tu apuesta actual)' : ''}`}
                onClick={() => onSelectSquad(sq.index)}
                className={`min-h-[48px] w-full px-3 py-2 rounded-lg text-left transition-colors border flex items-center justify-between gap-2 ${focusRing} ${
                  selected
                    ? 'bg-slate-800 border-cyan-400 text-white'
                    : 'bg-[#090D16] border-[#243044] text-slate-200 hover:border-slate-500'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-display font-bold text-white">
                    <SquadShapeBadge shape={sq.shape} color={sq.color} />
                    <span>{sq.name}</span>
                    {hasMyBet && (
                      <span className="text-[11px] font-sans font-semibold text-amber-300">
                        · Tuyo
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    2 Asalto · 1 Francotirador · 1 Médico · 1 CQB
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
                  {(() => {
                    const live = room.liveOdds?.teams.find((t) => t.team === sq.index);
                    const arrow = live?.trend === 'up' ? '↑' : live?.trend === 'down' ? '↓' : '·';
                    return (
                      <div className="text-[11px] text-cyan-300 font-bold">
                        {live ? `${live.odds.toFixed(2)}x ${arrow}` : '—'}
                      </div>
                    );
                  })()}
                  <span className={sqPool > 0 ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
                    {sqPool.toLocaleString()} pts
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mercados secundarios en vivo */}
        {onPlaceSideBet && (
          <div className="bg-[#090D16] border border-[#243044] rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Apuestas secundarias</span>
              <span className={`font-mono text-[11px] ${room.liveOdds?.locked ? 'text-rose-300' : 'text-emerald-300'}`}>
                {room.liveOdds?.locked ? room.liveOdds.lockReason ?? 'Bloqueado' : 'Abierto'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['first_blood', '1ª Baja'],
                ['mvp', 'MVP'],
                ['winning_weapon_class', 'Arma'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSideMarket(key)}
                  className={`min-h-[36px] rounded text-[11px] font-semibold border ${
                    sideMarket === key
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#0F1420] border-[#243044] text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {sideMarket === 'winning_weapon_class' && (
              <select
                value={sideWeaponClass}
                onChange={(e) => setSideWeaponClass(e.target.value)}
                aria-label="Clase de arma ganadora"
                className="min-h-[38px] w-full bg-[#0F1420] border border-[#243044] rounded-lg px-2.5 text-xs text-white"
              >
                {Object.entries(WEAPON_CLASS_SHORT_ES).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl} ({room.liveOdds?.weaponClassOdds[k]?.toFixed(2) ?? '3.50'}x)
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={
                room.liveOdds?.locked ||
                room.phase === 'FINISHED' ||
                (sideMarket === 'first_blood' && room.liveOdds?.firstBloodOpen === false) ||
                numericAmount < 10
              }
              onClick={() => {
                const selection =
                  sideMarket === 'first_blood'
                    ? String(safeSelectedSquadId)
                    : sideMarket === 'mvp'
                      ? String(safeSelectedSquadId * 5)
                      : sideWeaponClass;
                onPlaceSideBet(sideMarket, selection, Math.max(10, numericAmount));
              }}
              className="min-h-[40px] w-full rounded-lg border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-semibold disabled:opacity-40"
            >
              Apostar {numericAmount} pts ·{' '}
              {sideMarket === 'first_blood'
                ? `1ª Baja (${selectedMeta.code})`
                : sideMarket === 'mvp'
                  ? `MVP (${selectedMeta.code} #1)`
                  : WEAPON_CLASS_SHORT_ES[sideWeaponClass as keyof typeof WEAPON_CLASS_SHORT_ES]}
            </button>
          </div>
        )}

        {isTrainingMode && (
          <div
            data-testid="training-batch-panel"
            className="bg-[#090D16] border border-amber-400/40 rounded-xl p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="text-xs font-display font-bold text-white">
                  Entrenamiento Automático
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-amber-300">
                Gen {room.arenaGeneration}
              </span>
            </div>

            {batch?.active ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-slate-300">Progreso del lote</span>
                  <span className="text-amber-300 font-bold">
                    {batch.completedRounds} / {batch.targetRounds} rondas ({batchPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#0F1420] border border-[#243044] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-150"
                    style={{ width: `${batchPct}%` }}
                  />
                </div>
                {isHostOrGlobal && (
                  <button
                    type="button"
                    onClick={onStopTrainingBatch}
                    className={`min-h-[44px] w-full px-3 py-2 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 transition-colors ${focusRing}`}
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    Detener entrenamiento y ver informe
                  </button>
                )}
              </div>
            ) : room.phase === 'LOBBY' ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Configura cuántas rondas automáticas entrenarán los soldados. Se detendrá exactamente al completar el total y mostrará su informe.
                </p>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <label htmlFor="training-rounds-input" className="sr-only">
                      Número de rondas automáticas de entrenamiento
                    </label>
                    <input
                      id="training-rounds-input"
                      type="number"
                      min={1}
                      max={1000}
                      value={trainingRoundsInput}
                      onChange={(e) => setTrainingRoundsInput(e.target.value)}
                      className={`min-h-[44px] w-full bg-[#0F1420] border border-[#2E3C54] focus:border-amber-400 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-white outline-none ${focusRing}`}
                      placeholder="109"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-mono">
                      rondas
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[25, 50, 109, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTrainingRoundsInput(String(preset))}
                      className={`min-h-[42px] px-2 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-colors ${focusRing} ${
                        parsedRounds === preset
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-[#0F1420] border-[#243044] text-slate-300 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!isHostOrGlobal || !hasValidRounds}
                  onClick={() => onStartTrainingBatch(parsedRounds)}
                  data-testid="start-training-batch-btn"
                  className={`min-h-[46px] w-full px-4 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-display font-bold text-sm rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${focusRing}`}
                >
                  <Zap className="w-4 h-4 fill-current" aria-hidden="true" />
                  {hasValidRounds
                    ? `Iniciar Entrenamiento (${parsedRounds} ${parsedRounds === 1 ? 'ronda' : 'rondas'})`
                    : 'Ingresa entre 1 y 1000 rondas'}
                </button>

                {room.lastTrainingReport && (
                  <button
                    type="button"
                    onClick={onOpenTrainingReport}
                    className={`min-h-[40px] w-full px-3 py-1.5 bg-[#0F1420] hover:bg-slate-800 border border-[#243044] hover:border-cyan-400 text-cyan-300 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-colors ${focusRing}`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                    Ver último informe ({room.lastTrainingReport.roundsCompleted} rondas)
                  </button>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-300">
                Termina la ronda actual para lanzar un nuevo lote automático.
              </p>
            )}
          </div>
        )}

        {batch?.active ? null : room.phase === 'LOBBY' ? (
          <>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <label htmlFor="wager-amount" className="sr-only">
                  Cantidad a apostar en puntos
                </label>
                <input
                  id="wager-amount"
                  type="number"
                  min={10}
                  max={Math.max(10, myCredits + (myBet?.amount || 0))}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className={`min-h-[44px] w-full bg-[#090D16] border border-[#2E3C54] focus:border-cyan-400 rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-white outline-none ${focusRing}`}
                  placeholder="Cantidad"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-mono">
                  pts
                </span>
              </div>
              <button
                type="button"
                onClick={() => onPlaceBet(safeSelectedSquadId, numericAmount)}
                disabled={numericAmount < 10}
                className={`min-h-[44px] px-4 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-bold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
              >
                {myBet ? 'Actualizar' : 'Apostar'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1.5">
                {[50, 100, 250].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => applyPreset(val)}
                    className={`min-h-[40px] px-2.5 py-1 bg-[#090D16] hover:bg-slate-800 border border-[#243044] rounded-lg text-xs font-mono font-semibold tabular-nums text-slate-200 ${focusRing}`}
                  >
                    {val}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => applyPreset(Math.floor((myCredits + (myBet?.amount || 0)) * 0.5))}
                  className={`min-h-[40px] px-2.5 py-1 bg-[#090D16] hover:bg-slate-800 border border-[#243044] rounded-lg text-xs font-mono font-semibold text-slate-200 ${focusRing}`}
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(myCredits + (myBet?.amount || 0))}
                  className={`min-h-[40px] px-2.5 py-1 bg-[#090D16] hover:bg-slate-800 border border-[#243044] rounded-lg text-xs font-mono font-semibold text-amber-300 ${focusRing}`}
                >
                  MAX
                </button>
              </div>
              {myBet && (
                <button
                  type="button"
                  onClick={onCancelBet}
                  className={`min-h-[40px] px-2 text-xs font-semibold text-rose-300 hover:text-rose-200 whitespace-nowrap rounded ${focusRing}`}
                >
                  Retirar
                </button>
              )}
            </div>

            {myBet && (
              <div className="bg-[#090D16] border border-amber-400/40 rounded-lg px-3 py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">
                  Apuesta activa:{' '}
                  <strong className="text-white">
                    {SQUAD_ROSTER[myBet.carIndex]?.name}
                  </strong>
                </span>
                <span className="font-mono font-bold tabular-nums text-amber-300">
                  {myBet.amount.toLocaleString()} pts
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={onStartRace}
              disabled={!isHostOrGlobal}
              className={`min-h-[46px] w-full py-2.5 px-4 ${
                isTrainingMode
                  ? 'bg-[#090D16] hover:bg-slate-800 border border-cyan-400/60 text-cyan-200'
                  : 'bg-cyan-400 hover:bg-cyan-300 text-slate-950'
              } disabled:opacity-50 font-display font-bold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors ${focusRing}`}
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              {isHostOrGlobal
                ? isTrainingMode
                  ? 'Combate único con apuesta (1 ronda)'
                  : 'Iniciar Combate'
                : 'Esperando al anfitrión'}
            </button>
          </>
        ) : (
          <div className="space-y-3">
            {myBet ? (
              <div className="bg-[#090D16] border border-[#243044] rounded-lg px-3 py-2.5 flex items-center justify-between text-xs">
                <span className="text-slate-200">
                  Apuesta cerrada:{' '}
                  <strong className="text-white">
                    {SQUAD_ROSTER[myBet.carIndex]?.name}
                  </strong>
                </span>
                <span className="font-mono font-bold tabular-nums text-amber-300">
                  {myBet.amount.toLocaleString()} pts
                </span>
              </div>
            ) : (
              <div className="text-xs text-slate-300 bg-[#090D16] border border-[#243044] rounded-lg px-3 py-2.5">
                Apuestas bloqueadas durante el combate en curso.
              </div>
            )}

            {room.phase === 'FINISHED' && isHostOrGlobal && (
              <button
                type="button"
                onClick={onNextRound}
                className={`min-h-[48px] w-full py-2.5 px-4 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-display font-bold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors ${focusRing}`}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Siguiente Ronda (Gen {room.arenaGeneration + 1})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Controles de Simulación y Telemetría */}
      <div className="border-t border-[#243044] pt-3 space-y-2.5">
        <div className="space-y-1.5 pb-2 border-b border-[#243044]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">Submodo de Soldados</span>
            {room.isGlobal && (
              <span className="text-[10px] font-mono text-amber-300">
                Turbo abre sala privada
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#090D16] border border-[#243044] rounded-lg">
            <button
              type="button"
              disabled={!isHostOrGlobal}
              onClick={() => onConfigRoom({ arenaSubMode: 'rookie' })}
              className={`min-h-[42px] px-2 rounded text-xs font-semibold transition-colors ${focusRing} ${
                room.arenaSubMode === 'rookie'
                  ? 'bg-emerald-400 text-slate-950 font-bold'
                  : 'text-slate-300 hover:text-white'
              } disabled:opacity-50`}
            >
              Novatos (0)
            </button>
            <button
              type="button"
              disabled={!isHostOrGlobal || (!room.isGlobal && room.phase === 'RACING')}
              onClick={() => {
                if (isPrivateHost) {
                  if (room.arenaSubMode !== 'training' && room.phase === 'LOBBY') {
                    onConfigRoom({ arenaSubMode: 'training' });
                    onSetControls({ simSpeed: 100 });
                  } else if (!batch?.active && (room.phase === 'LOBBY' || room.phase === 'FINISHED')) {
                    onStartTrainingBatch(hasValidRounds ? parsedRounds : 109);
                  }
                } else if (room.isGlobal && onLaunchTurboTraining) {
                  onLaunchTurboTraining(hasValidRounds ? parsedRounds : 109);
                }
              }}
              className={`min-h-[42px] px-2 rounded text-xs font-semibold transition-colors ${focusRing} ${
                room.arenaSubMode === 'training'
                  ? 'bg-amber-400 text-slate-950 font-bold'
                  : 'text-amber-300 hover:text-amber-200 hover:bg-amber-500/10'
              } disabled:opacity-50`}
            >
              Entrenamiento Turbo
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            Velocidad sim.
          </span>
          <div
            className="grid grid-cols-6 gap-1 bg-[#090D16] p-1 rounded-lg border border-[#243044]"
            role="group"
            aria-label="Velocidad de simulación"
          >
            {([1, 2, 4, 25, 50, 100] as SimSpeed[]).map((sp) => {
              const speedDisabled = !isHostOrGlobal || (room.isGlobal && sp > 4);
              return (
                <button
                  key={sp}
                  type="button"
                  disabled={speedDisabled}
                  title={
                    room.isGlobal && sp > 4
                      ? 'Las velocidades Turbo (>4x) solo están disponibles en salas privadas'
                      : undefined
                  }
                  aria-pressed={room.simSpeed === sp}
                  onClick={() => onSetControls({ simSpeed: sp })}
                  className={`min-h-[42px] px-1 py-1 rounded text-[11px] font-mono font-bold transition-colors ${focusRing} ${
                    room.simSpeed === sp
                      ? 'bg-cyan-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  } disabled:opacity-40`}
                >
                  {sp}x
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          aria-pressed={showSensorsLocal}
          onClick={onToggleSensorsLocal}
          className={`min-h-[44px] w-full px-3 py-2 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors ${focusRing} ${
            showSensorsLocal
              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
              : 'bg-[#090D16] border-[#243044] text-slate-300'
          }`}
        >
          <Eye className="w-4 h-4" aria-hidden="true" />
          Sensores tácticos
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          {onToggleAiOverlay && (
            <button
              type="button"
              aria-pressed={showAiOverlay}
              onClick={onToggleAiOverlay}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-semibold border transition-colors ${focusRing} ${
                showAiOverlay
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-[#090D16] border-[#243044] text-slate-300'
              }`}
            >
              Vista IA
            </button>
          )}
          {onOpenCustomizer && (
            <button
              type="button"
              onClick={onOpenCustomizer}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-semibold border border-[#243044] bg-[#090D16] hover:border-cyan-400 text-slate-300 ${focusRing}`}
            >
              Escuadrones
            </button>
          )}
          {onOpenDuels && (
            <button
              type="button"
              onClick={onOpenDuels}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-semibold border border-[#243044] bg-[#090D16] hover:border-cyan-400 text-cyan-200 ${focusRing}`}
            >
              Duelos IA
            </button>
          )}
          {onOpenMissions && (
            <button
              type="button"
              onClick={onOpenMissions}
              className={`min-h-[40px] px-2 rounded-lg text-[11px] font-semibold border border-[#243044] bg-[#090D16] hover:border-amber-400 text-amber-200 ${focusRing}`}
            >
              Misiones
            </button>
          )}
        </div>
      </div>
    </section>
  );
});
