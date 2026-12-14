import { useEffect, useRef, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import SheetDialog from '../SheetDialog';
import Tabs from '../Tabs';
import { POKER_PLAN_CONTACT, POKER_PLANS, pokerPlan } from './pokerPlans';
import type { PokerPlanCode } from '../../services/endpoints/poker';
import { isAndroidApp } from '../../services/androidApp';

/** Cada plan es una carta más alta: el 2, la J, la Q y la K (naipes CC0 de Dmitry Fomin). */
const CARDS: Record<PokerPlanCode, string> = {
  FREE: '2',
  LIGA: 'j',
  CLUB: 'q',
  CUSTOM: 'k',
};

function PlanCard({ code, small }: { code: PokerPlanCode; small?: boolean }) {
  return (
    <img
      className="poker-plan-card"
      style={small ? { width: '1.2rem' } : undefined}
      src={`/poker/naipes/${CARDS[code]}.svg`}
      alt=""
      width={160}
      height={240}
      decoding="async"
    />
  );
}

/**
 * Planes de la liga de póker. En el móvil ocupa toda la pantalla, con una barra fija de planes
 * arriba que lleva a cada uno y marca el que se está viendo; en pantallas anchas van en columnas.
 */
export default function PokerPlanDialog({
  plan,
  leagueName,
  onClose,
}: {
  plan: PokerPlanCode | undefined;
  leagueName: string;
  onClose: () => void;
}) {
  const current = pokerPlan(plan);
  // En la app de Google Play se ven los límites de cada plan, pero no los precios ni cómo contratarlo.
  const showPrices = !isAndroidApp();
  const [active, setActive] = useState<PokerPlanCode>(current.code);
  const bodyRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Partial<Record<PokerPlanCode, HTMLLIElement | null>>>({});
  // Mientras el desplazamiento suave lleva al plan pulsado, el selector no marca los de en medio.
  const jumping = useRef<number | undefined>(undefined);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return undefined;
    const onScroll = () => {
      if (jumping.current !== undefined) return;
      const top = body.getBoundingClientRect().top + body.clientHeight * 0.35;
      let seen: PokerPlanCode = POKER_PLANS[0].code;
      for (const option of POKER_PLANS) {
        const card = cardRefs.current[option.code];
        if (card && card.getBoundingClientRect().top <= top) seen = option.code;
      }
      if (body.scrollTop + body.clientHeight >= body.scrollHeight - 4) {
        seen = POKER_PLANS[POKER_PLANS.length - 1].code;
      }
      setActive(seen);
    };
    const onScrollEnd = () => {
      window.clearTimeout(jumping.current);
      jumping.current = undefined;
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    body.addEventListener('scrollend', onScrollEnd);
    return () => {
      body.removeEventListener('scroll', onScroll);
      body.removeEventListener('scrollend', onScrollEnd);
      window.clearTimeout(jumping.current);
    };
  }, []);

  const goTo = (code: PokerPlanCode) => {
    setActive(code);
    const body = bodyRef.current;
    const card = cardRefs.current[code];
    if (!body || !card) return;
    const top = card.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.clearTimeout(jumping.current);
    // Por si el navegador no avisa del final (sin «scrollend» o sin nada que desplazar).
    jumping.current = window.setTimeout(() => {
      jumping.current = undefined;
    }, 1000);
    body.scrollTo?.({ top: body.scrollTop + top - 12, behavior: reduced ? 'auto' : 'smooth' });
  };

  const mailto = (label: string) =>
    `mailto:${POKER_PLAN_CONTACT}?subject=${encodeURIComponent(
      `Plan ${label} de póker para «${leagueName}»`,
    )}`;

  return (
    <SheetDialog
      title="Planes del póker"
      subtitle={`${leagueName} · plan ${current.label}`}
      onClose={onClose}
      className="poker-plans-sheet"
    >
      <div className="poker-plan-bar">
        <Tabs
          aria-label="Ir a un plan"
          size="sm"
          fill
          items={POKER_PLANS.map((option) => ({
            id: option.code,
            label: option.label,
            icon: <PlanCard code={option.code} small />,
          }))}
          value={active}
          onChange={goTo}
        />
      </div>
      <div className="sheet-dialog-body poker-plans" ref={bodyRef}>
        <ul className="poker-plan-list">
          {POKER_PLANS.map((option) => {
            const isCurrent = option.code === current.code;
            return (
              <li
                key={option.code}
                ref={(node) => {
                  cardRefs.current[option.code] = node;
                }}
                className={`poker-plan is-${option.code.toLowerCase()}${isCurrent ? ' is-current' : ''}${
                  option.highlight ? ' is-highlight' : ''
                }`}
                aria-current={isCurrent ? 'true' : undefined}
              >
                {option.highlight && !isCurrent && (
                  <span className="poker-plan-ribbon">
                    <Sparkles size={12} strokeWidth={2.5} aria-hidden="true" />
                    Recomendado
                  </span>
                )}
                <div className="poker-plan-head">
                  <PlanCard code={option.code} />
                  <div className="poker-plan-name">
                    <strong>{option.label}</strong>
                    {isCurrent && <span className="poker-plan-badge">Tu plan</span>}
                    <small>{option.tagline}</small>
                  </div>
                </div>
                {showPrices && (
                  <div className="poker-plan-price">
                    <strong>{option.price}</strong>
                    {option.note && <small>{option.note}</small>}
                    {option.perk && <span className="poker-plan-perk">{option.perk}</span>}
                  </div>
                )}
                <p className="poker-plan-entries">{option.entries}</p>
                <ul className="poker-plan-features">
                  {option.features.map((feature) => (
                    <li key={feature.text}>
                      <Check size={14} strokeWidth={2.75} aria-hidden="true" />
                      <span>{feature.text}</span>
                    </li>
                  ))}
                </ul>
                {showPrices && option.cta && !isCurrent && (
                  <a className="poker-plan-cta" href={mailto(option.label)}>
                    {option.cta}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
        {showPrices && (
          <p className="poker-plan-contact">
            ¿Dudas sobre qué plan os encaja? Escríbenos a{' '}
            <a href={mailto(current.label)}>{POKER_PLAN_CONTACT}</a> y te respondemos enseguida.
          </p>
        )}
      </div>
    </SheetDialog>
  );
}
