import { afterEach, describe, expect, it } from 'vitest';
import { deviceTimeZone, localToIso, toLocalInput } from '../../utils/deviceTime';

afterEach(() => {
  process.env.TZ = 'Europe/Madrid';
});

describe('deviceTime', () => {
  it('lo que se escribe es la hora del dispositivo, y al reabrirlo se ve igual', () => {
    expect(localToIso('2027-01-10T20:00')).toBe('2027-01-10T19:00:00.000Z');
    expect(localToIso('2027-07-10T20:00')).toBe('2027-07-10T18:00:00.000Z');

    process.env.TZ = 'America/Mexico_City';
    expect(deviceTimeZone()).toBe('America/Mexico_City');
    // México no cambia la hora: siempre seis menos.
    for (const local of ['2027-01-10T20:00', '2027-07-10T20:00']) {
      const instant = localToIso(local);
      expect(instant).toBe(local.replace('10T20:00', '11T02:00:00.000Z'));
      expect(toLocalInput(instant)).toBe(local);
    }
    // El servidor responde con el desfase de Madrid: es el mismo instante.
    expect(toLocalInput('2027-01-11T03:00:00+01:00')).toBe('2027-01-10T20:00');
  });

  it('sin fecha no hay nada que convertir', () => {
    expect(localToIso('')).toBeNull();
    expect(toLocalInput(null)).toBe('');
  });
});
