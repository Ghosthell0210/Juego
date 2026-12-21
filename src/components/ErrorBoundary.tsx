import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07090E] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111622] border border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-xl font-bold text-rose-400">Error de sesión o sincronización</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Ocurrió un problema inesperado al sincronizar los datos de la carrera. Puedes recargar la vista para reconectar.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-cyan-500 text-slate-950 font-semibold text-sm rounded-lg hover:bg-cyan-400 transition-colors"
            >
              Reconectar ahora
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
