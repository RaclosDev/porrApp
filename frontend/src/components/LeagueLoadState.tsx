import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../services/queryKeys';
import { useAppStore } from '../store/useAppStore';
import LeagueUnavailable from './LeagueUnavailable';
import PaperLoading from './PaperLoading';

export default function LeagueLoadState({ error }: { error?: unknown }) {
  const groupId = useAppStore((state) => state.activeGroupId);
  const client = useQueryClient();
  const queryKey = queryKeys.group(groupId);
  const retrying = useIsFetching({ queryKey, exact: true }) > 0;

  if (error) {
    return (
      <LeagueUnavailable
        retrying={retrying}
        onRetry={
          groupId
            ? () => client.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false })
            : undefined
        }
      />
    );
  }

  return <PaperLoading label="Cargando liga" />;
}
