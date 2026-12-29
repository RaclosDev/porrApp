/**
 * Al desmontar un diálogo, su entrada se quita con un `history.back()` que llega unos turnos después: en la
 * prueba siguiente contaría como un «Atrás» de verdad. Se espera en turnos sueltos porque, con la máquina
 * cargada, una sola espera larga puede acabar antes, y hasta que el historial ya no esté en la de un diálogo.
 */
export async function historySettled() {
  const inDialog = () =>
    Boolean((window.history.state as { porrappDialog?: unknown } | null)?.porrappDialog);
  for (let turn = 0; turn < 6 || (turn < 200 && inDialog()); turn++)
    await new Promise((done) => setTimeout(done, 2));
}
