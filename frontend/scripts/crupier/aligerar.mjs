// Aligera el modelo del crupier recién exportado de Blender y lo deja en public/poker/crupier.glb: las
// normales y los pesos del esqueleto en un byte, y las posiciones y las animaciones con menos decimales, que
// comprimen mejor. three.js lo lee tal cual (KHR_mesh_quantization): ni descodificador ni cambios en la escena.
// Se puede repetir sobre un modelo ya aligerado.
// Uso, desde frontend/: npm run crupier:aligerar -- <modelo.glb>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const FLOAT = 5126;
const BYTE = 5120;
const UBYTE = 5121;
const BYTES = { [BYTE]: 1, [UBYTE]: 1, 5122: 2, 5123: 2, 5125: 4, [FLOAT]: 4 };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** Medio milímetro en un muñeco de cuatro metros: muy por debajo de un píxel. */
const POSITION_STEP = 1 / 2048;
const ANIMATION_STEP = 1 / 16384;

const output = fileURLToPath(new URL('../../public/poker/crupier.glb', import.meta.url));
const source = readFileSync(process.argv[2] ?? output);
const jsonLength = source.readUInt32LE(12);
const gltf = JSON.parse(source.subarray(20, 20 + jsonLength));
const binary = source.subarray(28 + jsonLength);

const attribute = new Map();
for (const { primitives } of gltf.meshes)
  for (const { attributes, indices } of primitives) {
    for (const [name, accessor] of Object.entries(attributes)) attribute.set(accessor, name);
    attribute.set(indices, 'INDEX');
  }
const animated = new Set(gltf.animations.flatMap((a) => a.samplers.map((s) => s.output)));

/** Los valores de un acceso, seguidos (sin los huecos del `byteStride`). */
function read({ bufferView, byteOffset = 0, count, type, componentType }) {
  const view = gltf.bufferViews[bufferView];
  const start = (view.byteOffset ?? 0) + byteOffset;
  const row = SIZE[type] * BYTES[componentType];
  const stride = view.byteStride ?? row;
  const rows = Array.from({ length: count }, (_, i) =>
    binary.subarray(start + i * stride, start + i * stride + row),
  );
  return Buffer.concat(rows);
}
const floats = (bytes) => new Float32Array(new Uint8Array(bytes).buffer);
const snapped = (bytes, step) => floats(bytes).map((value) => Math.round(value / step) * step);

const parts = [];
const views = [];
const stored = new Map();
let length = 0;
/** Guarda unos datos y devuelve su vista; los repetidos se guardan una vez. */
function store(bytes, extra) {
  const key = createHash('sha1').update(bytes).update(JSON.stringify(extra)).digest('hex');
  if (!stored.has(key)) {
    const padding = (4 - (length % 4)) % 4;
    parts.push(Buffer.alloc(padding), bytes);
    length += padding;
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...extra });
    length += bytes.length;
    stored.set(key, views.length - 1);
  }
  return stored.get(key);
}

gltf.accessors.forEach((accessor, index) => {
  const name = attribute.get(index);
  const isFloat = accessor.componentType === FLOAT;
  let bytes = read(accessor);
  const extra = name ? { target: name === 'INDEX' ? 34963 : 34962 } : {};
  if (name === 'NORMAL') {
    // Tres bytes y uno de relleno: el formato pide filas de cuatro.
    extra.byteStride = 4;
    const values = isFloat ? floats(bytes).map((v) => v * 127) : new Int8Array(bytes);
    const packed = new Int8Array(accessor.count * 4);
    values.forEach((v, i) => (packed[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(v)));
    bytes = Buffer.from(packed.buffer);
    Object.assign(accessor, { componentType: BYTE, normalized: true });
    delete accessor.min;
    delete accessor.max;
  } else if (name === 'POSITION') {
    const values = snapped(bytes, POSITION_STEP);
    const axis = (i) => values.filter((_, position) => position % 3 === i);
    accessor.min = [0, 1, 2].map((i) => axis(i).reduce((a, b) => Math.min(a, b)));
    accessor.max = [0, 1, 2].map((i) => axis(i).reduce((a, b) => Math.max(a, b)));
    bytes = Buffer.from(values.buffer);
  } else if (name === 'WEIGHTS_0' && isFloat) {
    const values = floats(bytes);
    const packed = new Uint8Array(values.length);
    for (let i = 0; i < values.length; i += 4) {
      const row = [...values.subarray(i, i + 4)].map((v) => Math.round(v * 255));
      // Tienen que sumar justo 1: el redondeo que sobra o falta va al hueso que más manda.
      row[row.indexOf(Math.max(...row))] += 255 - row.reduce((a, b) => a + b);
      packed.set(row, i);
    }
    bytes = Buffer.from(packed.buffer);
    Object.assign(accessor, { componentType: UBYTE, normalized: true });
  } else if (animated.has(index) && isFloat) {
    bytes = Buffer.from(snapped(bytes, ANIMATION_STEP).buffer);
    delete accessor.min;
    delete accessor.max;
  }
  accessor.bufferView = store(bytes, extra);
  delete accessor.byteOffset;
});

const align = (bytes, fill) =>
  Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, fill)]);
const chunk = (type, bytes) => {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(bytes.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, bytes]);
};
const body = align(Buffer.concat(parts), 0);
Object.assign(gltf, {
  buffers: [{ byteLength: body.length }],
  bufferViews: views,
  extensionsUsed: ['KHR_mesh_quantization'],
  extensionsRequired: ['KHR_mesh_quantization'],
});
const chunks = Buffer.concat([
  chunk('JSON', align(Buffer.from(JSON.stringify(gltf)), ' ')),
  chunk('BIN\0', body),
]);
const header = Buffer.alloc(12);
header.write('glTF', 0, 'latin1');
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + chunks.length, 8);
const result = Buffer.concat([header, chunks]);
writeFileSync(output, result);

const kb = (bytes) => `${Math.round(gzipSync(bytes).length / 1000)} KB`;
console.log(`crupier.glb: ${kb(source)} → ${kb(result)} comprimido`);
