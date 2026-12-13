import SheetDialog from '../SheetDialog';
import InvitePanel from './InvitePanel';
import { joinLink } from '../../utils/leagueInvite';

interface Props {
  name: string;
  joinCode: string;
  title?: string;
  /** Otro destino que la liga (un torneo): su enlace, lo que se dice al compartirlo y una nota. */
  link?: string;
  message?: string;
  qrLabel?: string;
  note?: string;
  onClose: () => void;
}

/** Hoja de invitar, la misma en todas las clases de liga: QR, código y enlace. */
export default function LeagueInviteDialog({
  name,
  joinCode,
  title = 'Invitar a la liga',
  link,
  message,
  qrLabel = `Código QR para unirse a ${name}`,
  note,
  onClose,
}: Props) {
  return (
    <SheetDialog title={title} onClose={onClose}>
      <div className="sheet-dialog-body league-invite-sheet">
        {note && <p className="league-invite-note">{note}</p>}
        <InvitePanel
          name={name}
          link={link ?? joinLink(joinCode)}
          code={link ? undefined : joinCode}
          message={message}
          qrLabel={qrLabel}
        />
      </div>
    </SheetDialog>
  );
}
