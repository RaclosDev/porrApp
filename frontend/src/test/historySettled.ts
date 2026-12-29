/**
 * Al desmontar un diálogo, su entrada se quita con un `history.back()` que llega unos turnos después: en la
 * prueba siguiente contaría como un «Atrás» de verdad. Se espera en turnos sueltos porque, con la máquina
 * cargada, una sola espera larga puede acabar antes.
 */
export async function historySettled() {
  for (let turn = 0; turn < 6; turn++) await new Promise((done) => setTimeout(done, 2));
}
