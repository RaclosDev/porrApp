import PaperLoading from '../components/PaperLoading';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../context/leagueData';
import { featuredGroupQuery } from '../services/queries';
import { safeLocal } from '../services/safeStorage';

/** Entrada desde LinkedIn: activa el modo invitado, abre la liga pública destacada y lleva a Inicio. */
export default function LinkedInEntry() {
  const navigate = useNavigate();
  const { changeGroup } = useSession();
  const { data: featured, isError } = useQuery(featuredGroupQuery());

  useEffect(() => {
    if (!featured && !isError) return;
    safeLocal.setItem('guest_mode', 'true');
    if (featured) {
      safeLocal.setItem('activeGroupId', String(featured.id));
      changeGroup(featured.id);
    }
    navigate('/', { replace: true });
  }, [featured, isError, navigate, changeGroup]);

  return <PaperLoading label="Cargando liga" />;
}
