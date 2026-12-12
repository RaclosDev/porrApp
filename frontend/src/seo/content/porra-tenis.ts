import { FREE_ANSWER, type ContentPage, POT_SECTION, setupSection } from './shared';

export const porraTenis: ContentPage = {
  path: '/porra-tenis',
  navLabel: 'Porra de tenis',
  title: 'Porra de tenis con amigos, Grand Slams y Masters · PorrApp',
  description:
    'Haz una porra de tenis con tus amigos: predice quién gana cada partido de los Grand Slams, los Masters 1000 y las Finals, en el cuadro masculino y el femenino.',
  h1: 'La porra de tenis,',
  h1Marked: 'torneo a torneo.',
  lede: 'Crea una liga privada de tenis, invita a tus amigos y predice los partidos de los grandes torneos de la ATP y la WTA, del Open de Australia a las Finals.',
  sections: [
    {
      heading: 'Qué torneos',
      paragraphs: [
        'La liga puede seguir toda la temporada, solo los Grand Slams o solo los Masters 1000 y las Finals, con el cuadro masculino, el femenino o los dos.',
      ],
    },
    {
      heading: 'Qué se predice',
      paragraphs: [
        'En cada partido eliges quién gana y, si quieres, por cuántos sets. El cuadro del torneo se va completando con los resultados reales y tus predicciones.',
      ],
    },
    {
      heading: 'Cuándo se cierra',
      paragraphs: [
        'Cada partido se cierra a su hora de inicio. Puedes ir prediciendo ronda a ronda según avanza el cuadro, sin tener que acertar el torneo entero antes de que empiece.',
      ],
    },
    setupSection('tenis', 'los torneos que queréis seguir'),
    POT_SECTION,
  ],
  faq: [
    {
      question: '¿Qué torneos entran en la porra de tenis?',
      answer:
        'La liga puede seguir toda la temporada, solo los Grand Slams o solo los Masters 1000 y las Finals, con el cuadro masculino, el femenino o los dos.',
    },
    {
      question: '¿Qué se predice en cada partido?',
      answer:
        'Quién gana y, si quieres, por cuántos sets. El cuadro del torneo se va completando con los resultados reales.',
    },
    { question: '¿Cuánto cuesta?', answer: FREE_ANSWER },
  ],
};
