/** «pt» con un solo punto y «pts» con los demás. */
export const pointsUnit = (points: number): string => (Math.abs(points) === 1 ? 'pt' : 'pts');
