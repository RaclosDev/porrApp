/** La Mesa de la liga de juegos: lo que está en juego o, si no hay nada, empezar algo. */
export const boardTable = '/partida';
/** Con algo en juego, la Mesa abre eso: empezar otra cosa va aparte, como en el póker. */
export const boardNew = `${boardTable}?nueva=1`;
export const boardMatchLink = (id: number) => `${boardTable}?m=${id}`;
/** El torneo de una quedada; «nuevo» lo empieza. */
export const boardTournamentLink = (nightId: number | 'nuevo') => `${boardTable}?torneo=${nightId}`;
