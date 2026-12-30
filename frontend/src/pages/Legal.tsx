import { Link } from 'react-router-dom';
import { resetAnalyticsConsent } from '../services/analytics';

const CONTACT_EMAIL = 'raclosdev@gmail.com';
const UPDATED_AT = '30 de diciembre de 2026';

interface LegalProps {
  kind: 'privacy' | 'legal';
}

/** Política de privacidad y aviso legal: páginas públicas, accesibles sin sesión. */
export default function Legal({ kind }: LegalProps) {
  const title = kind === 'privacy' ? 'Política de privacidad' : 'Aviso legal';

  return (
    <article className="legal-doc paper-panel album-sheet max-w-3xl mx-auto my-6 px-6 py-8 text-left leading-[1.6] [&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:font-bold [&_h2]:text-[1.125rem] [&_ul]:list-disc [&_ul]:pl-6 [&_p]:mb-3">
      <h1 className="poster-title text-[1.75rem] mb-1">{title}</h1>
      <p className="text-muted text-[0.9375rem]">Última actualización: {UPDATED_AT}</p>
      {kind === 'privacy' ? <PrivacyContent /> : <LegalNoticeContent />}
      <nav className="mt-8 flex flex-wrap gap-4 text-[0.9375rem]" aria-label="Información legal">
        <Link
          to={kind === 'privacy' ? '/aviso-legal' : '/privacidad'}
          className="underline inline-flex items-center min-h-11"
        >
          {kind === 'privacy' ? 'Aviso legal' : 'Política de privacidad'}
        </Link>
        <Link to="/" className="underline inline-flex items-center min-h-11">
          Volver a PorrApp
        </Link>
      </nav>
    </article>
  );
}

function ContactLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
      {CONTACT_EMAIL}
    </a>
  );
}

function PrivacyContent() {
  return (
    <>
      <h2>Responsable</h2>
      <p>
        El responsable del tratamiento es Carlos S., titular de PorrApp. Puedes escribirle para
        cualquier cuestión sobre tus datos a <ContactLink />.
      </p>

      <h2>Qué datos tratamos</h2>
      <ul>
        <li>
          Si entras con Google: email e identificador de tu cuenta de Google. Tu nombre de Google
          solo se usa para proponerte el nombre público al registrarte y no se guarda. Nunca
          recibimos tu contraseña de Google.
        </li>
        <li>
          Si te registras con email: tu email y un resumen cifrado (hash) de tu contraseña, del que
          no se puede sacar la contraseña. Si pides cambiarla, te mandamos a ese email un enlace que
          caduca a los 30 minutos.
        </li>
        <li>El nombre público y la foto de perfil que elijas.</li>
        <li>
          Tus ligas, tus predicciones, tus puntos y el estado de pago que marque el administrador de
          cada liga. PorrApp no cobra ni gestiona dinero.
        </li>
        <li>
          Si activas los avisos, la suscripción push de tu navegador y tus preferencias de avisos.
        </li>
        <li>
          Si añades una llave de acceso, su clave pública, el nombre del dispositivo y cuándo la
          añadiste y la usaste por última vez. Tu Face ID, huella o PIN nunca salen del dispositivo.
        </li>
        <li>
          Datos técnicos imprescindibles: la sesión (una cookie que caduca tras 90 días sin entrar
          y, como máximo, al año), el día de tu última entrada (para el plazo de conservación), si
          entras desde un iPhone o un Android (para saber en qué móviles probar la aplicación), tu
          zona horaria (para darte la hora en los avisos) y la dirección IP, que se usa de forma temporal para limitar abusos. Si la aplicación falla en
          tu navegador, se envía el error técnico (mensaje, traza y página, sin datos de tu cuenta)
          para poder corregirlo.
        </li>
        <li>
          Visitas anónimas que cuenta Umami, una analítica sin cookies: página vista, de dónde
          llegas, país, navegador y tipo de dispositivo, y acciones sueltas como registrarse, crear
          o unirse a una liga o guardar una predicción (solo el nombre de la acción). También mide
          cuánto tarda en cargar y responder la página (tiempos, sin datos tuyos). No guarda nada en
          tu navegador, no te identifica y no se cruza con tu cuenta.
        </li>
        <li>
          Solo si aceptas la analítica: datos de uso que recoge Google Analytics (páginas que ves,
          tipo de dispositivo y navegador, país o ciudad aproximados y de dónde llegas), asociados a
          un identificador aleatorio de tu navegador, no a tu cuenta.
        </li>
      </ul>

      <h2>Para qué y con qué base</h2>
      <ul>
        <li>
          Prestarte el servicio (cuenta, ligas, predicciones y clasificaciones): ejecución del
          servicio que solicitas al registrarte (art. 6.1.b RGPD).
        </li>
        <li>
          Enviarte avisos push: tu consentimiento (art. 6.1.a RGPD), que puedes retirar en cualquier
          momento desde los ajustes de avisos o del navegador.
        </li>
        <li>
          Mandarte los emails necesarios de tu cuenta y, si ningún dispositivo tuyo recibe avisos,
          el recordatorio de predicción que tienes activado en «Avisos» (como mucho uno al día; se
          desactiva ahí mismo): ejecución del servicio (art. 6.1.b RGPD).
        </li>
        <li>Proteger el servicio frente a abusos: interés legítimo (art. 6.1.f RGPD).</li>
        <li>Corregir errores técnicos de la app: interés legítimo (art. 6.1.f RGPD).</li>
        <li>
          Contar visitas anónimas con Umami: interés legítimo (art. 6.1.f RGPD), porque no usa
          cookies ni identifica a nadie.
        </li>
        <li>
          Medir cuánta gente usa PorrApp y qué mejorar con Google Analytics: tu consentimiento (art.
          6.1.a RGPD), que puedes retirar cuando quieras desde el botón de esta página.
        </li>
      </ul>
      <p>No hacemos perfiles, no vendemos datos y ahora mismo no mostramos publicidad.</p>

      <h2>Quién ve tus datos</h2>
      <ul>
        <li>
          Los miembros de tus ligas ven tu nombre público, tu foto, tus predicciones (solo cuando se
          cierran) y tus puntos. Nadie más ve tu email, tampoco el administrador de la liga.
        </li>
        <li>
          Quien tenga el enlace o el código de invitación de una liga ve, antes de entrar, el nombre
          y la foto de hasta cinco de sus miembros. Puedes ser uno de ellos.
        </li>
        <li>
          Proveedores que tratan datos por cuenta de PorrApp: Railway (alojamiento y base de datos),
          Google (inicio de sesión; su código solo se carga cuando abres el botón de «Continuar con
          Google»), Resend (manda el código para crear la cuenta, el enlace para cambiar la
          contraseña, avisos sobre tu cuenta y el recordatorio de predicción cuando no puede
          llegarte como notificación), Sentry (recibe los errores técnicos de la app, sin tu email,
          tu IP ni tu cuenta), Umami (cuenta visitas anónimas, alojado en la UE) y, solo si aceptas
          la analítica, Google Analytics, sin compartir los datos con otros servicios de Google ni
          usarlos para publicidad. Los servicios de avisos push del navegador (Google, Apple o
          Mozilla) solo reciben el aviso cifrado; en la app de Android, el texto del aviso pasa por
          Google sin ese cifrado.
        </li>
        <li>
          Al cargar la página, tu navegador pide las letras a Google Fonts y los escudos, fotos y
          banderas a ESPN, flagcdn y otras webs de imágenes, que ven tu IP como en cualquier visita.
          El escudo de un equipo propio puede venir de la web que eligió quien administra la liga.
          La música del modo TV del póker, si se usa, la ponen YouTube o Spotify, que pueden usar
          sus propias cookies.
        </li>
        <li>
          Algunos de estos proveedores están en EE. UU. Las transferencias se amparan en el Marco de
          Privacidad de Datos UE-EE. UU. o en cláusulas contractuales tipo de la Comisión Europea.
        </li>
      </ul>

      <h2>Almacenamiento en tu navegador</h2>
      <p>
        Usamos una cookie de sesión y el almacenamiento local del navegador para recordar tu sesión,
        tu liga activa, los borradores de tus predicciones y tu elección sobre la analítica. Son
        necesarios para que la app funcione, no sirven para seguirte y no requieren consentimiento.
      </p>
      <p>
        Si aceptas la analítica, Google Analytics guarda las cookies <code>_ga</code> y{' '}
        <code>_ga_*</code> para distinguir visitas, durante un máximo de 2 años. Si la rechazas, no
        se carga ningún código de Google Analytics. Umami no usa cookies. No usamos cookies de
        publicidad.
      </p>
      <p>
        <button type="button" onClick={resetAnalyticsConsent} className="glass-btn px-[15px] py-2">
          Cambiar mi elección sobre la analítica
        </button>
      </p>

      <h2>Cuánto tiempo los guardamos</h2>
      <p>
        Mientras tengas cuenta. Si pasas 24 meses sin entrar, borramos la cuenta y todos sus datos;
        las ligas que administres con más miembros pasan al miembro más antiguo. Las sesiones
        caducadas se borran a diario y la suscripción de avisos de un navegador se borra en cuanto
        el navegador la da de baja. Si borras tu cuenta, se eliminan en ese momento tu perfil, tu
        foto, tus predicciones, tus ligas sin más miembros, tus avisos y tus sesiones. En las ligas
        de póker y los juegos de mesa de otras personas se conserva el nombre de jugador con tus
        partidas, para no descuadrar su histórico, pero deja de estar vinculado a ti; si quieres que
        lo cambien, pídeselo a quien administra esa liga. En las ligas con premios se conservan, sin
        tu nombre ni vínculo contigo, los puntos con los que contaste en los pagos ya acabados.
      </p>

      <h2>Tus derechos</h2>
      <p>
        Puedes descargar una copia de tus datos en <strong>Perfil → Descargar mis datos</strong> y
        borrar tu cuenta y todos tus datos desde <strong>Perfil → Borrar mi cuenta</strong>. Tienes
        derecho de acceso, rectificación, supresión, oposición, limitación y portabilidad: para
        ejercerlos o para cualquier otra solicitud, escribe a <ContactLink />. No tomamos decisiones
        automatizadas sobre ti. Si crees que no hemos atendido bien tu solicitud, puedes reclamar
        ante la Agencia Española de Protección de Datos (
        <a href="https://www.aepd.es" className="underline" target="_blank" rel="noreferrer">
          aepd.es
        </a>
        ).
      </p>

      <h2>Edad mínima</h2>
      <p>Para usar PorrApp tienes que tener al menos 14 años.</p>
    </>
  );
}

function LegalNoticeContent() {
  return (
    <>
      <h2>Titular</h2>
      <p>
        PorrApp es un proyecto personal sin ánimo de lucro de Carlos S. Contacto: <ContactLink />.
      </p>

      <h2>Objeto</h2>
      <p>
        PorrApp sirve para crear ligas privadas entre amigos: predicciones sobre resultados
        deportivos y ligas de póker y juegos de mesa. Las predicciones son un pasatiempo sin dinero:
        no hay apuestas ni premios de PorrApp. Si una liga acuerda un bote entre sus miembros, lo
        gestionan ellos fuera de PorrApp. En el póker, los juegos de mesa y la calculadora de
        premios de una porra, PorrApp solo hace las cuentas con las cantidades que escribís
        vosotros: no mueve, guarda ni reparte dinero real. PorrApp no tiene relación con casas de
        apuestas ni operadores de juego y no anuncia sus servicios.
      </p>

      <h2>Póker, juegos de mesa y cuentas</h2>
      <p>
        Las ligas de póker y de juegos de mesa son solo una herramienta para llevar las cuentas: el
        reloj, las entradas, las recompras, el reparto y la clasificación. PorrApp no organiza
        torneos ni partidas, no participa en ellos, no cobra, guarda ni paga el dinero de las
        partidas y no recibe comisión alguna sobre entradas, botes o premios. Las cantidades que
        aparecen las anotan los propios usuarios y son meros registros.
      </p>
      <p>
        Quien organiza un torneo o una partida es el único responsable de ella: de que cumpla la
        normativa de juego que le sea aplicable (autorizaciones, impuestos, edad mínima de los
        participantes), de los pagos entre jugadores y de revisar las cuentas antes de saldarlas.
        Contratar un plan o servicio de PorrApp, si lo hubiera, da derecho a usar el software y
        nunca supone intervenir en el juego, en su organización ni en el dinero que se mueva en él.
      </p>
      <p>
        No puedes usar PorrApp para llevar las cuentas de juegos que necesiten autorización y no la
        tengan. Si vemos indicios de ese uso, podemos suspender o cerrar la cuenta y la liga sin
        aviso previo. Si contratas un plan para torneos abiertos al público o con ánimo de lucro,
        confirmas que tienes las autorizaciones necesarias y podemos pedirte que lo acredites. Las
        ligas de póker en las que se anoten cantidades en euros son solo para mayores de 18 años.
      </p>

      <h2>Uso</h2>
      <p>
        Al usar PorrApp te comprometes a no suplantar a otras personas, a no subir contenido ilícito
        u ofensivo como nombre o foto de perfil o de liga, y a no intentar acceder a datos de otras
        cuentas. Podemos retirar contenido o cuentas que incumplan estas normas.
      </p>

      <h2>Aportaciones voluntarias</h2>
      <p>
        Puedes apoyar el proyecto con una aportación a través de Revolut, PayPal o Ko-fi. Es
        voluntaria, no da derecho a ninguna contraprestación ni a funciones extra, y la gestiona
        cada plataforma con sus propias condiciones: PorrApp no recibe tus datos de pago.
      </p>

      <h2>Resultados y responsabilidad</h2>
      <p>
        Los resultados, horarios y estadísticas vienen de fuentes públicas y pueden tener errores o
        retrasos. PorrApp no garantiza estar siempre disponible. Las cuentas que calcula PorrApp son
        una ayuda: antes de pagar o repartir nada, revisadlas quien organiza y los jugadores; si se
        paga con una cuenta mal anotada o sin revisar, PorrApp no responde de esa pérdida. Si usas
        PorrApp gratis, solo respondemos si hay dolo o culpa grave. Si tienes un plan de pago para
        tu negocio o actividad profesional, nuestra responsabilidad se limita a lo que hayas pagado
        en los últimos 12 meses, salvo dolo o culpa grave. Si eres consumidor, conservas todos los
        derechos que te da la ley.
      </p>

      <h2>Propiedad intelectual</h2>
      <p>
        Los nombres, escudos y marcas de competiciones y equipos pertenecen a sus titulares y se
        usan solo para identificarlos.
      </p>

      <h2>Datos personales</h2>
      <p>
        Consulta la{' '}
        <Link to="/privacidad" className="underline">
          política de privacidad
        </Link>
        .
      </p>
    </>
  );
}
