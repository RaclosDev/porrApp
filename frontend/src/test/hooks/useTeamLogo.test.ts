import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useTeamLogo } from '../../hooks/useTeamLogo';
import { setTheme } from '../../utils/theme';

const crest = 'https://a.espncdn.com/i/teamlogos/nfl/500/nyg.png';

afterEach(() => setTheme('dark'));

it('sigue al tema y, si un escudo no carga, pasa al siguiente', () => {
  const { result } = renderHook(() => useTeamLogo(crest));
  expect(result.current.src).toContain('/500-dark/');

  act(() => setTheme('light'));
  expect(result.current.src).toContain('/500/');

  act(() => setTheme('dark'));
  act(() => result.current.onError());
  expect(result.current.src).toContain('/500/');

  act(() => result.current.onError());
  expect(result.current.src).toBeNull();
});
