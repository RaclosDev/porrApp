import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { fetchAdminRecaps } from '../../services/endpoints/recaps';
import { queryKeys } from '../../services/queryKeys';
import type { YearRecapAdminRow } from '../../types/api';
import { dateTime } from './adminFormat';

const when = (at: string | null) => (at ? dateTime.format(new Date(at)) : '—');

const opened = (row: YearRecapAdminRow) => row.firstOpenedAt !== null;

/** Quién ha visto su resumen del año: primero quien aún no lo ha abierto. */
export default function AdminRecaps() {
  const { data, isError } = useQuery({
    queryKey: queryKeys.adminRecaps(),
    queryFn: fetchAdminRecaps,
    refetchInterval: 60_000,
    retry: false,
  });
  if (isError) return <p role="alert">No se ha podido cargar quién ha visto el resumen.</p>;
  if (!data) return null;
  if (data.length === 0) return <p>Todavía no hay resúmenes preparados.</p>;

  const rows = [...data].sort((a, b) => Number(opened(a)) - Number(opened(b)));
  const count = (test: (row: YearRecapAdminRow) => unknown) => data.filter(test).length;
  return (
    <>
      <p className="admin-list-count">
        Lo han visto {count(opened)} de {data.length} · {count((r) => r.finishedAt)} hasta el final
        · {count((r) => r.sharedAt)} compartidos
      </p>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Nombre</th>
              <th scope="col">Enviado</th>
              <th scope="col">Visto</th>
              <th scope="col">Veces</th>
              <th scope="col">Hasta el final</th>
              <th scope="col">Compartido</th>
              <th scope="col">
                <span className="sr-only">Resumen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.year}-${row.userId}`}>
                <td className="is-head is-strong">{row.name}</td>
                <td data-label="Enviado">{when(row.sentAt)}</td>
                <td data-label="Visto">
                  {row.firstOpenedAt ? when(row.firstOpenedAt) : 'Sin abrir'}
                </td>
                <td data-label="Veces">{row.openCount}</td>
                <td data-label="Hasta el final">{when(row.finishedAt)}</td>
                <td data-label="Compartido">{when(row.sharedAt)}</td>
                <td data-label="Resumen">
                  <a
                    href={`/resumen/${row.token}?vista`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Ver el resumen de ${row.name}`}
                  >
                    <ExternalLink size={16} aria-hidden="true" />
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
