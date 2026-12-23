import React, { useState } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
import { useActiveLeague, useSession } from '../context/leagueData';
import { leagueNavItems } from './layout/leagueNav';
import { prefetchRoute } from './layout/prefetchRoute';

/**
 * Pulsar la pestaña en la que ya se está sube al principio de la página, como en otras apps.
 * La página hace scroll en la ventana; con movimiento reducido, el salto es instantáneo.
 */
function scrollToTop() {
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
}

/** Navegación inferior en móvil (hasta 768 px); el resalte se desliza a la pestaña activa. */
export default function MobileBottomNav() {
  const { isAuthenticated, isDemoMode } = useSession();
  const { leagueKind, userGroups, userGroupsLoaded } = useActiveLeague();

  const isDemo = isDemoMode;
  const isNavLocked = isAuthenticated && userGroupsLoaded && userGroups.length === 0 && !isDemo;
  const navItems = leagueNavItems(leagueKind, isDemo) ?? [];

  const { pathname } = useLocation();
  const activeIndex = navItems.findIndex((item) =>
    matchPath({ path: item.to, end: item.end ?? false }, pathname),
  );
  // Si la ruta no tiene pestaña, el indicador se oculta en la última posición para que al
  // volver salga de ahí y no desde la primera pestaña.
  const [lastActiveIndex, setLastActiveIndex] = useState(Math.max(activeIndex, 0));
  if (activeIndex !== -1 && activeIndex !== lastActiveIndex) {
    setLastActiveIndex(activeIndex);
  }
  const indicatorIndex = activeIndex === -1 ? lastActiveIndex : activeIndex;

  // Hasta saber la clase de la liga activa no se sabe qué pestañas lleva: se reserva el hueco en
  // vez de enseñar las de otra clase y cambiarlas al momento.
  if (leagueKind === 'loading') {
    return (
      <nav
        className="mobile-bottom-nav floating-capsule-nav fixed bottom-[calc(env(safe-area-inset-bottom,_0px)_+_12px)] left-3 right-3 mx-auto max-w-110 h-15 p-1 flex items-center justify-around rounded-full z-[1000]"
        aria-label="Navegación principal móvil"
        aria-busy="true"
      >
        {[0, 1, 2, 3, 4].map((slot) => (
          <span
            key={slot}
            className="flex flex-1 items-center justify-center h-full"
            aria-hidden="true"
          >
            <span className="chrome-placeholder w-6 h-6 rounded-md" />
          </span>
        ))}
      </nav>
    );
  }

  return (
    <nav
      className={`mobile-bottom-nav floating-capsule-nav fixed bottom-[calc(env(safe-area-inset-bottom,_0px)_+_12px)] left-3 right-3 mx-auto max-w-110 h-15 p-1 flex items-center justify-around rounded-full z-[1000]  ${isNavLocked ? 'opacity-[0.45]' : 'opacity-[1]'} ${isNavLocked ? 'pointer-events-none' : 'pointer-events-auto'}`}
      aria-label="Navegación principal móvil"
      inert={isNavLocked}
      style={
        {
          '--nav-active': indicatorIndex,
          '--nav-count': navItems.length,
        } as React.CSSProperties
      }
    >
      <span
        className={`mobile-nav-indicator ${activeIndex === -1 ? 'is-hidden' : ''}`}
        aria-hidden="true"
      />
      {navItems.map((item) => {
        const IconComponent = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            // Al apoyar el dedo, sin esperar a que se levante.
            onPointerDown={() => prefetchRoute(item.to)}
            onClick={(event) => {
              // Solo en la raíz de la pestaña: desde una subpágina (una liga dentro de «Mis
              // Ligas», por ejemplo) la pestaña sigue llevando a su raíz.
              if (!matchPath({ path: item.to, end: true }, pathname)) return;
              event.preventDefault();
              scrollToTop();
            }}
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}
            style={({ isActive }) => ({
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
              alignItems: 'center',
              justifyContent: 'center',
              textDecoration: 'none',
              flex: 1,
              height: '100%',
              minWidth: 0,
              borderRadius: '999px',
              color: isActive ? 'var(--ink)' : 'var(--text-muted)',
              transition: 'color 0.2s ease-out, transform 0.1s ease-out',
              WebkitTapHighlightColor: 'transparent',
            })}
          >
            {({ isActive }) => (
              <>
                <span className="flex items-center justify-center leading-[1]">
                  <IconComponent
                    size={21}
                    strokeWidth={2}
                    color={isActive ? 'var(--ink)' : 'var(--text-muted)'}
                  />
                </span>
                <span className="mobile-nav-label">{item.mobileLabel ?? item.label}</span>
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}
