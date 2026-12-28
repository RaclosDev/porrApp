import { UserAvatar } from './Avatar';
import type { Group } from '../types/api';

/** Nombres que se escriben junto a las caras; el resto se cuenta. */
const NAMED = 2;

/** Quién hay ya dentro: las caras y, debajo, los primeros nombres y cuántos más. */
export default function InvitationPeople({
  members,
  total,
}: {
  members: NonNullable<Group['invitationMembers']>;
  total?: number | null;
}) {
  if (members.length === 0) return null;
  const names = members.slice(0, NAMED).map(({ name }) => name);
  const others = Math.max(total ?? 0, members.length) - names.length;
  const text =
    others > 0
      ? `${names.join(', ')} y ${total ? `${others} más` : 'más gente'}`
      : `${names.join(' y ')} ya ${names.length === 1 ? 'está' : 'están'} dentro`;
  return (
    <div className="invite-people">
      <span className="invite-people__faces" aria-hidden="true">
        {members.map(({ name, avatarUrl }, index) => (
          <UserAvatar key={`${name}-${index}`} url={avatarUrl} name={name} size={40} />
        ))}
      </span>
      <p className="invite-people__names">{text}</p>
    </div>
  );
}
