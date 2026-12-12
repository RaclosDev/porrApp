import { FREE_ANSWER, type ContentPage, POT_SECTION, setupSection } from './shared';

export const porraUfc: ContentPage = {
  path: '/porra-ufc',
  navLabel: 'Porra de la UFC',
  title: 'Porra de la UFC con amigos, velada a velada · PorrApp',
  description:
    'Haz una porra de la UFC con tus amigos: predice quién gana cada combate, por KO, sumisión o decisión, y en qué asalto. Puntos y clasificación automáticos.',
  h1: 'La porra de la UFC,',
  h1Marked: 'combate a combate.',
  lede: 'Noches de UFC con algo en juego: crea una liga privada, invita a tus amigos y predice cada pelea de la cartelera, de los preliminares al combate estelar.',
  wall: 'ufc',
  demoLeague: 'ufc',
  sections: [
    {
      heading: 'Ganador, método y asalto',
      paragraphs: [
        'En cada combate eliges al ganador y, si quieres arriesgar, cómo gana (KO/TKO, sumisión o decisión) y en qué asalto. Cuanto más afinas, más puntos.',
        'Las predicciones se cierran al empezar la velada o, si la liga lo prefiere, por bloques: los preliminares y la cartelera principal, cada uno a su hora.',
      ],
    },
    {
      heading: 'Elige qué veladas seguís',
      paragraphs: [
        'La liga puede seguir todas las veladas de la UFC, solo los eventos numerados o solo las Fight Nights. Las carteleras y los resultados llegan solos.',
      ],
    },
    {
      heading: 'Veladas de madrugada',
      paragraphs: [
        'Muchas carteleras de la UFC terminan de madrugada en España. Como las predicciones se cierran solas y los resultados llegan sin que nadie los apunte, puedes dejar tus combates elegidos por la tarde y mirar al día siguiente quién ganó la noche.',
      ],
    },
    setupSection('la UFC', 'la UFC'),
    POT_SECTION,
  ],
  faq: [
    {
      question: '¿Qué se predice en la porra de la UFC?',
      answer:
        'El ganador de cada combate y, si quieres arriesgar, cómo gana (KO/TKO, sumisión o decisión) y en qué asalto. Cuanto más afinas, más puntos.',
    },
    {
      question: '¿Cuándo se cierran las predicciones?',
      answer:
        'Al empezar la velada o, si la liga lo prefiere, por bloques: los preliminares y la cartelera principal, cada uno a su hora.',
    },
    { question: '¿Cuánto cuesta?', answer: FREE_ANSWER },
  ],
};
