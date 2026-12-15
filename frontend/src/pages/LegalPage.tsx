import SiteFooter from '../components/landing/SiteFooter';
import { useAppStore } from '../store/useAppStore';
import Legal from './Legal';

/**
 * Las páginas legales tal como se abren en la app. Sin sesión son una página pública más y llevan
 * el pie del sitio, que llega con el texto: pintado antes, saldría arriba y saltaría al llegar este.
 */
export default function LegalPage({ kind }: { kind: 'privacy' | 'legal' }) {
  const publicPage = useAppStore(
    (s) => !(s.isAuthenticated && Boolean(s.userName)) && !s.isDemoMode,
  );
  return (
    <>
      <Legal kind={kind} />
      {publicPage && <SiteFooter />}
    </>
  );
}
