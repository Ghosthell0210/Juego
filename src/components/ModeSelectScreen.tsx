import React from 'react';
import { Award, Shield, Zap } from 'lucide-react';
import { ArenaSubMode } from '../../shared/types.ts';

interface ModeSelectScreenProps {
  onSelectMode: (arenaSubMode: ArenaSubMode) => void;
}

export const ModeSelectScreen: React.FC<ModeSelectScreenProps> = ({ onSelectMode }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080D]/95 p-4 overflow-y-auto">
      <div className="max-w-3xl w-full bg-[#0F1420] border border-[#243044] rounded-2xl p-6 sm:p-8 shadow-2xl flex flex-col gap-6">
        <div className="text-center space-y-2">
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-white tracking-tight">
            Arena Táctica 3×5 · Selecciona el Submodo
          </h1>
          <p className="text-sm text-slate-400">
            Combates tácticos de 3 escuadrones con IA híbrida (A*, roles y neuroevolución), física ragdoll y destrucción del mapa.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Soldados Novatos */}
          <button
            type="button"
            onClick={() => onSelectMode('rookie')}
            className="group bg-[#090D16] hover:bg-[#131B2E] border border-[#243044] hover:border-emerald-400 rounded-xl p-6 text-left flex flex-col justify-between transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 shadow-lg"
          >
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform">
                <Shield className="w-6 h-6" />
              </div>
              <h2 className="font-display font-bold text-lg text-white">Combate Novatos (3×5)</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                3 escuadrones de Fuerzas Especiales (Asalto, Francotirador, Médico y CQB) que aprenden en tiempo real cobertura, flanqueo y combate.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-[#243044] flex items-center justify-between text-xs font-semibold text-emerald-400">
              <span>Evolución Natural</span>
              <span>Iniciar &rarr;</span>
            </div>
          </button>

          {/* Soldados Entrenamiento Turbo x50/x100 */}
          <button
            type="button"
            onClick={() => onSelectMode('training')}
            className="group bg-[#090D16] hover:bg-[#131B2E] border border-[#243044] hover:border-amber-400 rounded-xl p-6 text-left flex flex-col justify-between transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shadow-lg relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 bg-amber-400 text-slate-950 font-bold text-[10px] px-3 py-1 rounded-bl-lg tracking-wider uppercase">
              Turbo x100
            </div>
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform">
                <Zap className="w-6 h-6" />
              </div>
              <h2 className="font-display font-bold text-lg text-white">Entrenamiento Turbo</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Entrenamiento automático por lotes (ej. 109 rondas) a velocidad x100 con curva histórica de fitness e informe detallado por rol.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-[#243044] flex items-center justify-between text-xs font-semibold text-amber-400">
              <span>Entrenamiento Automático</span>
              <span>Configurar Lote &rarr;</span>
            </div>
          </button>
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-slate-400 pt-2 border-t border-[#243044]">
          <Award className="w-4 h-4 text-cyan-400" />
          <span>Visualización táctica 2D y modelado 3D realista con cámara de seguimiento</span>
        </div>
      </div>
    </div>
  );
};
