// Shared Node-only real-GLB fixture; textures are omitted, geometry and rigs are preserved.
// Imported by real-asset tests run with node --experimental-vm-modules; no packages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const context = vm.createContext({ console, TextDecoder, TextEncoder, ArrayBuffer,
  Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  Float32Array, Float64Array, DataView, URL, setTimeout, clearTimeout, performance });
const modules = new Map();
const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
// This test never creates a physics world; Boss receives a body stub below.
const rapier = new vm.SyntheticModule(['default'], function () { this.setExport('default', {}); }, { context });
async function link(specifier, parent) {
  if (specifier === 'three') return three;
  if (specifier.startsWith('three/addons/')) specifier = new URL('../vendor/three/examples/jsm/' + specifier.slice('three/addons/'.length), import.meta.url).pathname;
  if (specifier.startsWith('https://esm.sh/@dimforge/')) return rapier;
  const path = resolve(dirname(parent.identifier), specifier);
  if (modules.has(path)) return modules.get(path);
  const module = new vm.SourceTextModule(await readFile(path, 'utf8'), { context, identifier: path });
  modules.set(path, module);
  await module.link(link);
  return module;
}
const loaderModule = await link('./vendor/three/examples/jsm/loaders/GLTFLoader.js', { identifier: root + '/test.js' });
await loaderModule.evaluate();
const bossModule = await link('./src/boss.js', { identifier: root + '/test.js' });
await bossModule.evaluate();
const { Boss, WARDEN, WITCH } = bossModule.namespace;
const retarget = modules.get(root + '/src/retarget.js').namespace.retargetClips;

async function model(file) {
  const bytes = await readFile(resolve(root, 'assets/models', file));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString());
  // Preserve the real mesh, weights, rig and clips; avoid DOM-only image decoding in Node.
  json.materials = (json.materials || []).map(() => ({}));
  delete json.images; delete json.textures; delete json.samplers;
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const chunk = Buffer.from(text), tail = bytes.subarray(20 + length);
  const out = Buffer.alloc(20 + chunk.length + tail.length);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(chunk.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  chunk.copy(out, 20); tail.copy(out, 20 + chunk.length);
  const array = new ArrayBuffer(out.length); new Uint8Array(array).set(out);
  return new loaderModule.namespace.GLTFLoader().parseAsync(array, '');
}

export { model, modules, context };
