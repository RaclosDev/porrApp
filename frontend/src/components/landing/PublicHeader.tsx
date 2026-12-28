import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthLinkState } from './authOverlay';
import { SMOOTH_SCROLL_STATE } from '../ScrollOnNavigate';
import { PASSKEY_TRIED_STATE, quickPasskeyWanted } from '../../utils/passkeyDevice';

// En el orden en que aparecen en la portada.
const SECTIONS = [
  { href: '/#como-se-juega', label: 'Cómo se juega' },
  { href: '/#pruebalo', label: 'Pruébalo' },
  { href: '/#deportes', label: 'Deportes' },
];

interface PublicHeaderProps {
  /** En /login y /registro: solo la marca y «← Volver». */
  auth?: boolean;
  /** En una invitación: solo la marca (salir es «Ahora no»). */
  bare?: boolean;
}

/**
 * Cabecera de las páginas públicas (portada, contenido y acceso), la misma que en Ascension y
 * LoopDeck: marca a la izquierda, secciones y «Demo» en medio, «Entrar» a la derecha.
 */
export default function PublicHeader({ auth = false, bare = false }: PublicHeaderProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const authState = useAuthLinkState();
  // Con llave en este dispositivo, «Entrar» abre Face ID o la huella en el mismo toque
  // (con el reto ya pedido: Safari no la abre si antes hay que esperar al servidor).
  const passkeyTap = useRef<typeof import('../../utils/passkeyOnTap') | null>(null);
  useEffect(() => {
    if (auth || bare || !quickPasskeyWanted()) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    void import('../../utils/passkeyOnTap').then((module) => {
      if (cancelled) return;
      passkeyTap.current = module;
      stop = module.preparePasskeyTap();
    });
    return () => {
      cancelled = true;
      stop?.();
      passkeyTap.current = null;
    };
  }, [auth, bare]);
  const passkeyOnTap = (event: React.MouseEvent) => {
    const module = passkeyTap.current;
    const ceremony = module?.takePasskeyTap();
    if (!module || !ceremony) return;
    event.preventDefault();
    void module.signInWithPasskey(navigate, {}, { automatic: true, ceremony }).then((ok) => {
      // Si la cierran, el acceso de siempre (sin volver a abrirla sola).
      if (!ok) navigate('/login', { state: { ...authState, [PASSKEY_TRIED_STATE]: true } });
    });
  };
  // En la portada, la marca sube arriba del todo (y quita el #sección de la dirección).
  const toTop = (event: React.MouseEvent) => {
    if (location.pathname !== '/') return;
    event.preventDefault();
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
    if (location.hash) navigate({ pathname: '/', search: location.search }, { replace: true });
  };
  return (
    <header className="fam fam-container fam-header">
      <Link
        to="/"
        state={SMOOTH_SCROLL_STATE}
        className="fam-brand"
        aria-label="PorrApp, inicio"
        onClick={toTop}
      >
        <span>PorrApp</span>
      </Link>
      <div className="fam-header__end">
        {bare ? null : auth ? (
          <Link to="/" className="fam-navlink">
            ← Volver
          </Link>
        ) : (
          <>
            <nav className="fam-nav" aria-label="Secciones">
              {SECTIONS.map((section) => (
                <Link
                  key={section.href}
                  to={section.href}
                  state={SMOOTH_SCROLL_STATE}
                  className="fam-navlink"
                >
                  {section.label}
                </Link>
              ))}
              <Link id="btn-header-demo" to="/demo" className="fam-navlink">
                Demo
              </Link>
            </nav>

            <Link
              id="btn-login-header"
              to="/login"
              state={authState}
              className="fam-btn fam-btn--ink fam-entrar"
              onClick={passkeyOnTap}
            >
              Entrar
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
