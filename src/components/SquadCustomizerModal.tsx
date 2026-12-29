import React, { useState } from 'react';
import { RotateCcw, Shield, X } from 'lucide-react';
import {
  AmmoType,
  ROLE_LABELS,
  SQUAD_COLOR_PALETTE,
  SQUAD_ROLE_PATTERN,
  SquadCustomProfile,
  SquadMeta,
  SquadSlotLoadout,
  WEAPON_CATALOG,
  WeaponId,
} from '../../shared/types.ts';

interface SquadCustomizerModalProps {
  open: boolean;
  squadsMeta: SquadMeta[];
  squadProfiles: SquadCustomProfile[];
  canEdit: boolean;
  onSaveProfile: (profile: SquadCustomProfile) => void;
  onResetAll: () => void;
  onClose: () => void;
}

const ALL_WEAPONS = Object.values(WEAPON_CATALOG);
const AMMO_OPTIONS: { id: AmmoType; label: string }[] = [
  { id: 'fmj', label: 'FMJ' },
  { id: 'ap', label: 'AP' },
  { id: 'jhp', label: 'JHP' },
];

export const SquadCustomizerModal: React.FC<SquadCustomizerModalProps> = ({
  open,
  squadsMeta,
  squadProfiles,
  canEdit,
  onSaveProfile,
  onResetAll,
  onClose,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const activeSq = squadsMeta[selectedIdx] ?? squadsMeta[0];
  const existingProfile = squadProfiles.find((p) => p.index === selectedIdx);

  const [name, setName] = useState(existingProfile?.name ?? activeSq?.name ?? '');
  const [color, setColor] = useState(existingProfile?.color ?? activeSq?.color ?? SQUAD_COLOR_PALETTE[0].color);
  const [slots, setSlots] = useState<SquadSlotLoadout[]>(
    Array.from({ length: 5 }, (_, i) => existingProfile?.slots?.[i] ?? {})
  );

  if (!open) return null;

  const selectSquad = (idx: number) => {
    setSelectedIdx(idx);
    const sq = squadsMeta[idx] ?? squadsMeta[0];
    const pr = squadProfiles.find((p) => p.index === idx);
    setName(pr?.name ?? sq?.name ?? '');
    setColor(pr?.color ?? sq?.color ?? SQUAD_COLOR_PALETTE[0].color);
    setSlots(Array.from({ length: 5 }, (_, i) => pr?.slots?.[i] ?? {}));
  };

  const updateSlot = (slotIdx: number, patch: Partial<SquadSlotLoadout>) => {
    setSlots((prev) => prev.map((sl, i) => (i === slotIdx ? { ...sl, ...patch } : sl)));
  };

  const handleSave = () => {
    const palette = SQUAD_COLOR_PALETTE.find((c) => c.color.toLowerCase() === color.toLowerCase());
    onSaveProfile({
      index: selectedIdx,
      name: name.trim().slice(0, 18) || undefined,
      color: palette?.color,
      accent: palette?.accent,
      slots,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Personalizador de Escuadrones"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#243044] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-cyan-400" aria-hidden="true" />
            <div>
              <h2 className="font-display font-bold text-lg text-white leading-none">
                Personalizar Escuadrones
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Nombre · Color táctico · Armamento y munición por operador
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar personalizador"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#090D16] border border-[#243044] text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Elegir escuadrón">
            {squadsMeta.map((sq) => {
              const active = sq.index === selectedIdx;
              return (
                <button
                  key={sq.index}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectSquad(sq.index)}
                  className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold flex items-center gap-2 whitespace-nowrap ${
                    active
                      ? 'bg-slate-800 border-cyan-400 text-white'
                      : 'bg-[#090D16] border-[#243044] text-slate-300 hover:text-white'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: sq.color }} />
                  {sq.name}
                </button>
              );
            })}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-300">Nombre del Escuadrón (máx. 18)</span>
              <input
                type="text"
                maxLength={18}
                disabled={!canEdit}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-[44px] w-full bg-[#090D16] border border-[#243044] focus:border-cyan-400 rounded-lg px-3 text-sm text-white outline-none disabled:opacity-50"
                placeholder="Ej. Escuadrón Delta"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-300 block">Paleta de Color</span>
              <div className="grid grid-cols-4 gap-2">
                {SQUAD_COLOR_PALETTE.map((opt) => {
                  const selected = color.toLowerCase() === opt.color.toLowerCase();
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canEdit}
                      aria-label={`Color ${opt.label}`}
                      aria-pressed={selected}
                      onClick={() => setColor(opt.color)}
                      className={`min-h-[40px] rounded-lg border flex items-center justify-center gap-1.5 text-[11px] font-medium ${
                        selected
                          ? 'border-white bg-slate-800 text-white'
                          : 'border-[#243044] bg-[#090D16] text-slate-300'
                      }`}
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: opt.color }} />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#243044] pt-4">
            <div className="text-xs font-semibold text-slate-300">
              Loadout por Operador (vacío = asignación automática)
            </div>
            {SQUAD_ROLE_PATTERN.map((role, slotIdx) => {
              const slotVal = slots[slotIdx] ?? {};
              return (
                <div
                  key={slotIdx}
                  className="bg-[#090D16] border border-[#243044] rounded-xl p-3 grid grid-cols-1 sm:grid-cols-[120px_1fr_110px] gap-2.5 items-center"
                >
                  <div className="text-xs font-mono text-slate-200">
                    #{slotIdx + 1} · {ROLE_LABELS[role].name}
                  </div>
                  <select
                    disabled={!canEdit}
                    aria-label={`Arma operador ${slotIdx + 1}`}
                    value={slotVal.weaponId ?? ''}
                    onChange={(e) =>
                      updateSlot(slotIdx, {
                        weaponId: e.target.value ? (e.target.value as WeaponId) : undefined,
                      })
                    }
                    className="min-h-[40px] bg-[#0F1420] border border-[#243044] rounded-lg px-2.5 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  >
                    <option value="">Automática</option>
                    {ALL_WEAPONS.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.shortName} · {w.name}
                      </option>
                    ))}
                  </select>
                  <select
                    disabled={!canEdit}
                    aria-label={`Munición operador ${slotIdx + 1}`}
                    value={slotVal.ammoType ?? ''}
                    onChange={(e) =>
                      updateSlot(slotIdx, {
                        ammoType: e.target.value ? (e.target.value as AmmoType) : undefined,
                      })
                    }
                    className="min-h-[40px] bg-[#0F1420] border border-[#243044] rounded-lg px-2.5 text-xs font-mono text-slate-100 outline-none focus:border-cyan-400"
                  >
                    <option value="">Auto</option>
                    {AMMO_OPTIONS.map((am) => (
                      <option key={am.id} value={am.id}>
                        {am.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-4 border-t border-[#243044] bg-[#090D16] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!canEdit}
            onClick={onResetAll}
            className="min-h-[44px] px-3.5 rounded-lg border border-[#243044] hover:border-rose-400 text-xs font-semibold text-rose-300 flex items-center gap-1.5 disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
            Restaurar todo
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-lg border border-[#243044] text-xs font-semibold text-slate-200 hover:text-white"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={handleSave}
              className="min-h-[44px] px-5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-display font-bold text-sm disabled:opacity-40"
            >
              Guardar escuadrón
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
