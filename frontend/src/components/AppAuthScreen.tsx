import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, Mail } from 'lucide-react';
import {
  GoogleLogin,
  GoogleOAuthProvider,
  useGoogleOneTapLogin,
  type CredentialResponse,
} from '@react-oauth/google';
import AppleSignInButton from './AppleSignInButton';
import EmailSignInForm, { type Step } from './EmailSignInForm';
import { GoogleLogo } from './SocialSignInButtons';
import { googleClientId } from '../utils/googleClientId';
import {
  useAppleSignIn,
  useGoogleSignIn,
  usePasskeySignIn,
  type EmailSignInMode,
  type SignInOptions,
} from '../hooks/useGoogleSignIn';
import { appleSignInEnabled } from '../utils/appleSignIn';
import { passkeysSupported } from '../utils/webauthn';
import type { AuthIntent } from './AuthPanel';

interface AppAuthScreenProps {
  /** Con qué se abre el formulario de email: entrar o crear la cuenta. */
  intent?: AuthIntent;
  signInOptions?: SignInOptions;
}

const GOOGLE_MAX_WIDTH = 400;

/**
 * Acceso de la app de Google Play, con la pared de papel y los titulares de cartel de la portada,
 * pero sin su cabecera ni su pie. Un solo «Continuar con…» para entrar o crear la cuenta; el email
 * se abre en su propia hoja. Al abrirse, Chrome ofrece la cuenta de Google del móvil en su hoja
 * inferior (One Tap con FedCM).
 */
export default function AppAuthScreen({
  intent = 'login',
  signInOptions = {},
}: AppAuthScreenProps) {
  const [view, setView] = useState<'start' | 'email'>('start');
  const [mode, setMode] = useState<EmailSignInMode>(intent === 'signup' ? 'register' : 'login');
  const [step, setStep] = useState<Step>('form');
  const [error, setError] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const googleSignIn = useGoogleSignIn(signInOptions);
  const appleSignIn = useAppleSignIn(signInOptions);
  const passkeySignIn = usePasskeySignIn(signInOptions);
  const withApple = appleSignInEnabled();
  const withPasskeys = passkeysSupported();

  const onGoogle = (response: CredentialResponse) => {
    setError('');
    void googleSignIn(response);
  };
  const onGoogleError = () => setError('No se ha podido entrar con Google. Vuelve a intentarlo.');

  const signInWithPasskey = async () => {
    setPasskeyBusy(true);
    await passkeySignIn();
    setPasskeyBusy(false);
  };

  return (
    <div className="landing-page fam app-auth">
      <p className="app-auth__brand fam-brand">
        <span>PorrApp</span>
      </p>

      {view === 'start' ? (
        <>
          <div className="app-auth__start">
            <div className="app-auth__intro">
              <h1 className="app-auth__title fam-h1">Tus ligas.</h1>
              <p className="app-auth__sports">Fútbol, póker, UFC, Fórmula 1, tenis y más.</p>
            </div>

            <div className="app-auth__actions">
              <GoogleOAuthProvider clientId={googleClientId}>
                <GoogleOneTap onSuccess={onGoogle} />
                <GoogleButton onSuccess={onGoogle} onError={onGoogleError} />
              </GoogleOAuthProvider>
              {withApple && (
                <AppleSignInButton
                  onClick={async () => void (await appleSignIn())}
                  shape="rectangular"
                />
              )}
              <button
                type="button"
                className="fam-btn fam-btn--lg fam-btn--block"
                onClick={() => {
                  setError('');
                  setView('email');
                }}
              >
                <Mail size={20} aria-hidden="true" />
                Continuar con email
              </button>
              {error && (
                <p role="alert" className="app-auth__error">
                  {error}
                </p>
              )}
              {withPasskeys && (
                <button
                  type="button"
                  className="fam-textlink app-auth__passkey"
                  disabled={passkeyBusy}
                  onClick={() => void signInWithPasskey()}
                >
                  <KeyRound size={18} aria-hidden="true" />
                  {passkeyBusy ? 'Comprobando…' : 'Entrar con huella'}
                </button>
              )}
            </div>
          </div>
          {/* Al pie, como en las apps nativas: no compite con los botones. */}
          <LegalNote />
        </>
      ) : (
        <>
          <div className="app-auth__email">
            <button
              type="button"
              className="app-auth__back"
              aria-label="Volver"
              onClick={() => {
                setStep('form');
                setView('start');
              }}
            >
              <ArrowLeft size={24} aria-hidden="true" />
            </button>
            <h1 className="fam-h2">
              {mode === 'register' ? 'Crea tu cuenta' : 'Entra con tu email'}
            </h1>
            <section className="fam-card" aria-label="Acceso con email">
              {step === 'form' && (
                <div className="app-auth__tabs" role="tablist" aria-label="Entrar o crear cuenta">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'login'}
                    className="app-auth__tab"
                    onClick={() => setMode('login')}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'register'}
                    className="app-auth__tab"
                    onClick={() => setMode('register')}
                  >
                    Crear cuenta
                  </button>
                </div>
              )}
              <EmailSignInForm
                key={mode}
                mode={mode}
                signInOptions={signInOptions}
                onStepChange={setStep}
              />
            </section>
          </div>
          {/* Al pie, a la misma altura que en la primera pantalla. */}
          {step === 'form' && <LegalNote />}
        </>
      )}
    </div>
  );
}

/** Hoja inferior de Chrome con la cuenta de Google del móvil («Continuar como …»). */
function GoogleOneTap({ onSuccess }: { onSuccess: (response: CredentialResponse) => void }) {
  useGoogleOneTapLogin({
    onSuccess,
    use_fedcm_for_prompt: true,
    cancel_on_tap_outside: true,
  });
  return null;
}

/**
 * «Continuar con Google» con la cara de los botones de la familia. El de Google es un iframe que
 * no se puede pintar: va encima casi transparente y recibe el toque, como en el acceso de la web.
 * Su ancho es fijo en píxeles, así que se mide la columna para dárselo.
 */
function GoogleButton({
  onSuccess,
  onError,
}: {
  onSuccess: (response: CredentialResponse) => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.floor(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="fam-google">
      <span
        className="fam-btn fam-btn--ink fam-btn--lg fam-btn--block fam-google__face"
        aria-hidden="true"
      >
        <span className="app-auth__g">
          <GoogleLogo />
        </span>
        Continuar con Google
      </span>
      <div className="fam-google__hit">
        {width > 0 && (
          <GoogleLogin
            use_fedcm_for_button
            onSuccess={onSuccess}
            onError={onError}
            theme="outline"
            size="large"
            shape="rectangular"
            text="continue_with"
            width={String(Math.min(GOOGLE_MAX_WIDTH, width))}
          />
        )}
      </div>
    </div>
  );
}

function LegalNote() {
  return (
    <p className="fam-legal">
      Al continuar aceptas el <Link to="/aviso-legal">aviso legal</Link> y la{' '}
      <Link to="/privacidad">política de privacidad</Link>.
    </p>
  );
}
