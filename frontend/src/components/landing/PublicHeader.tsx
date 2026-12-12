import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthLinkState } from './authOverlay';
import LandingThemeToggle from './LandingThemeToggle';
import { SMOOTH_SCROLL_STATE } from '../ScrollOnNavigate';

// En el orden en que aparecen en la portada.
const SECTIONS = [
  { href: '/#como-se-juega', label: 'Cómo se juega' },
  { href: '/#pruebalo', label: 'Pruébalo' },
  { href: '/#deportes', label: 'Deportes' },
];

interface PublicHeaderProps {
  /** En /login y /registro: solo la marca y «← Volver». */
  auth?: boolean;
}

/**
 * Cabecera de las páginas públicas (portada, contenido y acceso), la misma que en Ascension y
 * LoopDeck: marca a la izquierda, secciones y «Demo» en medio, «Iniciar sesión» a la derecha.
 */
export default function PublicHeader({ auth = false }: PublicHeaderProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const authState = useAuthLinkState();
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
        {auth ? (
          <>
            <LandingThemeToggle />
            <Link to="/" className="fam-navlink">
              ← Volver
            </Link>
          </>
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
            <LandingThemeToggle />
            <Link
              id="btn-login-header"
              to="/login"
              state={authState}
              className="fam-btn fam-btn--ink"
            >
              Iniciar sesión
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
