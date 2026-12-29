import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Los rAF se ejecutan al vaciar la cola: así se ve cada recolocación sin esperar fotogramas. */
const frames: FrameRequestCallback[] = [];
const flush = () => {
  while (frames.length) frames.shift()?.(0);
};
const settle = async () => {
  await Promise.resolve();
  flush();
  await Promise.resolve();
  flush();
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  // jsdom no maqueta: cada pestaña mide 100 px y va una detrás de otra.
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(4);
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return Array.from(this.parentElement?.children ?? []).indexOf(this) * 100;
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('installSlidingTabs', () => {
  it('lleva el resalte a la pestaña activa y lo mueve cuando cambia', async () => {
    document.body.innerHTML = `
      <div class="tabs">
        <button class="tabs-tab is-active">Uno</button>
        <button class="tabs-tab">Dos</button>
      </div>`;
    const { installSlidingTabs } = await import('../../services/slidingTabs');
    installSlidingTabs();
    await settle();
    const group = document.querySelector<HTMLElement>('.tabs')!;
    expect(group.classList.contains('has-slider')).toBe(true);
    expect(group.classList.contains('slider-ready')).toBe(true);
    expect(group.style.getPropertyValue('--ind-x')).toBe('0px');
    expect(group.style.getPropertyValue('--ind-w')).toBe('100px');

    const [first, second] = Array.from(group.children);
    first?.classList.remove('is-active');
    second?.classList.add('is-active');
    await settle();
    expect(group.style.getPropertyValue('--ind-x')).toBe('100px');
    expect(second?.classList.contains('slider-active')).toBe(true);
    expect(first?.classList.contains('slider-active')).toBe(false);
  });

  it('una vez colocado no vuelve a tocar nada, tampoco en un grupo oculto', async () => {
    document.body.innerHTML = `
      <div class="tabs"><button class="is-active">Uno</button><button>Dos</button></div>
      <div class="tabs"><button>Uno</button><button>Dos</button></div>`;
    for (let i = 0; i < 5; i++) await settle();
    const seen: MutationRecord[] = [];
    const watcher = new MutationObserver((records) => seen.push(...records));
    watcher.observe(document.body, { attributes: true, subtree: true });
    // Un cambio de verdad recoloca los dos grupos una vez; a partir de ahí, nada.
    document.querySelectorAll('.tabs').forEach((group) => group.lastElementChild?.remove());
    for (let i = 0; i < 5; i++) await settle();
    seen.length = 0;
    for (let i = 0; i < 5; i++) await settle();
    watcher.disconnect();
    expect(seen).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });

  it('prefiere la pestaña seleccionada a los conmutadores pulsados y se aparta si no hay una clara', async () => {
    document.body.innerHTML = `
      <div class="tabs" role="tablist">
        <button class="tabs-tab" aria-selected="false">Cuadro</button>
        <button class="tabs-tab" aria-selected="true">Grupos</button>
        <button class="tabs-tab" aria-pressed="true">Partidos</button>
      </div>`;
    await settle();
    const group = document.querySelector<HTMLElement>('.tabs')!;
    expect(group.style.getPropertyValue('--ind-x')).toBe('100px');

    group
      .querySelectorAll('[aria-selected]')
      .forEach((tab) => tab.removeAttribute('aria-selected'));
    group.children[0]?.setAttribute('aria-pressed', 'true');
    await settle();
    // Dos pulsados a la vez: no hay una activa clara y cada una conserva su propio estilo.
    expect(group.classList.contains('has-slider')).toBe(false);
  });
});
