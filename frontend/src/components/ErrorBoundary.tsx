import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, Trash2 } from 'lucide-react';
import { reportClientError } from '../services/errorReporting';
import { hideSplash } from '../services/splash';
import { hasDrafts } from '../utils/drafts';

interface ErrorBoundaryProps {
  children?: ReactNode;
  /** Dirección de la pantalla: al cambiar, se vuelve a intentar. Con ella el aviso va dentro de la maqueta. */
  screen?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  /** Se ha pulsado «Limpiar» habiendo borradores: falta confirmarlo. */
  confirmingReset: boolean;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      confirmingReset: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary capturó un error no controlado:', error, errorInfo);
    reportClientError('render', error, errorInfo.componentStack ?? undefined);
    // El aviso de error no puede quedar tapado por la pantalla de arranque.
    hideSplash();
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.hasError && previous.screen !== this.props.screen) {
      this.setState({ hasError: false, error: null, confirmingReset: false });
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.href = '/';
  };

  handleResetStorage = () => {
    // El diálogo de la app puede no estar en pie tras el fallo: se confirma en el propio botón.
    if (!this.state.confirmingReset && hasDrafts()) {
      this.setState({ confirmingReset: true });
      return;
    }
    try {
      localStorage.clear();
      sessionStorage.clear();
      window.location.href = '/';
    } catch {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className={`${this.props.screen === undefined ? 'min-h-screen bg-slate-900 text-slate-100 ' : ''}flex flex-col items-center justify-center p-4`}
        >
          <div className="paper-panel album-sheet w-full max-w-md p-6 text-center space-y-6">
            <div className="w-16 h-16 mx-auto flex items-center justify-center marker-ink">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h1 className="poster-title text-xl">Esta pantalla ha fallado</h1>
              <p className="text-sm text-muted leading-relaxed">
                Ha ocurrido un problema inesperado en la aplicación. Puedes intentar recargar la
                página o volver a la pantalla de inicio.
              </p>
            </div>

            {import.meta.env.DEV && this.state.error && (
              <div className="text-left bg-slate-950/60 border border-slate-800 rounded-lg p-3 text-xs text-rose-300 font-mono break-all max-h-28 overflow-y-auto">
                {this.state.error.message || 'Error desconocido'}
              </div>
            )}

            <div className="space-y-2 pt-2">
              <button
                onClick={this.handleReload}
                className="glass-btn primary-btn w-full flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Recargar página
              </button>

              <button
                onClick={this.handleGoHome}
                className="glass-btn w-full flex items-center justify-center gap-2"
              >
                <Home className="w-4 h-4" />
                Volver al inicio
              </button>

              <button
                onClick={this.handleResetStorage}
                className="w-full min-h-11 py-2 px-3 text-xs text-muted transition flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {this.state.confirmingReset
                  ? 'Se borrarán tus borradores sin enviar. Pulsa otra vez para confirmar'
                  : 'Limpiar datos locales y reiniciar'}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
