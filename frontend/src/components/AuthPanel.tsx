import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import type { CredentialResponse } from '@react-oauth/google';
import SocialSignInButtons from './SocialSignInButtons';
import EmailSignInForm, { type Step } from './EmailSignInForm';
import { type EmailSignInMode, type SignInOptions } from '../hooks/useGoogleSignIn';
import { useConditionalPasskey, usePasskeyButton } from '../hooks/usePasskeyAutoSignIn';
import { appleSignInEnabled } from '../utils/appleSignIn';
import { passkeyButtonLabel, passkeysSupported } from '../utils/webauthn';
import { deviceHasPasskey } from '../utils/passkeyPrompt';
import { useSlideDirection } from '../hooks/useSlideDirection';

export type AuthIntent = 'signup' | 'login';

interface AuthPanelProps {
  /** Con qué se abre: crear cuenta (desde «Crear mi liga», invitaciones) o entrar. */
  intent: AuthIntent;
  /** Id del título, para el `aria-labelledby` del diálogo. */
  titleId?: string;
  /** Sin título ni entradilla propios (la pantalla ya tiene los suyos). */
  hideHeading?: boolean;
  /** Entradilla en lugar de la de por defecto. */
  lede?: ReactNode;
  /** Mostrar los botones de Google y Apple (en el diálogo, solo al abrirse: cargan sus SDK). */
  showSocial?: boolean;
  onGoogleSuccess: (response: CredentialResponse) => void | Promise<unknown>;
  onApple: () => Promise<unknown>;
  /** Adónde ir al entrar con email o llave (Google y Apple los gestiona quien los pasa). */
  signInOptions?: SignInOptions;
  /** Después de entrar con email, código o llave. */
  onSignedIn?: () => void | Promise<void>;
  /** Al pulsar los enlaces legales (por ejemplo, para cerrar el diálogo). */
  onLegalLinkClick?: () => void;
  shape?: 'pill' | 'rectangular';
  /** El panel está a la vista: solo entonces se ofrece la llave en el autocompletado. */
  active?: boolean;
  /** Cambiar entre crear cuenta y entrar (p. ej. ir de /login a /registro); si no, cambia aquí. */
  onIntentChange?: (intent: AuthIntent) => void;
  /**
   * Dentro de la tarjeta de acceso común (.fam-access, /login y /registro): sus piezas van sueltas
   * dentro de la tarjeta, en el orden común, y con sus clases.
   */
  family?: boolean;
  /**
   * Una sola puerta: «Continuar» entra o crea la cuenta según el email (ver EmailSignInForm), sin
   * el cambio entre entrar y crear cuenta, y el aviso legal en una línea.
   */
  unified?: boolean;
}

const linkButton =
  'bg-transparent border-0 p-0 text-inherit underline font-bold cursor-pointer min-h-11';

/**
 * Pantalla de acceso común (diálogo, «Mis ligas» e invitaciones): Google y Apple, «o con tu email»
 * y el formulario ya abierto, la llave de acceso al entrar y el cambio entre crear cuenta y entrar.
 */
export default function AuthPanel({
  intent,
  titleId,
  hideHeading = false,
  lede,
  showSocial = true,
  onGoogleSuccess,
  onApple,
  signInOptions = {},
  onSignedIn,
  onLegalLinkClick,
  shape = 'pill',
  active = true,
  onIntentChange,
  family = false,
  unified = false,
}: AuthPanelProps) {
  const [mode, setMode] = useState<EmailSignInMode>(intent === 'signup' ? 'register' : 'login');
  const [step, setStep] = useState<Step>('form');
  const [socialError, setSocialError] = useState('');
  // En la puerta única no hay «crear cuenta» aparte: se comporta como entrar (llave incluida).
  const registering = !unified && mode === 'register';
  // Entrar → crear cuenta avanza (entra por la derecha); volver, retrocede (T09).
  const slide = useSlideDirection(registering ? 1 : 0);
  const withApple = appleSignInEnabled();
  const withPasskeys = passkeysSupported();
  const providers = withApple ? 'Google, Apple o tu email' : 'Google o tu email';

  const passkeyVisible = active && withPasskeys && !registering && step === 'form';
  const stopPasskeyAutofill = useConditionalPasskey(
    passkeyVisible,
    () => void onSignedIn?.(),
    signInOptions,
  );
  const passkey = usePasskeyButton(passkeyVisible, signInOptions);
  // Si este dispositivo ya entró con una llave, su botón va el primero y destacado.
  const [passkeyFirst] = useState(deviceHasPasskey);

  // Sin nada que esperar antes: Safari solo abre Face ID si se pide en el mismo toque.
  const signInWithPasskey = async () => {
    if (await passkey.signIn()) await onSignedIn?.();
  };

  const passkeyButton = withPasskeys && !registering && (
    <button
      type="button"
      className={
        family
          ? 'fam-access__btn'
          : `glass-btn flex items-center justify-center gap-2 min-h-11 text-[0.875rem]${passkeyFirst ? ' primary-btn font-bold' : ''}`
      }
      aria-busy={passkey.busy}
      onClick={() => void signInWithPasskey()}
    >
      <KeyRound size={16} aria-hidden="true" />
      {passkey.busy ? 'Esperando a la llave… Toca para cancelar' : passkeyButtonLabel()}
    </button>
  );

  const defaultLede = registering
    ? `Gratis y en un minuto. Con ${providers}.`
    : `Con ${providers} para ver tus ligas y rellenar tu porra.`;

  // En el código o en «¿Has olvidado la contraseña?» solo queda ese paso a la vista.
  const focused = step !== 'form';

  const social = (
    <SocialSignInButtons
      onGoogleSuccess={(response) => {
        setSocialError('');
        void onGoogleSuccess(response);
      }}
      onGoogleError={(message) =>
        setSocialError(message ?? 'No se ha podido entrar con Google. Vuelve a intentarlo.')
      }
      onApple={async () => {
        setSocialError('');
        await onApple();
      }}
      shape={shape}
      family={family}
    />
  );

  const emailForm = (
    <EmailSignInForm
      mode={unified ? 'auto' : mode}
      signInOptions={signInOptions}
      onSignedIn={onSignedIn}
      passkeyAutofill={withPasskeys}
      onBeforeSubmit={stopPasskeyAutofill}
      onStepChange={setStep}
      family={family}
    />
  );

  if (family) {
    // Las piezas van sueltas: la tarjeta (.fam-access) las ordena y separa.
    return (
      <>
        {!focused && passkeyFirst && passkeyButton}
        {!focused && showSocial && (
          <>
            {social}
            {socialError && (
              <p role="alert" className="fam-access__error">
                {socialError}
              </p>
            )}
            <p className="fam-access__divider" aria-hidden="true">
              o con tu email
            </p>
          </>
        )}
        {emailForm}
        {!focused && (
          <>
            {!passkeyFirst && passkeyButton}
            <p className="fam-access__legal">
              Al continuar aceptas las{' '}
              <Link to="/aviso-legal" onClick={onLegalLinkClick}>
                condiciones de uso
              </Link>{' '}
              y la{' '}
              <Link to="/privacidad" onClick={onLegalLinkClick}>
                privacidad
              </Link>
              .
            </p>
          </>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4 w-full max-w-80 mx-auto">
      {!hideHeading && (
        <div className="flex flex-col gap-2 text-center">
          <h2 id={titleId} className="poster-title m-0 text-[1.75rem]">
            {registering ? 'Crea tu cuenta' : 'Inicia sesión'}
          </h2>
          {!focused && (
            <p className="m-0 text-[0.9375rem] text-muted leading-[1.45]">{lede ?? defaultLede}</p>
          )}
        </div>
      )}
      {hideHeading && lede && !focused && (
        <p className="m-0 text-[0.9375rem] leading-[1.45]">{lede}</p>
      )}

      {!focused && passkeyFirst && passkeyButton}

      {!focused && showSocial && (
        <>
          {social}
          {socialError && (
            <p role="alert" className="panel-in m-0 text-[0.8125rem] text-[#b91c1c] text-center">
              {socialError}
            </p>
          )}
          <div className="flex items-center gap-3 text-[0.8125rem] text-muted" aria-hidden="true">
            <span className="flex-1 border-t border-current opacity-40" />o con tu email
            <span className="flex-1 border-t border-current opacity-40" />
          </div>
        </>
      )}

      <div key={mode} className={slide}>
        {emailForm}
      </div>

      {!focused && (
        <>
          {!passkeyFirst && passkeyButton}
          {unified ? null : (
            <p className="m-0 text-center text-[0.875rem]">
              {registering ? '¿Ya tienes cuenta? ' : '¿No tienes cuenta? '}
              <button
                type="button"
                className={linkButton}
                onClick={() =>
                  onIntentChange
                    ? onIntentChange(registering ? 'login' : 'signup')
                    : setMode(registering ? 'login' : 'register')
                }
              >
                {registering ? 'Inicia sesión' : 'Crea una gratis'}
              </button>
            </p>
          )}
          <p className="m-0 text-center text-[0.75rem] text-muted leading-[1.5]">
            {registering ? 'Al crear la cuenta aceptas el ' : 'Al continuar aceptas el '}
            <Link to="/aviso-legal" className="underline" onClick={onLegalLinkClick}>
              aviso legal
            </Link>{' '}
            y la{' '}
            <Link to="/privacidad" className="underline" onClick={onLegalLinkClick}>
              {unified ? 'privacidad' : 'política de privacidad'}
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}
