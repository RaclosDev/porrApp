import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Legal from '../pages/Legal';

/**
 * Texto de /privacidad y /aviso-legal para su HTML prerenderizado (vite/seoPrerender.ts): el mismo
 * componente que pinta la app, para que sin JavaScript también se lea entero. React lo sustituye al
 * montar.
 */
export function renderLegal(kind: 'privacy' | 'legal'): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <main>
        <Legal kind={kind} />
      </main>
    </MemoryRouter>,
  );
}
