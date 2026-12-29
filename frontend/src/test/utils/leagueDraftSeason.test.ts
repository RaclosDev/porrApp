import { describe, expect, it } from 'vitest';
import type { Competition } from '../../types/api';
import { seasonLockModes, seasonLockText } from '../../components/groups/custom/lockModes';
import { formatsOffered } from '../../components/createLeague/draft/formats';
import { emptyDraft, type LeagueDraft } from '../../components/createLeague/draft/leagueDraft';
import { lockModesFor } from '../../components/createLeague/draft/lock';
import { normalizeDraft } from '../../components/createLeague/draft/normalizeDraft';
import { buildCreateRequest } from '../../components/createLeague/draft/request';
import { seasonPhaseUnavailableReason } from '../../components/createLeague/draft/seasonPhases';
import { validateStep } from '../../components/createLeague/draft/validation';

const champions = (overrides: Partial<Competition> = {}): Competition => ({
  id: 2,
  name: 'Champions',
  externalId: 'uefa.champions',
  formatType: 'TOURNAMENT',
  sport: 'FOOTBALL',
  knockoutDraw: true,
  seasonPool: { standingsCloseAt: '2027-09-14T16:45:00Z' },
  ...overrides,
});

const ctxWith = (competition: Competition) => ({
  competitions: [
    competition,
    {
      id: 1,
      name: 'LaLiga',
      externalId: 'esp.1',
      formatType: 'LEAGUE',
      sport: 'FOOTBALL',
    } as Competition,
  ],
});

const draftOn = (ctx: { competitions: Competition[] }, patch: Partial<LeagueDraft> = {}) =>
  normalizeDraft({ ...emptyDraft(), sport: 'FOOTBALL', competitionId: 2, ...patch }, ctx);

describe('temporada completa en el asistente', () => {
  it('solo se ofrece en las competiciones que la admiten', () => {
    const ctx = ctxWith(champions());

    expect(formatsOffered(draftOn(ctx), ctx)).toContain('SEASON');
    expect(formatsOffered(draftOn(ctx, { competitionId: 1 }), ctx)).not.toContain('SEASON');
    expect(formatsOffered(draftOn(ctx, { custom: true, customName: 'Mía' }), ctx)).not.toContain(
      'SEASON',
    );
  });

  it('marca todas las fases que se pueden jugar y se cierra por partes, sin elegir cierre', () => {
    const ctx = ctxWith(champions());
    const draft = draftOn(ctx, { poolFormat: 'SEASON' });

    expect(draft.seasonPhases).toEqual(['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS']);
    expect(lockModesFor(draft, ctx).map((mode) => mode.value)).toEqual(['PER_ROUND', 'PER_MATCH']);
    expect(draft.lockMode).toBe('PER_ROUND');
    expect(buildCreateRequest({ ...draft, name: 'Champions' }, ctx)).toMatchObject({
      poolFormat: 'SEASON',
      seasonPhases: ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'],
    });
  });

  it('con la fase de liga empezada no se ofrece la clasificación, y sin sorteos no hay eliminatorias', () => {
    const ctx = ctxWith(
      champions({ knockoutDraw: false, seasonPool: { standingsCloseAt: '2020-09-14T16:45:00Z' } }),
    );
    const draft = draftOn(ctx, { poolFormat: 'SEASON' });

    expect(seasonPhaseUnavailableReason('STANDINGS', draft, ctx)).toBe(
      'La competición ya ha empezado.',
    );
    expect(seasonPhaseUnavailableReason('KNOCKOUTS', draft, ctx)).toMatch(/aún no se pueden/);
    expect(draft.seasonPhases).toEqual(['MATCHDAYS']);
  });

  it('quitar la última fase la deja quitada y pide marcar una; al cambiar de competición se vuelven a proponer', () => {
    const base = ctxWith(champions());
    const ctx = { competitions: [...base.competitions, champions({ id: 3, name: 'Europa' })] };
    const none = normalizeDraft(
      { ...draftOn(ctx, { poolFormat: 'SEASON' }), seasonPhases: [] },
      ctx,
    );

    expect(none.seasonPhases).toEqual([]);
    expect(normalizeDraft(none, ctx).seasonPhases).toEqual([]);
    expect(validateStep('format', none, ctx)).toEqual({ seasonPhases: 'Marca al menos una fase.' });
    const all = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'];
    expect(normalizeDraft({ ...none, competitionId: 3 }, ctx).seasonPhases).toEqual(all);
    const matchday = normalizeDraft({ ...none, poolFormat: 'MATCH_DAY' }, ctx);
    expect(normalizeDraft({ ...matchday, poolFormat: 'SEASON' }, ctx).seasonPhases).toEqual(all);
  });

  it('hace falta al menos una fase, y otro formato no lleva fases', () => {
    const ctx = ctxWith(champions());

    expect(
      validateStep('format', { ...draftOn(ctx, { poolFormat: 'SEASON' }), seasonPhases: [] }, ctx),
    ).toEqual({ seasonPhases: 'Marca al menos una fase.' });
    expect(
      draftOn(ctx, { poolFormat: 'KNOCKOUTS_ONLY', seasonPhases: ['STANDINGS'] }).seasonPhases,
    ).toEqual([]);
    expect(
      buildCreateRequest({ ...draftOn(ctx, { poolFormat: 'KNOCKOUTS_ONLY' }), name: 'X' }, ctx),
    ).not.toHaveProperty('seasonPhases');
  });
});

it('el cierre se elige por rondas o por partidos y se explica solo con las fases que se juegan', () => {
  const all = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'] as const;
  expect(seasonLockText(all, 'PER_ROUND')).toBe(
    'Cada jornada y cada ronda se cierran con su primer partido; los adelantados más de una semana, al empezar.',
  );
  expect(seasonLockText(['STANDINGS', 'KNOCKOUTS'], 'PER_ROUND')).toBe(
    'Cada ronda se cierra con su primer partido; la clasificación, al empezar la competición.',
  );
  expect(seasonLockText(['MATCHDAYS'], 'PER_MATCH')).toBe('Cada partido se cierra al empezar.');
  expect(seasonLockText(['STANDINGS'], null)).toBe('Se cierra al empezar la competición.');
  expect(seasonLockModes(all).map((mode) => mode.value)).toEqual(['PER_ROUND', 'PER_MATCH']);
  expect(seasonLockModes(['STANDINGS'])).toEqual([]);
});
