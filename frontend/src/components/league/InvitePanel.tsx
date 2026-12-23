import toast from 'react-hot-toast';
import { Check, Copy, Download } from 'lucide-react';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { copyWithToast } from '../../utils/leagueInvite';
import InviteQr from '../InviteQr';

interface Props {
  /** Nombre de la liga: título al compartir y texto del QR. */
  name: string;
  link: string;
  /** Código que se copia al tocarlo; sin él (invitar a un torneo) solo van el QR y el enlace. */
  code?: string;
  /** Lo que acompaña al enlace al compartir. */
  message?: string;
  qrLabel?: string;
}

/** El QR en grande, para imprimirlo y dejarlo a la vista (el bar, la oficina, la mesa). */
async function downloadQr(link: string, name: string) {
  try {
    const { default: QRCode } = await import('qrcode');
    const url = await QRCode.toDataURL(link, { margin: 2, width: 1024, errorCorrectionLevel: 'M' });
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `qr-${name
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
    anchor.click();
  } catch {
    toast.error('No se pudo generar el QR.');
  }
}

/**
 * Cómo entra la gente: escaneando el QR, con el código o con el enlace. Es el mismo bloque en
 * todas las clases de liga.
 */
export default function InvitePanel({
  name,
  link,
  code,
  message = `Únete a ${name}`,
  qrLabel,
}: Props) {
  // Qué botón acaba de copiar: durante 2 s dice «Copiado» con un ✓.
  const [copied, flag] = useCopiedFlag<'code' | 'link'>();
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="tracker-invite-body">
      <InviteQr link={link} name={name} label={qrLabel} />

      <div className="tracker-invite-side">
        {code && (
          <button
            type="button"
            className="tracker-invite-code"
            aria-label={`Copiar el código ${code}`}
            onClick={async () => {
              if (await copyWithToast(code, `Código ${code} copiado`)) flag('code');
            }}
          >
            {/* La etiqueta va encima: al lado del QR, el código no cabía en una línea. */}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="tracker-invite-code-label">
                {copied === 'code' ? 'Copiado' : 'Código'}
              </span>
              <span className="tracker-invite-code-value">{code}</span>
            </span>
            {/* El icono gira al cambiar de copiar a copiado. */}
            <span key={copied === 'code' ? 'done' : 'copy'} className="icon-swap inline-flex">
              {copied === 'code' ? (
                <Check size={18} aria-hidden="true" />
              ) : (
                <Copy size={18} aria-hidden="true" />
              )}
            </span>
          </button>
        )}

        <div className="tracker-invite-actions">
          {canShare && (
            <button
              type="button"
              className="glass-btn primary-btn"
              onClick={() =>
                void navigator.share({ title: name, text: message, url: link }).catch(() => {})
              }
            >
              Compartir
            </button>
          )}
          <button
            type="button"
            className="glass-btn"
            onClick={async () => {
              if (await copyWithToast(link, 'Enlace copiado')) flag('link');
            }}
          >
            {copied === 'link' ? (
              <>
                <span key="done" className="icon-swap inline-flex" aria-hidden="true">
                  <Check size={16} />
                </span>{' '}
                Copiado
              </>
            ) : (
              'Copiar enlace'
            )}
          </button>
          <button
            type="button"
            className="glass-btn"
            onClick={() =>
              window.open(
                `https://wa.me/?text=${encodeURIComponent(code ? link : `${message} ${link}`)}`,
                '_blank',
                'noopener,noreferrer',
              )
            }
          >
            WhatsApp
          </button>
          <button
            type="button"
            className="glass-btn tracker-invite-wide"
            onClick={() => void downloadQr(link, name)}
          >
            <Download size={16} aria-hidden="true" /> Descargar QR
          </button>
        </div>
      </div>
    </div>
  );
}
