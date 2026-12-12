import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CredentialResponse } from '@react-oauth/google';
import AuthPanel, { type AuthIntent } from '../components/AuthPanel';
import AuthDialog from '../components/landing/AuthDialog';
import MarkerHeading from '../components/landing/MarkerHeading';
import MatchWall from '../components/landing/MatchWall';
import { useAppContext } from '../context/AppContext';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { PASSKEY_TRIED_STATE } from '../utils/passkeyDevice';
import { safeRedirect } from '../utils/safeRedirect';

/** Titular de la página de acceso, junto a la tarjeta (solo en pantallas anchas). */
const PITCH = { text: 'Tu porra', marked: 'te está esperando.' };
const PITCH_POINTS = [
  'Gratis, sin planes de pago.',
  'Sin instalar nada: va en el navegador del móvil.',
  'Resultados, puntos y clasificación al día, solos.',
];

interface LoginProps {
  /** /login (entrar) o /registro (crear la cuenta). */
  intent?: AuthIntent;
  /** Abierta encima de una página pública (ver authOverlay.ts): en una ventana, sin muro propio. */
  overlay?: boolean;
}

/**
 * /login y /registro: la misma puerta para entrar o crear la cuenta (Google, Apple, email con
 * contraseña y llave de acceso). Con email, «Continuar» entra si la cuenta existe y, si no, la crea.
 * Tras entrar se va a la invitación pendiente, al destino de `?redirect=` o al inicio.
 */
export default function Login({ intent = 'login', overlay = false }: LoginProps) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirectTo = safeRedirect(params.get('redirect'));
  const { isAuthenticated, userName } = useAppContext();
  const signedIn = isAuthenticated && Boolean(userName);
  const signInOptions = { redirectTo };
  const googleSignIn = useGoogleSignIn(signInOptions);
  const appleSignIn = useAppleSignIn(signInOptions);
  // Si ya se pidió al tocar «Iniciar sesión» y la cerraron, no se vuelve a abrir sola.
  const location = useLocation();
  const passkeyTried = Boolean(
    (location.state as Record<string, unknown> | null)?.[PASSKEY_TRIED_STATE],
  );
  usePasskeyAutoSignIn(!signedIn && !passkeyTried, undefined, signInOptions);

  if (signedIn) {
    // Con la sesión puesta (también tras entrar aquí) se sigue a la invitación pendiente, al
    // destino pedido o al inicio; `replace` para que «atrás» no vuelva a esta pantalla.
    const pendingCode = localStorage.getItem('pendingJoinCode');
    const target = pendingCode ? `/join/${encodeURIComponent(pendingCode)}` : (redirectTo ?? '/');
    return <Navigate to={target} replace />;
  }

  const card = (
    <section className="fam-card auth-card" aria-labelledby="auth-title">
      <h1 id="auth-title" className="fam-card__title">
        Entra en PorrApp
      </h1>
      <p className="fam-card__sub">Si es tu primera vez, se crea tu cuenta.</p>
      <AuthPanel
        family
        unified
        hideHeading
        intent={intent}
        onGoogleSuccess={(response: CredentialResponse) => void googleSignIn(response)}
        onApple={async () => void (await appleSignIn())}
        signInOptions={signInOptions}
        shape="rectangular"
      />
    </section>
  );

  if (overlay)
    return (
      <AuthDialog
        labelledBy="auth-title"
        onClose={() => {
          // Se abrió desde la página de debajo: atrás la deja como estaba (scroll incluido).
          if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
          else navigate('/', { replace: true });
        }}
      >
        {card}
      </AuthDialog>
    );

  return (
    <div className="landing-page fam">
      {/* La misma banda de partidos que la portada, por detrás de la tarjeta. */}
      <div className="fam-hero landing-muro landing-muro--auth">
        <MatchWall />
        <div className="auth-split">
          <div className="auth-split__pitch">
            <MarkerHeading onLoad text={PITCH.text} marked={PITCH.marked} className="fam-h1" />
            <ul className="auth-split__points">
              {PITCH_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <Link to="/demo" className="fam-btn fam-btn--lg">
              Probar la demo sin registrarte
            </Link>
          </div>
          <div className="fam-auth">
            {card}
            <Link to="/demo" className="fam-btn fam-auth__demo">
              Probar la demo sin registrarte
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
