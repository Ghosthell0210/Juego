import React from 'react';
import {
  Activity,
  Bandage,
  Bomb,
  CloudFog,
  Crosshair,
  DoorOpen,
  Flame,
  HeartPulse,
  Package,
  Plane,
  Radio,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Users,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  ArenaEventSnapshot,
  ArenaWeaponKind,
  ROLE_LABELS,
  RoomPhase,
  SQUAD_ROLE_PATTERN,
  SquadMeta,
} from '../../shared/types.ts';

interface CombatLogProps {
  arenaEventsRef: React.MutableRefObject<ArenaEventSnapshot[]>;
  version: number;
  squadsMeta: SquadMeta[];
  phase: RoomPhase;
  onSelectSoldier: (id: number) => void;
}

const LOG_KINDS = new Set<ArenaEventSnapshot['kind']>([
  'kill',
  'downed',
  'revive',
  'bandage',
  'grenade',
  'explosion',
  'flash',
  'emp',
  'smoke',
  'heal',
  'melee',
  'streak_drone',
  'streak_sentry',
  'streak_supply',
  'streak_jammer',
  'streak_airstrike',
  'streak_smoke_mortar',
  'streak_napalm',
  'streak_trophy',
  'streak_kamikaze',
  'streak_swarm',
  'streak_medic',
  'streak_claymore',
  'streak_juggernaut',
  'streak_reinforce',
  'trophy_intercept',
  'claymore_trip',
  'door_breach',
]);

const WEAPON_NAMES: Record<ArenaWeaponKind, string> = {
  carbine: 'Carabina',
  rifle: 'Fusil de asalto',
  battle_rifle: 'Fusil de combate',
  lmg: 'Ametralladora LMG',
  dmr: 'Tirador DMR',
  sniper: 'Francotirador',
  smg: 'Subfusil',
  shotgun: 'Escopeta 12G',
  pistol: 'Pistola táctica',
  launcher: 'Lanzagranadas 40mm',
  grenade: 'Granada',
  frag: 'Granada Frag',
  emp: 'Granada PEM',
  smoke: 'Granada Humo',
  flashbang: 'Flashbang',
  melee: 'Cuerpo a cuerpo',
  zone: 'Anillo de zona',
  drone: 'Dron táctico',
  sentry: 'Torreta Autónoma',
  jammer: 'Inhibidor PEM',
  airstrike: 'Ataque aéreo',
  barrel: 'Barril explosivo',
  bleed: 'Hemorragia',
  shield: 'Escudo balístico',
  claymore: 'Mina Claymore',
  napalm: 'Napalm',
};

function describeSoldier(id: number, squadsMeta: SquadMeta[]) {
  if (id < 0) return null;
  const team = Math.floor(id / 5);
  const unit = (id % 5) + 1;
  const squad = squadsMeta[team] || squadsMeta[0];
  const role = SQUAD_ROLE_PATTERN[id % 5] ?? 'assault';
  const roleShort = ROLE_LABELS[role].short;
  return {
    id,
    team,
    code: `${squad.code}${unit}`,
    roleShort,
    squadName: squad.name,
    color: squad.color,
  };
}

export const CombatLog: React.FC<CombatLogProps> = React.memo(({
  arenaEventsRef,
  version: _version,
  squadsMeta,
  phase,
  onSelectSoldier,
}) => {
  const entries = arenaEventsRef.current
    .filter((ev) => LOG_KINDS.has(ev.kind))
    .slice(-45)
    .reverse();

  return (
    <section
      aria-label="Registro de combate en tiempo real"
      className="bg-[#0F1420] border border-[#243044] rounded-xl p-4 flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between border-b border-[#243044] pb-2">
        <h3 className="text-sm font-display font-bold text-white flex items-center gap-1.5">
          <ScrollText className="w-4 h-4 text-cyan-400" aria-hidden="true" />
          Registro de combate
        </h3>
        <span className="text-xs font-mono tabular-nums text-slate-300">
          {entries.length} eventos
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="bg-[#090D16] border border-[#1E293B] rounded-lg px-3 py-4 text-xs text-slate-300 text-center">
          {phase === 'LOBBY'
            ? 'Esperando inicio de combate para registrar acciones...'
            : 'Esperando acciones de combate...'}
        </div>
      ) : (
        <div
          role="log"
          aria-live="off"
          className="max-h-56 overflow-y-auto space-y-1.5 pr-1"
        >
          {entries.map((ev) => {
            const actor = describeSoldier(ev.actorId, squadsMeta);
            const target = describeSoldier(ev.targetId, squadsMeta);
            const focusTargetId = actor ? actor.id : target ? target.id : -1;
            const timeStr = `${(ev.timeMs / 1000).toFixed(1)}s`;

            let icon = <Swords className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />;
            let accentColor = '#94A3B8';
            let summary: React.ReactNode = null;

            if (ev.kind === 'kill') {
              icon = <Skull className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FB7185';
              if (!actor || ev.weapon === 'zone') {
                summary = (
                  <span>
                    <strong className="text-rose-300">Zona de cierre</strong> eliminó a{' '}
                    <strong style={{ color: target?.color ?? '#E2E8F0' }}>
                      Soldado {target?.code ?? '?'} ({target?.roleShort ?? '—'})
                    </strong>
                  </span>
                );
              } else {
                const weaponLabel = ev.weapon ? WEAPON_NAMES[ev.weapon] : null;
                summary = (
                  <span>
                    <strong style={{ color: actor.color }}>
                      Soldado {actor.code} ({actor.roleShort})
                    </strong>{' '}
                    eliminó a{' '}
                    <strong style={{ color: target?.color ?? '#E2E8F0' }}>
                      Soldado {target?.code ?? '?'} ({target?.roleShort ?? '—'})
                    </strong>
                    {weaponLabel ? (
                      <span className="text-slate-400"> · {weaponLabel}</span>
                    ) : null}
                  </span>
                );
              }
            } else if (ev.kind === 'downed') {
              icon = <Activity className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />;
              accentColor = target ? target.color : '#FBBF24';
              const weaponLabel = ev.weapon ? WEAPON_NAMES[ev.weapon] : null;
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FBBF24' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Fuego enemigo'}
                  </strong>{' '}
                  abatió a{' '}
                  <strong style={{ color: target?.color ?? '#FDE68A' }}>
                    {target ? `${target.code} (${target.roleShort})` : 'operador'}
                  </strong>
                  {weaponLabel ? <span className="text-slate-400"> · {weaponLabel}</span> : null}
                </span>
              );
            } else if (ev.kind === 'revive') {
              icon = <HeartPulse className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#34D399';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#34D399' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Médico'}
                  </strong>{' '}
                  reanimó a{' '}
                  <strong style={{ color: target?.color ?? '#6EE7B7' }}>
                    {target ? `${target.code} (${target.roleShort})` : 'aliado'}
                  </strong>
                </span>
              );
            } else if (ev.kind === 'bandage') {
              icon = <Bandage className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#6EE7B7';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#6EE7B7' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Operador'}
                  </strong>{' '}
                  aplicó vendaje táctico en cobertura
                </span>
              );
            } else if (ev.kind === 'grenade') {
              const gName =
                ev.weapon === 'emp'
                  ? 'granada PEM'
                  : ev.weapon === 'smoke'
                  ? 'granada de humo'
                  : ev.weapon === 'flashbang'
                  ? 'granada Flashbang'
                  : 'granada frag';
              icon = <Bomb className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FBBF24';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FBBF24' }}>
                    {actor ? `${actor.squadName.replace('Escuadrón ', 'Eq. ')} (${actor.code})` : 'Equipo'}
                  </strong>{' '}
                  lanzó {gName}
                </span>
              );
            } else if (ev.kind === 'flash') {
              icon = <Sparkles className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#F8FAFC';
              summary = (
                <span>
                  Flashbang de{' '}
                  <strong style={{ color: actor?.color ?? '#F8FAFC' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  cegó el sector
                </span>
              );
            } else if (ev.kind === 'explosion') {
              icon = <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FB923C';
              const expLabel =
                ev.weapon === 'barrel'
                  ? 'Barril explosivo detonado por'
                  : ev.weapon === 'airstrike'
                  ? 'Bomba aérea de'
                  : ev.weapon === 'drone'
                  ? 'Dron cazador de'
                  : 'Granada frag de';
              summary = (
                <span>
                  {expLabel}{' '}
                  <strong style={{ color: actor?.color ?? '#FB923C' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  impactó
                </span>
              );
            } else if (ev.kind === 'streak_drone') {
              icon = <Radio className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#22D3EE';
              const isHunter = ev.radius >= 2;
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#22D3EE' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  desplegó {isHunter ? 'Dron Cazador (racha)' : 'Dron Recon (racha)'}
                </span>
              );
            } else if (ev.kind === 'streak_sentry') {
              icon = <Crosshair className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FCD34D';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FCD34D' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  desplegó <strong className="text-amber-300">Torreta Autónoma</strong>
                </span>
              );
            } else if (ev.kind === 'streak_supply') {
              icon = <Package className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#34D399';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#34D399' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  solicitó <strong className="text-emerald-300">Caja de Blindaje y Munición</strong>
                </span>
              );
            } else if (ev.kind === 'streak_jammer') {
              icon = <WifiOff className="w-3.5 h-3.5 text-fuchsia-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#E879F9';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#E879F9' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  activó <strong className="text-fuchsia-300">Inhibidor PEM Táctico</strong>
                </span>
              );
            } else if (ev.kind === 'streak_airstrike') {
              icon = <Plane className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FB7185';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FB7185' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  solicitó <strong className="text-rose-300">Ataque Aéreo Táctico</strong>
                </span>
              );
            } else if (ev.kind === 'streak_smoke_mortar') {
              icon = <CloudFog className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#CBD5E1';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#CBD5E1' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  solicitó <strong className="text-slate-200">Mortero de Humo</strong>
                </span>
              );
            } else if (ev.kind === 'streak_napalm') {
              icon = <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FB923C';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FB923C' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  desató <strong className="text-orange-300">Mortero de Napalm</strong>
                </span>
              );
            } else if (ev.kind === 'streak_trophy') {
              icon = <Shield className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#22D3EE';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#22D3EE' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  desplegó <strong className="text-cyan-300">Sistema Trophy anti-granadas</strong>
                </span>
              );
            } else if (ev.kind === 'streak_kamikaze') {
              icon = <Radio className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FB7185';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FB7185' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  lanzó <strong className="text-rose-300">Dron Kamikaze</strong>
                </span>
              );
            } else if (ev.kind === 'streak_swarm') {
              icon = <Radio className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#38BDF8';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#38BDF8' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  desplegó <strong className="text-sky-300">Enjambre de Drones</strong>
                </span>
              );
            } else if (ev.kind === 'streak_medic') {
              icon = <HeartPulse className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#34D399';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#34D399' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  colocó <strong className="text-emerald-300">Estación de Médico de Campo</strong>
                </span>
              );
            } else if (ev.kind === 'streak_claymore') {
              icon = <Bomb className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#F87171';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#F87171' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  armó <strong className="text-red-300">Mina Claymore Láser</strong>
                </span>
              );
            } else if (ev.kind === 'streak_juggernaut') {
              icon = <Shield className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FBBF24';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FBBF24' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  equipó <strong className="text-amber-300">Blindaje Juggernaut</strong>
                </span>
              );
            } else if (ev.kind === 'streak_reinforce') {
              icon = <Users className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#34D399';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#34D399' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  llamó <strong className="text-emerald-300">Escuadrón de Refuerzo</strong>
                </span>
              );
            } else if (ev.kind === 'trophy_intercept') {
              icon = <Shield className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />;
              accentColor = '#22D3EE';
              summary = (
                <span>
                  <strong className="text-cyan-300">Sistema Trophy</strong> interceptó un proyectil hostil
                </span>
              );
            } else if (ev.kind === 'claymore_trip') {
              icon = <Flame className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#F87171';
              summary = (
                <span>
                  <strong className="text-red-300">Mina Claymore</strong> detonó por sensor láser
                </span>
              );
            } else if (ev.kind === 'emp') {
              icon = <Zap className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#22D3EE';
              summary = (
                <span>
                  Pulso PEM de{' '}
                  <strong style={{ color: actor?.color ?? '#22D3EE' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>{' '}
                  aturdió objetivos
                </span>
              );
            } else if (ev.kind === 'smoke') {
              icon = <CloudFog className="w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#CBD5E1';
              summary = (
                <span>
                  Cortina de humo desplegada por{' '}
                  <strong style={{ color: actor?.color ?? '#CBD5E1' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Escuadrón'}
                  </strong>
                </span>
              );
            } else if (ev.kind === 'heal') {
              icon = (
                <HeartPulse className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              );
              accentColor = actor ? actor.color : '#34D399';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#34D399' }}>
                    Médico {actor?.code ?? '?'}
                  </strong>{' '}
                  activó curación táctica
                </span>
              );
            } else if (ev.kind === 'door_breach') {
              icon = <DoorOpen className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#FCD34D';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#FCD34D' }}>
                    {actor ? `${actor.code} (${actor.roleShort})` : 'Operador'}
                  </strong>{' '}
                  abrió paso derribando puerta
                </span>
              );
            } else if (ev.kind === 'melee') {
              icon = <Swords className="w-3.5 h-3.5 text-cyan-300 shrink-0" aria-hidden="true" />;
              accentColor = actor ? actor.color : '#38BDF8';
              summary = (
                <span>
                  <strong style={{ color: actor?.color ?? '#38BDF8' }}>
                    Soldado {actor?.code ?? '?'}
                  </strong>{' '}
                  {target ? (
                    <>
                      golpeó cuerpo a cuerpo a{' '}
                      <strong style={{ color: target.color }}>{target.code}</strong>
                    </>
                  ) : (
                    'ejecutó golpe cuerpo a cuerpo'
                  )}
                </span>
              );
            }

            const RowTag = focusTargetId >= 0 ? 'button' : 'div';
            return (
              <RowTag
                key={ev.seq}
                {...(focusTargetId >= 0
                  ? {
                      type: 'button' as const,
                      onClick: () => onSelectSoldier(focusTargetId),
                      title: 'Enfocar soldado en la arena',
                    }
                  : {})}
                className="w-full min-h-[40px] text-left px-2.5 py-2 rounded-lg bg-[#090D16] border border-[#1E293B] hover:border-slate-500 transition-colors flex items-start justify-between gap-2 text-xs text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span
                    className="mt-0.5 flex items-center justify-center"
                    style={{ color: accentColor }}
                  >
                    {icon}
                  </span>
                  <span className="leading-snug">{summary}</span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0 pt-0.5">
                  {timeStr}
                </span>
              </RowTag>
            );
          })}
        </div>
      )}
    </section>
  );
});
