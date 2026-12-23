import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import { isoDay, longDay, parseIsoDay } from '../../utils/format';

const WEEK = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/**
 * Selector de fecha con el aspecto de la app: toda la fila abre un mes desplegado
 * debajo, sin el calendario del sistema. No deja elegir días ya pasados.
 */
export default function PokerDatePicker({
  label,
  value,
  onChange,
  today = new Date(),
  past = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  today?: Date;
  /** Para corregir un torneo ya jugado: deja elegir cualquier día, también los pasados. */
  past?: boolean;
}) {
  const panelId = useId();
  const selected = parseIsoDay(value);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1),
  );
  // Los días entran desde el lado hacia el que se pasa de mes.
  const slide = useSlideDirection(month.getFullYear() * 12 + month.getMonth());
  const todayIso = isoDay(today);
  const firstMonth = new Date(today.getFullYear(), today.getMonth(), 1);

  function toggle() {
    if (!open) setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
    setOpen(!open);
  }

  function shift(months: number) {
    setMonth(new Date(month.getFullYear(), month.getMonth() + months, 1));
  }

  function pick(day: string) {
    onChange(day);
    setOpen(false);
  }

  const button = useRef<HTMLButtonElement>(null);
  // Escape cierra el mes desplegado.
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      // El foco estaba en un día que desaparece: vuelve al botón que lo abrió.
      if (document.activeElement?.closest('.poker-calendar')) button.current?.focus();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [open]);

  // Huecos hasta el lunes de la primera semana y luego los días del mes.
  const blanks = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const monthName = month.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  return (
    <div className="poker-date-field poker-date-picker">
      <span className="field-label">{label}</span>
      <button
        ref={button}
        type="button"
        className="glass-input poker-date-button"
        aria-label={`${label}: ${longDay(selected)}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        <span className="first-letter:uppercase">{longDay(selected)}</span>
        <CalendarDays size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={panelId}
          className="poker-calendar"
          role="group"
          aria-label={`Elegir ${label.toLowerCase()}`}
        >
          <div className="poker-calendar-head">
            <button
              type="button"
              aria-label="Mes anterior"
              disabled={!past && month <= firstMonth}
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <p aria-live="polite">{monthName}</p>
            <button type="button" aria-label="Mes siguiente" onClick={() => shift(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          <div key={monthName} className={`poker-calendar-grid ${slide}`}>
            {WEEK.map((weekday) => (
              <span key={weekday} className="poker-calendar-weekday" aria-hidden="true">
                {weekday}
              </span>
            ))}
            {Array.from({ length: blanks }, (_, index) => (
              <span key={`blank-${index}`} />
            ))}
            {Array.from({ length: days }, (_, index) => {
              const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
              const day = isoDay(date);
              const classes = [day === todayIso && 'is-today', day === value && 'is-selected']
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={day}
                  type="button"
                  className={classes || undefined}
                  aria-label={longDay(date)}
                  aria-pressed={day === value}
                  disabled={!past && day < todayIso && day !== value}
                  onClick={() => pick(day)}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
