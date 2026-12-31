/**
 * Lo que Umami no debe recibir: el código de una invitación abre una liga privada, y el de una partida
 * en directo el de un torneo o el de un resumen del año, su página. Se cambia por una marca, que basta para contar la visita.
 */
const PRIVATE_CODE = /(^|\/\/[^/]+)(\/(?:join|ver|t|resumen|marcador\/unirse)\/)[^/?#]+/;

export function hidePrivateCodes(url: string): string {
  return url.replace(PRIVATE_CODE, '$1$2codigo');
}

interface UmamiPayload {
  url?: string;
  referrer?: string;
}

/** Nombre al que apunta `data-before-send` en index.html. */
const HOOK = 'porrappUmamiBeforeSend';

export function installUmamiPrivacy(): void {
  Object.assign(window, {
    [HOOK]: (_type: string, payload: UmamiPayload) => ({
      ...payload,
      ...(payload.url && { url: hidePrivateCodes(payload.url) }),
      ...(payload.referrer && { referrer: hidePrivateCodes(payload.referrer) }),
    }),
  });
}
