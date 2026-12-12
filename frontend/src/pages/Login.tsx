import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CredentialResponse } from '@react-oauth/google';
import AuthPanel, { type AuthIntent } from '../components/AuthPanel';
import AppAuthScreen from '../components/AppAuthScreen';
import AuthDialog from '../components/landing/AuthDialog';
import MarkerHeading from '../components/landing/MarkerHeading';
import MatchWall from '../components/landing/MatchWall';
import { isAndroidApp } from '../services/androidApp';
import { useAppContext } from '../context/AppContext';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { safeRedirect } from '../utils/safeRedirect';

const TITLE: Record<AuthIntent, string> = { login: 'Inicia sesión', signup: 'Crea tu cuenta' };
/** Titular de la página de acceso, junto a la tarjeta (solo en pantallas anchas). */
const PITCH: Record<AuthIntent, { text: string; marked: string }> = {
  login: { text: 'Tu porra', marked: 'te está esperando.' },
  signup: { text: 'Monta la porra', marked: 'en un minuto.' },
};
const PITCH_POINTS = [
  'Gratis, sin planes de pago.',
  'Sin instalar nada: va en el navegador del móvil.',
  'Resultados, puntos y clasificación al día, solos.',
];

const SUBTITLE: Record<AuthIntent, string> = {
  login: 'Entra para ver tus ligas y hacer tus predicciones.',
  signup: 'Gratis. Crea la liga, pasa el enlace y a jugar.',
};

/** Ruta de la otra pantalla de acceso, conservando el destino (`?redirect=`). */
const AUTH_PATH: Record<AuthIntent, string> = { login: '/login', signup: '/registro' };

interface LoginProps {
  /** /login (entrar) o /registro (crear la cuenta). */
  intent?: AuthIntent;
  /** Abierta encima de una página pública (ver authOverlay.ts): en una ventana, sin muro propio. */
  overlay?: boolean;
}

/**
 * /login y /registro: páginas públicas de acceso (Google, Apple, email con contraseña y llave de
 * acceso). Tras entrar se va a la invitación pendiente, al destino de `?redirect=` o al inicio.
 */
export default function Login({ intent = 'login', overlay = false }: LoginProps) {
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const [params] = useSearchParams();
  const redirectTo = safeRedirect(params.get('redirect'));
  const { isAuthenticated, userName } = useAppContext();
  const signedIn = isAuthenticated && Boolean(userName);
  const signInOptions = { redirectTo };
  const googleSignIn = useGoogleSignIn(signInOptions);
  const appleSignIn = useAppleSignIn(signInOptions);
  usePasskeyAutoSignIn(!signedIn, undefined, signInOptions);

  if (signedIn) {
    // Con la sesión puesta (también tras entrar aquí) se sigue a la invitación pendiente, al
    // destino pedido o al inicio; `replace` para que «atrás» no vuelva a esta pantalla.
    const pendingCode = localStorage.getItem('pendingJoinCode');
    const target = pendingCode ? `/join/${encodeURIComponent(pendingCode)}` : (redirectTo ?? '/');
    return <Navigate to={target} replace />;
  }

  // En la app de Google Play, el acceso propio de la app en vez de la tarjeta de la web.
  if (isAndroidApp()) return <AppAuthScreen intent={intent} signInOptions={signInOptions} />;

  const card = (
    <section className="fam-card auth-card" aria-labelledby="auth-title">
      <h1 id="auth-title" className="fam-card__title">
        {TITLE[intent]}
      </h1>
      <p className="fam-card__sub">{SUBTITLE[intent]}</p>
      <AuthPanel
        key={intent}
        family
        hideHeading
        intent={intent}
        // Entre entrar y crear la cuenta se cambia sin cerrar la ventana: se conserva la página de debajo.
        onIntentChange={(next) => navigate(AUTH_PATH[next] + search, { replace: true, state })}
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
            <MarkerHeading
              onLoad
              text={PITCH[intent].text}
              marked={PITCH[intent].marked}
              className="fam-h1"
            />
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
