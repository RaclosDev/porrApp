import { useEffect, useState } from 'react';
import { loadAppleSdk } from '../utils/appleSignIn';
import { AppleLogo } from './icons/PhoneLogos';

interface AppleSignInButtonProps {
  onClick: () => Promise<unknown> | void;
  shape?: 'pill' | 'rectangular';
  /** Dentro de la tarjeta de acceso común: botón de la tarjeta con «Continuar con Apple». */
  family?: boolean;
}

/**
 * Botón de Apple con su estilo (fondo negro, logo y texto en blanco), al lado del de Google y con
 * su mismo texto corto. Se nombra «Iniciar sesión con Apple» para los lectores de pantalla. El SDK se descarga al pintarse para que el clic abra la ventana sin esperas: si se
 * cargara al pulsar, el navegador bloquearía la ventana emergente.
 */
export default function AppleSignInButton({
  onClick,
  shape = 'pill',
  family = false,
}: AppleSignInButtonProps) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadAppleSdk().catch(() => {
      // Si no carga ahora, se reintenta al pulsar.
    });
  }, []);

  const handleClick = async () => {
    setBusy(true);
    try {
      await onClick();
    } finally {
      setBusy(false);
    }
  };

  if (family)
    return (
      <button
        type="button"
        className="fam-access__btn"
        onClick={() => void handleClick()}
        disabled={busy}
      >
        <AppleLogo />
        Continuar con Apple
      </button>
    );

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      aria-label="Iniciar sesión con Apple"
      className={`flex w-full h-10 min-w-0 items-center justify-center gap-1.5 bg-black px-3 text-[0.875rem] font-medium text-white border-0 cursor-pointer disabled:opacity-70 ${
        shape === 'pill' ? 'rounded-full' : 'rounded-[4px]'
      }`}
      style={{
        fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
      }}
    >
      <AppleLogo />
      <span className="truncate">Iniciar sesión</span>
    </button>
  );
}
