import { FREE_ANSWER, type ContentPage, POT_SECTION, setupSection } from './shared';

export const porraChampions: ContentPage = {
  path: '/porra-champions',
  navLabel: 'Porra de la Champions',
  title: 'Porra de la Champions League con amigos · PorrApp',
  description:
    'Haz una porra de la Champions League con tus amigos: predicciones de cada partido, desde la fase de liga hasta la final, con puntos y clasificación automáticos.',
  h1: 'La porra de la Champions,',
  h1Marked: 'partido a partido.',
  lede: 'Martes y miércoles de Champions con algo más en juego: crea una liga privada, invita a tus amigos y predice cada partido de la UEFA Champions League.',
  wall: 'champions',
  sections: [
    {
      heading: 'De la fase de liga a la final',
      paragraphs: [
        'Los partidos de la Champions llegan a tu liga con sus horarios reales. Predices cada uno, a 1X2 o a marcador exacto según la liga, y la predicción se cierra sola cuando empieza.',
        'La clasificación de la liga se actualiza con cada resultado, y también puedes ver quién ganó cada jornada.',
      ],
    },
    {
      heading: 'También Europa League y Conference',
      paragraphs: [
        'Si en tu grupo hay más ganas de fútbol europeo, puedes crear otra liga para la Europa League o la Conference League. Cada liga lleva su propia clasificación.',
      ],
    },
    {
      heading: 'Para ver los partidos juntos',
      paragraphs: [
        'En cuanto empieza el partido se ven las predicciones de todos, y al terminar, cuántos acertaron. Perfecto para comentarlo en el grupo mientras se juega.',
      ],
    },
    {
      heading: 'Puntos a vuestra medida',
      paragraphs: [
        'En una liga nueva, el marcador exacto vale 5 puntos, el signo (1X2) vale 3 y acertar la diferencia de goles suma 1 más. El administrador de la liga puede cambiar esos valores cuando quiera; si lo hace, los partidos ya jugados se vuelven a puntuar con las reglas nuevas.',
      ],
    },
    setupSection('la Champions', 'la Champions League'),
    POT_SECTION,
  ],
  faq: [
    {
      question: '¿Cómo se hace una porra de la Champions con amigos?',
      answer:
        'Creas una liga privada de la Champions League, invitas a tus amigos con un enlace y cada uno predice los partidos desde el móvil. Los resultados y la clasificación se actualizan solos.',
    },
    {
      question: '¿Entran las eliminatorias y la final?',
      answer:
        'Sí. Los partidos llegan desde la fase de liga hasta la final, cada uno con su horario real, y cada predicción se cierra cuando empieza el partido.',
    },
    { question: '¿Cuánto cuesta?', answer: FREE_ANSWER },
  ],
};
