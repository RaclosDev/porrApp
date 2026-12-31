import { ChevronLeft, ChevronRight, Share2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { avatarLetters } from '../components/Avatar';
import HallBadge from '../components/poker/HallBadge';
import PaperLoading from '../components/PaperLoading';
import RecapMusicButton from '../components/recap/RecapMusicButton';
import { recapImage } from '../components/recap/recapImage';
import { useRecapMusic } from '../components/recap/useRecapMusic';
import { isApiError } from '../services/apiError';
import { fetchRecap, recordRecapEvent, type RecapEvent } from '../services/endpoints/recaps';
import { queryKeys } from '../services/queryKeys';
import type { YearRecap as Recap, YearRecapCard } from '../types/api';
import { errorMessage } from '../utils/errors';
import { shareOrDownload } from '../utils/shareImage';
import { smallTeamLogo } from '../utils/teamLogo';
import '../styles/recap.css';

function Face({ person }: { person: { name: string; avatarUrl: string | null } }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="recap-face">
      {person.avatarUrl && !failed ? (
        <img src={person.avatarUrl} alt="" onError={() => setFailed(true)} />
      ) : (
        avatarLetters(person.name)
      )}
    </span>
  );
}

const Flag = ({ code }: { code: string }) => (
  <img className="recap-flag" src={`/flags/${code}.svg`} alt="" />
);

/** Bandera, escudo o jugador, según de dónde sale la imagen. Si no carga, la tarjeta sigue igual sin ella. */
function Pic({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const kind = src.startsWith('/flags/') ? 'flag' : src.includes('/player/') ? 'player' : 'crest';
  if (kind === 'player') {
    return (
      <span className="recap-player">
        <img src={src} alt="" onError={() => setFailed(true)} />
      </span>
    );
  }
  return (
    <img
      className={`recap-${kind}`}
      src={kind === 'crest' ? smallTeamLogo(src, 160) : src}
      alt=""
      onError={() => setFailed(true)}
    />
  );
}

function Card({ card, recap }: { card: YearRecapCard; recap: Recap }) {
  const faces = (card.faces ?? []).flatMap((id) => recap.people[id] ?? []);
  return (
    <>
      {faces.length > 0 && (
        <div className={`recap-faces ${faces.length > 1 ? 'is-pair' : ''}`}>
          {faces.map((person) => (
            <Face key={person.name} person={person} />
          ))}
        </div>
      )}
      {card.pics && (
        <div className="recap-pics">
          {card.pics.map((src) => (
            <Pic key={src} src={src} />
          ))}
        </div>
      )}
      {card.kicker && <p className="recap-kicker">{card.kicker}</p>}
      {card.big && (
        <p className={`recap-big ${card.flags ? 'has-flags' : ''}`}>
          {card.flags?.[0] && <Flag code={card.flags[0]} />}
          {card.big}
          {card.flags?.[1] && <Flag code={card.flags[1]} />}
        </p>
      )}
      {card.title && <h1 className="recap-title">{card.title}</h1>}
      {card.aside && (
        <div className="recap-aside">
          <p className="recap-aside-big">
            {card.aside.icon && <Pic src={card.aside.icon} />}
            {card.aside.big}
          </p>
          <p>{card.aside.title}</p>
        </div>
      )}
      {card.rows && (
        <dl className="recap-rows">
          {card.rows.map((row) => (
            <div key={row.label} className={row.highlight ? 'is-highlight' : undefined}>
              <dt>
                {row.flag && <Flag code={row.flag} />}
                {row.face && recap.people[row.face] && <Face person={recap.people[row.face]} />}
                {row.icon && <Pic src={row.icon} />}
                {row.label}
                {row.iconEnd && <Pic src={row.iconEnd} />}
              </dt>
              <dd className={row.value.length > 12 ? 'is-long' : undefined}>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.medals && (
        <ul className="recap-medals">
          {card.medals.map((medal) => (
            <li key={medal.id}>
              <HallBadge id={medal.id} size={card.medals!.length > 3 ? 46 : 84} />
              <span>
                <b>{medal.name}</b>
                {medal.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      {card.text?.map((line) => (
        <p key={line} className="recap-text">
          {line}
        </p>
      ))}
    </>
  );
}

function Stories({ recap, token, preview }: { recap: Recap; token: string; preview: boolean }) {
  const [index, setIndex] = useState(0);
  const [sharing, setSharing] = useState(false);
  const { playing, toggle, start } = useRecapMusic();
  // Donde el navegador lo permita suena ya al abrir; si no, con el primer toque.
  useEffect(() => start(), [start]);
  const image = useRef<Promise<Blob> | null>(null);
  const sent = useRef(new Set<RecapEvent>());
  const last = recap.cards.length - 1;
  const card = recap.cards[index];
  const leaguePhoto = card.league && recap.leagues[card.league];

  /** Una vez por visita. Si no llega, el resumen se ve igual. */
  const record = useCallback(
    (event: RecapEvent) => {
      if (preview || sent.current.has(event)) return;
      sent.current.add(event);
      recordRecapEvent(token, event).catch(() => sent.current.delete(event));
    },
    [preview, token],
  );
  useEffect(() => record('OPENED'), [record]);
  useEffect(() => {
    if (index === last) record('FINISHED');
  }, [index, last, record]);

  const owner = recap.people[recap.userId] ?? { name: recap.name, avatarUrl: null };
  // La imagen se prepara al llegar: el iPhone solo abre el menú de compartir justo después del toque.
  useEffect(() => {
    if (!card.shareable || image.current) return;
    image.current = recapImage(card, owner);
    image.current.catch(() => (image.current = null));
  });

  const go = useCallback(
    (step: number) => setIndex((current) => Math.min(last, Math.max(0, current + step))),
    [last],
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') go(1);
      if (event.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const share = async () => {
    setSharing(true);
    try {
      const blob = await (image.current ?? recapImage(card, owner));
      const outcome = await shareOrDownload(blob, `mi-${recap.year}-en-porrapp.png`);
      if (outcome !== 'cancelled') record('SHARED');
      if (outcome === 'downloaded') toast.success('Imagen descargada: ya puedes mandarla al grupo');
    } catch {
      toast.error('No se pudo crear la imagen');
    } finally {
      setSharing(false);
    }
  };

  return (
    <main className="recap" data-tone={card.tone}>
      <div className="recap-stage">
        <header className="recap-top">
          <div className="recap-progress" aria-hidden="true">
            {recap.cards.map((_, position) => (
              <i key={position} className={position <= index ? 'is-seen' : undefined} />
            ))}
          </div>
          <div className="recap-bar">
            {leaguePhoto && <img className="recap-league" src={leaguePhoto} alt="" />}
            <span className="recap-label">{card.label}</span>
            {(playing || index > 0) && <RecapMusicButton playing={playing} onToggle={toggle} />}
            <Link to="/" className="recap-close" aria-label="Cerrar el resumen">
              <X size={24} aria-hidden="true" />
            </Link>
          </div>
        </header>
        <button
          type="button"
          className="recap-tap is-back"
          aria-label="Tarjeta anterior"
          disabled={index === 0}
          onClick={() => {
            start();
            go(-1);
          }}
        >
          <ChevronLeft size={28} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="recap-tap is-next"
          aria-label="Tarjeta siguiente"
          disabled={index === last}
          onClick={() => {
            // El móvil solo deja sonar algo si empieza con un toque.
            start();
            go(1);
          }}
        >
          <ChevronRight size={28} aria-hidden="true" />
        </button>
        <article key={index} className="recap-card" aria-live="polite">
          <Card card={card} recap={recap} />
        </article>
        <footer className="recap-foot">
          {card.shareable ? (
            <>
              <button type="button" className="recap-share" onClick={share} disabled={sharing}>
                <Share2 size={20} aria-hidden="true" />
                Compartir
              </button>
              {card.action && (
                <Link to={card.action.path} className="recap-action">
                  {card.action.label}
                </Link>
              )}
            </>
          ) : (
            <span className="recap-brand">PorrApp</span>
          )}
        </footer>
      </div>
    </main>
  );
}

/** «Tu 2026»: el resumen del año, a pantalla completa, con el enlace personal del correo y sin sesión. */
export default function YearRecap() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: queryKeys.yearRecap(token),
    queryFn: () => fetchRecap(token),
    staleTime: Infinity,
    retry: false,
  });
  useEffect(() => {
    if (data) document.title = `Tu ${data.year} · PorrApp`;
  }, [data]);

  if (isPending) return <PaperLoading label="Cargando tu resumen" />;
  if (!data?.cards.length) {
    const gone = !error || isApiError(error, 404);
    return (
      <main className="recap" data-tone="paper">
        <div className="recap-stage">
          <article className="recap-card" role="alert">
            <h1 className="recap-title">
              {gone ? 'Este resumen ya no está disponible' : 'No hemos podido abrir tu resumen'}
            </h1>
            {!gone && <p className="recap-text">{errorMessage(error, 'Vuelve a intentarlo.')}</p>}
          </article>
          <footer className="recap-foot">
            {!gone && (
              <button type="button" className="recap-share" onClick={() => void refetch()}>
                Reintentar
              </button>
            )}
            <Link to="/" className="recap-action">
              Ir a porrApp
            </Link>
          </footer>
        </div>
      </main>
    );
  }
  // Desde el panel de gestión se mira sin que cuente como visita.
  return <Stories recap={data} token={token} preview={params.has('vista')} />;
}
