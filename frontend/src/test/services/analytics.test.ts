import {
  getAnalyticsConsent,
  initAnalytics,
  isAnalyticsAvailable,
  resetAnalyticsConsent,
  setAnalyticsConsent,
  subscribeAnalyticsConsent,
  trackEvent,
} from '../../services/analytics';

const gaScripts = () => document.querySelectorAll('script[src*="googletagmanager.com"]');

describe('analytics', () => {
  beforeEach(() => {
    localStorage.clear();
    document.head.querySelectorAll('script').forEach((script) => script.remove());
  });

  it('no hay elección hasta que el visitante decide', () => {
    expect(getAnalyticsConsent()).toBeNull();
  });

  it('guarda la elección y avisa a los suscriptores', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAnalyticsConsent(listener);

    setAnalyticsConsent('denied');
    expect(getAnalyticsConsent()).toBe('denied');

    resetAnalyticsConsent();
    expect(getAnalyticsConsent()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('ignora valores guardados que no son una elección válida', () => {
    localStorage.setItem('porrapp:analytics-consent', 'quizas');
    expect(getAnalyticsConsent()).toBeNull();
  });

  it('fuera de porrapp.app no carga Google Analytics aunque se acepte', () => {
    expect(isAnalyticsAvailable()).toBe(false);
    setAnalyticsConsent('granted');
    initAnalytics();
    expect(gaScripts()).toHaveLength(0);
  });

  describe('trackEvent', () => {
    afterEach(() => {
      delete window.umami;
      delete window.gtag;
    });

    it('manda el evento a Umami con su detalle', () => {
      const track = vi.fn();
      window.umami = { track };

      trackEvent('acceso', { metodo: 'google' });

      expect(track).toHaveBeenCalledWith('acceso', { metodo: 'google' });
    });

    it('no toca Google Analytics si no se ha cargado por consentimiento', () => {
      const gtag = vi.fn();
      window.gtag = gtag;

      trackEvent('crear_liga');

      expect(gtag).not.toHaveBeenCalled();
    });

    it('sin Umami (bloqueador) o si falla, la app sigue sin errores', () => {
      expect(() => trackEvent('prediccion')).not.toThrow();
      window.umami = {
        track: () => {
          throw new Error('bloqueado');
        },
      };
      expect(() => trackEvent('prediccion')).not.toThrow();
    });
  });
});
