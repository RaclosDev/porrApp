import { FREE_ANSWER, type ContentPage, POT_SECTION, setupSection } from './shared';

export const porraNfl: ContentPage = {
  path: '/porra-nfl',
  navLabel: 'Porra de la NFL',
  title: 'Porra de la NFL con amigos, semana a semana · PorrApp',
  description:
    'Monta una porra de la NFL con tus amigos: predice el ganador de cada partido de la semana o juega al superviviente. Clasificación automática y gratis.',
  h1: 'La porra de la NFL,',
  h1Marked: 'semana a semana.',
  lede: 'Crea una liga privada de la NFL, invita a tus amigos y predice quién gana cada partido de la semana, del jueves al lunes por la noche.',
  wall: 'nfl',
  sections: [
    {
      heading: 'Cada semana, sus partidos',
      paragraphs: [
        'Los partidos llegan con sus horarios reales y se cierran a su hora. La app te dice qué equipos descansan esa semana.',
        'Tienes la clasificación de la NFL por división y por conferencia, con el balance de cada equipo y los puestos de playoffs.',
      ],
    },
    {
      heading: 'Modo superviviente',
      paragraphs: [
        'Cada semana eliges un equipo que creas que va a ganar, sin repetir. Si pierde, pierdes una vida; el administrador decide cuántas tiene cada uno. El último en pie gana la liga.',
      ],
    },
    {
      heading: 'Del jueves al lunes',
      paragraphs: [
        'La semana de la NFL va del partido del jueves por la noche al del lunes, muchos de ellos de madrugada en hora española. Cada partido se cierra a su hora, así que puedes dejar hecha la predicción por la tarde y ver la clasificación al despertar.',
      ],
    },
    setupSection('la NFL', 'la NFL'),
    POT_SECTION,
  ],
  faq: [
    {
      question: '¿Qué se predice en la porra de la NFL?',
      answer:
        'Quién gana cada partido de la semana, del jueves al lunes por la noche. Cada partido se cierra a su hora.',
    },
    {
      question: '¿Cómo funciona el modo superviviente?',
      answer:
        'Cada semana eliges un equipo que creas que va a ganar, sin repetir. Si pierde, pierdes una vida; el administrador decide cuántas tiene cada uno. El último en pie gana.',
    },
    { question: '¿Cuánto cuesta?', answer: FREE_ANSWER },
  ],
};
