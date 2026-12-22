import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { CredentialResponse } from '@react-oauth/google';
import AuthPanel, { type AuthIntent } from '../components/AuthPanel';
import AuthDialog from '../components/landing/AuthDialog';
import MatchWall from '../components/landing/MatchWall';
import { useSession } from '../context/leagueData';
import { useAppleSignIn, useGoogleSignIn } from '../hooks/useGoogleSignIn';
import { usePasskeyAutoSignIn } from '../hooks/usePasskeyAutoSignIn';
import { PASSKEY_TRIED_STATE } from '../utils/passkeyDevice';
import { safeRedirect } from '../utils/safeRedirect';
import { safeLocal } from '../services/safeStorage';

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
  const { isAuthenticated, userName } = useSession();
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
    const pendingCode = safeLocal.getItem('pendingJoinCode');
    const target = pendingCode ? `/join/${encodeURIComponent(pendingCode)}` : (redirectTo ?? '/');
    return <Navigate to={target} replace />;
  }

  // Contenido de la tarjeta de acceso común (.fam-access): h1 en la página suelta, h2 en la ventana.
  const Title = overlay ? 'h2' : 'h1';
  const content = (
    <>
      <Title id="auth-title" className="fam-access__title">
        Entra en PorrApp
      </Title>
      <p className="fam-access__sub">Si es tu primera vez, se crea tu cuenta.</p>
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
    </>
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
        {content}
      </AuthDialog>
    );

  return (
    <div className="landing-page fam">
      {/* La misma banda de partidos que la portada, por detrás de la tarjeta centrada. */}
      <div className="fam-hero landing-muro landing-muro--auth">
        <MatchWall />
        <div className="fam-auth">
          <div className="fam-access">{content}</div>
          <Link to="/demo" className="fam-access__btn fam-access-demo">
            Probar la demo sin registrarte
          </Link>
        </div>
      </div>
    </div>
  );
}
