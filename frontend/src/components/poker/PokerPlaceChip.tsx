import { useState } from 'react';
import { Check, MapPin } from 'lucide-react';
import SheetDialog from '../SheetDialog';
import type { PokerPlace } from '../../services/endpoints/poker';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { copyWithToast } from '../../utils/leagueInvite';
import { appleMapsUrl, googleMapsUrl, placeShareText, wazeUrl } from './pokerPlace';

const external = { target: '_blank', rel: 'noopener noreferrer' };

/** Dónde se juega el torneo: al tocarlo ofrece abrirlo en un mapa o mandárselo a alguien. */
export default function PokerPlaceChip({ place }: { place: PokerPlace }) {
  const [open, setOpen] = useState(false);
  const [copied, flag] = useCopiedFlag<'address'>();
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const apple =
    typeof navigator !== 'undefined' && /iPad|iPhone|iPod|Mac/.test(navigator.userAgent);
  const text = placeShareText(place);

  return (
    <>
      <button
        type="button"
        className="poker-place-chip"
        aria-haspopup="dialog"
        aria-label={`Lugar: ${place.name}. Ver cómo llegar`}
        onClick={() => setOpen(true)}
      >
        <MapPin size={16} strokeWidth={2.25} aria-hidden="true" />
        <span>{place.name}</span>
      </button>
      {open && (
        <SheetDialog
          title={place.name}
          subtitle={place.address ?? undefined}
          onClose={() => setOpen(false)}
          className="poker-place-sheet"
        >
          <div className="sheet-dialog-body poker-place-actions">
            <a className="glass-btn primary-btn" href={googleMapsUrl(place)} {...external}>
              Abrir en Google Maps
            </a>
            <a className="glass-btn" href={wazeUrl(place)} {...external}>
              Waze
            </a>
            {apple && (
              <a className="glass-btn" href={appleMapsUrl(place)} {...external}>
                Apple Maps
              </a>
            )}
            <a
              className="glass-btn"
              href={`https://wa.me/?text=${encodeURIComponent(text)}`}
              {...external}
            >
              WhatsApp
            </a>
            {canShare && (
              <button
                type="button"
                className="glass-btn"
                onClick={() => void navigator.share({ title: place.name, text }).catch(() => {})}
              >
                Compartir
              </button>
            )}
            <button
              type="button"
              className="glass-btn"
              onClick={async () => {
                const done = await copyWithToast(
                  place.address ?? place.name,
                  place.address ? 'Dirección copiada' : 'Lugar copiado',
                );
                if (done) flag('address');
              }}
            >
              {copied ? (
                <span className="icon-swap">
                  <Check size={16} strokeWidth={2.25} aria-hidden="true" /> Copiado
                </span>
              ) : place.address ? (
                'Copiar dirección'
              ) : (
                'Copiar'
              )}
            </button>
          </div>
        </SheetDialog>
      )}
    </>
  );
}
