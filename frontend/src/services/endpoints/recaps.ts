/** El resumen del año: se abre con el enlace personal, sin sesión. */
import type { YearRecap, YearRecapAdminRow } from '../../types/api';
import { request } from '../http';

const base = (token: string) => `/recaps/${encodeURIComponent(token)}`;

export const fetchRecap = (token: string) => request<YearRecap>(base(token));

export type RecapEvent = 'OPENED' | 'FINISHED' | 'SHARED';

export const recordRecapEvent = (token: string, event: RecapEvent) =>
  request<void>(`${base(token)}/events`, { method: 'POST', json: { event } });

/** Quién lo ha visto, para el panel de gestión. */
export const fetchAdminRecaps = () => request<YearRecapAdminRow[]>('/admin/recaps');
