import { ToastBar, Toaster, type ToastType } from 'react-hot-toast';
import { CircleAlert, CircleCheck, Info, LoaderCircle, type LucideIcon } from 'lucide-react';

const ICONS: Record<ToastType, LucideIcon> = {
  success: CircleCheck,
  error: CircleAlert,
  loading: LoaderCircle,
  blank: Info,
  custom: Info,
};

/**
 * Avisos flotantes de la app: tarjetas con el mismo borde y esquinas que el resto, un icono en un
 * círculo del color del tipo y abajo, encima de la barra de navegación del móvil, para no tapar la
 * cabecera (ver `--toast-offset` en notifications.css).
 */
export default function AppToaster() {
  return (
    <Toaster
      position="bottom-center"
      gutter={8}
      containerStyle={{ bottom: 'var(--toast-offset)', left: 12, right: 12 }}
      toastOptions={{
        className: 'app-toast',
        // ToastBar pone sus estilos en línea: solo así se sustituyen.
        style: {
          background: 'var(--surface-raised)',
          color: 'var(--text-main)',
          border: '1px solid var(--border-color)',
          borderRadius: '16px',
          padding: '10px 14px 10px 10px',
          maxWidth: 'min(420px, 100%)',
          boxShadow: 'var(--toast-shadow)',
          fontFamily: "'Inter', sans-serif",
          fontSize: '0.9rem',
          lineHeight: 1.4,
        },
      }}
    >
      {(t) => (
        <ToastBar toast={t}>
          {({ message }) => {
            const Icon = ICONS[t.type];
            return (
              <>
                <span className={`app-toast-icon is-${t.type}`} aria-hidden="true">
                  {typeof t.icon === 'string' ? t.icon : <Icon size={18} strokeWidth={2.2} />}
                </span>
                {message}
              </>
            );
          }}
        </ToastBar>
      )}
    </Toaster>
  );
}
