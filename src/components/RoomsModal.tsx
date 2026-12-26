import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, Lock, Plus, Users, X } from 'lucide-react';
import { clampTeamCount, DEFAULT_TEAM_COUNT, RoomSnapshot } from '../../shared/types.ts';

interface RoomsModalProps {
  open: boolean;
  onClose: () => void;
  room: RoomSnapshot;
  onJoinRoom: (code: string) => void;
  onCreatePrivateRoom: (teamCount: number) => void;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

export const RoomsModal: React.FC<RoomsModalProps> = ({
  open,
  onClose,
  room,
  onJoinRoom,
  onCreatePrivateRoom,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [createTeamCount, setCreateTeamCount] = useState<number>(() =>
    clampTeamCount(room.teamCount, DEFAULT_TEAM_COUNT)
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rooms-modal-title"
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-5 my-auto">
        <div className="flex items-center justify-between border-b border-[#243044] pb-3">
          <h2 id="rooms-modal-title" className="text-lg font-display font-bold text-white">
            Salas Multijugador
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de salas"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 ${focusRing}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-[#090D16] border border-[#243044] rounded-lg p-3.5 flex items-center justify-between gap-2">
          <div>
            <span className="text-xs text-slate-300 block">Sala actual</span>
            <div className="flex items-center gap-2 mt-0.5">
              {room.isGlobal ? (
                <Globe className="w-4 h-4 text-cyan-400" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4 text-amber-400" aria-hidden="true" />
              )}
              <span className="font-mono font-bold text-base text-white">
                {room.roomCode}
              </span>
              <span className="text-xs text-slate-300">
                · {room.participants.length} jugadores
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className={`min-h-[44px] px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white rounded-lg flex items-center gap-1.5 ${focusRing}`}
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copiado' : 'Copiar código'}
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-semibold">Equipos para nueva sala privada</span>
            <span className="font-mono text-cyan-300">{createTeamCount}×5</span>
          </div>
          <div className="grid grid-cols-5 gap-1 p-1 bg-[#090D16] border border-[#243044] rounded-lg">
            {[2, 3, 4, 5, 6].map((cnt) => (
              <button
                key={cnt}
                type="button"
                aria-pressed={createTeamCount === cnt}
                onClick={() => setCreateTeamCount(cnt)}
                className={`min-h-[38px] rounded-md text-xs font-mono font-bold transition-colors ${focusRing} ${
                  createTeamCount === cnt
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {cnt} eq
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onJoinRoom('GLOBAL');
              onClose();
            }}
            className={`min-h-[44px] px-4 py-2.5 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 ${focusRing} ${
              room.isGlobal
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-[#090D16] border-[#243044] text-slate-100 hover:border-slate-500'
            }`}
          >
            <Globe className="w-4 h-4" aria-hidden="true" />
            Ir a Sala Global
          </button>

          <button
            type="button"
            onClick={() => {
              onCreatePrivateRoom(createTeamCount);
              onClose();
            }}
            className={`min-h-[44px] px-4 py-2.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 ${focusRing}`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Crear Sala Privada
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim().length >= 3) {
              onJoinRoom(joinCode.trim().toUpperCase());
              setJoinCode('');
              onClose();
            }
          }}
          className="flex items-center gap-2"
        >
          <label htmlFor="private-room-code" className="sr-only">
            Código de sala privada
          </label>
          <input
            id="private-room-code"
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            maxLength={12}
            placeholder="Código de sala privada (ej. EVO492)"
            className={`min-h-[44px] flex-1 min-w-0 bg-[#090D16] border border-[#2E3C54] focus:border-cyan-400 rounded-lg px-3 py-2 text-sm font-mono uppercase text-white outline-none ${focusRing}`}
          />
          <button
            type="submit"
            className={`min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold rounded-lg ${focusRing}`}
          >
            Unirse
          </button>
        </form>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-cyan-400" aria-hidden="true" />
            Jugadores conectados en {room.roomCode}
          </span>
          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {room.participants.map((p) => (
              <div
                key={p.clientId}
                className="flex items-center justify-between bg-[#090D16] border border-[#243044] rounded-lg px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-white truncate">
                    {p.displayName}
                  </span>
                  <span className="text-slate-300">
                    {p.isGuest ? 'Invitado' : 'Google'}
                    {p.isHost ? ' · Anfitrión' : ''}
                  </span>
                </div>
                <span className="font-mono font-semibold tabular-nums text-amber-300 shrink-0">
                  {p.credits.toLocaleString()} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
