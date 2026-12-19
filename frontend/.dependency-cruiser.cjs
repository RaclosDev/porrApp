/**
 * Dependencias entre archivos de la web. De momento una sola regla: nada de ciclos de importación,
 * que rompen la carga diferida y el orden de arranque de los módulos. Los imports solo de tipos no
 * cuentan (desaparecen al compilar) y los `import()` diferidos tampoco: se resuelven cuando ya está todo cargado.
 * El ciclo que ya existía está en `.dependency-cruiser-known-violations.json`; la regla salta con los nuevos.
 */
module.exports = {
  forbidden: [
    {
      name: 'sin-ciclos',
      severity: 'error',
      comment: 'Dos archivos que se importan entre sí, directamente o dando la vuelta por otros.',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['dynamic-import'] } },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^src/test' },
    tsPreCompilationDeps: false,
    tsConfig: { fileName: 'tsconfig.app.json' },
  },
};
