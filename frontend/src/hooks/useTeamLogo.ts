import { useState } from 'react';
import { darkTeamLogo, smallTeamLogo } from '../utils/teamLogo';
import { useTheme } from './useTheme';

/**
 * Escudo que toca pintar: en el tema oscuro, la versión para fondo oscuro (el azul marino y el negro
 * no se ven sobre negro). Si esa no existe, el normal; si tampoco carga, `null`.
 */
export function useTeamLogo(logo: string | null | undefined) {
  const theme = useTheme();
  const [broken, setBroken] = useState<readonly string[]>([]);
  const dark = logo && theme === 'dark' ? darkTeamLogo(logo) : null;
  const src = [dark, logo].find((url) => url && !broken.includes(url)) ?? null;
  return {
    src: src && smallTeamLogo(src),
    onError: () => {
      if (src) setBroken((urls) => [...urls, src]);
    },
  };
}
