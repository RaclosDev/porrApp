import type { TouchEvent } from 'react';
import toast, { ToastBar, Toaster, type ToastType } from 'react-hot-toast';
import { CircleAlert, CircleCheck, Info, LoaderCircle, type LucideIcon } from 'lucide-react';

const ICONS: Record<ToastType, LucideIcon> = {
  success: CircleCheck,
  error: CircleAlert,
  loading: LoaderCircle,
  blank: Info,
  custom: Info,
};

/**
 * Tocar un aviso con el dedo lo cierra. Sin esto, el navegador lo cuenta como un ratón que se queda encima y
 * el aviso no se va hasta tocar en otro sitio.
 */
function closeOnTouch(event: TouchEvent, id: string) {
  if ((event.target as Element).closest('button,a')) return;
  event.preventDefault();
  toast.dismiss(id);
}

/**
 * Avisos flotantes de la app: una tarjeta plana con borde fino y sombra suave, el icono del color
 * del tipo y abajo, encima de la barra de navegación del móvil, para no tapar la
 * cabecera (ver `--toast-offset` en notifications.css).
 */
export default function AppToaster() {
  return (
    <Toaster
      position="bottom-center"
      gutter={8}
      containerStyle={{
        top: 'calc(env(safe-area-inset-top, 0px) + 5px)',
        bottom: 'var(--toast-offset)',
        left: 12,
        right: 12,
        zIndex: 100003,
      }}
      toastOptions={{
        className: 'app-toast',
        // ToastBar pone sus estilos en línea: solo así se sustituyen.
        style: {
          background: 'var(--surface-raised)',
          color: 'var(--text-main)',
          border: '1px solid var(--border-color)',
          borderRadius: '12px',
          padding: '12px 16px',
          maxWidth: 'min(400px, 100%)',
          boxShadow: 'var(--toast-shadow)',
          fontFamily: "'Inter', sans-serif",
          fontSize: '14px',
          fontWeight: 500,
          lineHeight: 1.45,
        },
      }}
    >
      {(t) => (
        // Al irse sigue un segundo en la página, ya invisible: que no se quede con los toques.
        <div
          style={t.visible ? undefined : { pointerEvents: 'none' }}
          onTouchEnd={(event) => closeOnTouch(event, t.id)}
        >
          <ToastBar toast={t}>
            {({ message }) => {
              const Icon = ICONS[t.type];
              return (
                <>
                  <span className={`app-toast-icon is-${t.type}`} aria-hidden="true">
                    {typeof t.icon === 'string' ? t.icon : <Icon size={18} strokeWidth={2} />}
                  </span>
                  {message}
                </>
              );
            }}
          </ToastBar>
        </div>
      )}
    </Toaster>
  );
}
