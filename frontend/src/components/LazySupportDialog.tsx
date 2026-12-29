import { Suspense, useState, type ComponentProps } from 'react';
import { lazyPage } from '../services/chunkReload';

const SupportDialog = lazyPage(() => import('./SupportDialog'));

/**
 * El diálogo de apoyo (escena del bar, crupier, mesa de póker y sus sonidos) pesa y casi nadie lo
 * abre: su código se descarga la primera vez que se abre, no al cargar la app. Una vez cargado se
 * queda montado, para que cierre como siempre.
 */
export default function LazySupportDialog(props: ComponentProps<typeof SupportDialog>) {
  const [wanted, setWanted] = useState(props.open);
  if (props.open && !wanted) setWanted(true);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <SupportDialog {...props} />
    </Suspense>
  );
}
