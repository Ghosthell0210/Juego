import React, { useState } from 'react';
import { LogIn, UserCheck } from 'lucide-react';

interface AuthModalProps {
  open: boolean;
  onGoogleLogin: () => Promise<void>;
  onGuestLogin: (nickname: string) => void;
  loading: boolean;
  error: string | null;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  onGoogleLogin,
  onGuestLogin,
  loading,
  error,
}) => {
  const [nickname, setNickname] = useState('');

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 bg-[#06080D]/95 flex items-center justify-center p-4"
    >
      <div className="bg-[#0F1420] border border-[#243044] rounded-xl max-w-md w-full p-6 space-y-5">
        <div className="space-y-1.5">
          <h1 id="auth-modal-title" className="text-2xl font-display font-bold text-white">
            EvoRace Bet
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Observa 3 escuadrones tácticos de Fuerzas Especiales evolucionar a 60 Hz y apuesta créditos virtuales en tiempo real con tus amigos.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="bg-rose-500/15 border border-rose-400/50 rounded-lg px-3.5 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={onGoogleLogin}
          disabled={loading}
          className={`min-h-[48px] w-full py-2.5 px-4 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 font-bold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors ${focusRing}`}
        >
          <LogIn className="w-4 h-4" aria-hidden="true" />
          {loading ? 'Conectando...' : 'Entrar con Google (Historial persistente)'}
        </button>

        <div className="flex items-center gap-3">
          <div className="h-px flex-1 bg-[#243044]" />
          <span className="text-xs text-slate-300">o entra rápido</span>
          <div className="h-px flex-1 bg-[#243044]" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onGuestLogin(nickname);
          }}
          className="space-y-2.5"
        >
          <label htmlFor="guest-nickname" className="sr-only">
            Apodo de invitado
          </label>
          <input
            id="guest-nickname"
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={24}
            placeholder="Apodo de invitado (ej. ViperOps)"
            className={`min-h-[44px] w-full bg-[#090D16] border border-[#2E3C54] focus:border-cyan-400 rounded-lg px-3.5 py-2.5 text-sm text-white outline-none ${focusRing}`}
          />
          <button
            type="submit"
            className={`min-h-[48px] w-full py-2.5 px-4 bg-[#090D16] hover:bg-slate-800 border border-[#2E3C54] text-slate-100 font-semibold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors ${focusRing}`}
          >
            <UserCheck className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Entrar como Invitado (1,000 pts de sesión)
          </button>
        </form>
      </div>
    </div>
  );
};
