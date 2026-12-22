import { describe, expect, it } from 'vitest';
import { darkTeamLogo, smallTeamLogo } from '../../utils/teamLogo';

describe('smallTeamLogo', () => {
  it('asks ESPN for a small version of its 500 px crests', () => {
    expect(smallTeamLogo('https://a.espncdn.com/i/teamlogos/soccer/500/99.png')).toBe(
      'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/99.png&w=96&h=96',
    );
  });

  it('asks only for the width of fighter headshots so they keep their shape', () => {
    expect(smallTeamLogo('https://a.espncdn.com/i/headshots/mma/players/full/4916251.png')).toBe(
      'https://a.espncdn.com/combiner/i?img=/i/headshots/mma/players/full/4916251.png&w=96',
    );
  });

  it('lets each use ask for the side it paints', () => {
    expect(smallTeamLogo('https://a.espncdn.com/i/teamlogos/soccer/500/99.png', 64)).toBe(
      'https://a.espncdn.com/combiner/i?img=/i/teamlogos/soccer/500/99.png&w=64&h=64',
    );
    expect(
      smallTeamLogo('https://a.espncdn.com/i/headshots/mma/players/full/4916251.png', 64),
    ).toBe('https://a.espncdn.com/combiner/i?img=/i/headshots/mma/players/full/4916251.png&w=64');
  });

  it('knows the crest drawn for dark backgrounds, only for ESPN crests', () => {
    expect(darkTeamLogo('https://a.espncdn.com/i/teamlogos/nfl/500/nyg.png')).toBe(
      'https://a.espncdn.com/i/teamlogos/nfl/500-dark/nyg.png',
    );
    expect(darkTeamLogo('https://a.espncdn.com/i/headshots/mma/players/full/1.png')).toBeNull();
    expect(darkTeamLogo('/logos/g2-esports.png')).toBeNull();
  });

  it('leaves local flags and other hosts untouched', () => {
    expect(smallTeamLogo('/flags/mx.svg')).toBe('/flags/mx.svg');
    expect(smallTeamLogo('https://flagcdn.com/w40/es.png')).toBe('https://flagcdn.com/w40/es.png');
  });
});
