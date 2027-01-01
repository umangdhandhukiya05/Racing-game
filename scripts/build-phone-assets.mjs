/**
 * Builds the lighter models and sky that phones load, from the full ones in public/assets.
 * Output goes to public/assets/phone. Run it again after changing a model:
 *
 *   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
 *   node scripts/build-phone-assets.mjs            # everything
 *   node scripts/build-phone-assets.mjs cars       # only: cars | driver | tracks | sky,
 *                                                  # or one track: classic | tunnel | blossom
 *
 * Node, mesh and material names the game looks up are kept, and so is every surface that the
 * physics is built from, so the cars drive the same on phones.
 */
import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { compactPrimitive, dedup, prune, simplifyPrimitive, weldPrimitive, textureCompress } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/assets')
const OUT = path.join(ASSETS, 'phone')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready

const triCount = (p) => (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3

/** Repeatable "random" number, so rebuilding gives the same file */
function seeded(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function simplify(prim, ratio, error) {
  if (triCount(prim) < 60) return
  weldPrimitive(prim)
  simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error })
}

/**
 * Stronger than `simplify`: also removes leftover specks, and with `acrossEdges` joins parts whose
 * shading differs, which suits things too small for that to show.
 */
function crush(prim, ratio, error, acrossEdges = false) {
  if (triCount(prim) < 40) return
  weldPrimitive(prim)
  const indices = new Uint32Array(prim.getIndices().getArray())
  const positions = new Float32Array(prim.getAttribute('POSITION').getArray())
  const target = Math.floor((indices.length * ratio) / 3) * 3
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, target, error, acrossEdges ? ['Prune', 'Permissive'] : ['Prune'])
  prim.setIndices(prim.getIndices().clone().setArray(new Uint32Array(out)))
  compactPrimitive(prim)
}

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const averages = new Map()

/** A material's overall colour in linear RGB, with its texture averaged in */
async function flatColor(mat) {
  const [r, g, b] = mat.getBaseColorFactor()
  const tex = mat.getBaseColorTexture()
  if (!tex) return [r, g, b]
  if (!averages.has(tex)) {
    const { data, info } = await sharp(tex.getImage()).removeAlpha().resize(16, 16, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
    const sum = [0, 0, 0]
    for (let i = 0; i < data.length; i++) sum[i % info.channels] += toLinear(data[i] / 255)
    averages.set(tex, sum.map((v) => v / (info.width * info.height)))
  }
  const t = averages.get(tex)
  return [r * t[0], g * t[1], b * t[2]]
}

/** Joins primitives into one that carries each part's colour in its vertices */
async function joinWithColors(doc, mesh, prims, name, metallic, roughness) {
  const buffer = doc.getRoot().listBuffers()[0]
  const pos = []
  const norm = []
  const col = []
  const idx = []
  for (const p of prims) {
    const color = await flatColor(p.getMaterial())
    const P = p.getAttribute('POSITION')
    const N = p.getAttribute('NORMAL')
    const base = pos.length / 3
    const v = []
    for (let i = 0; i < P.getCount(); i++) {
      pos.push(...P.getElement(i, v))
      norm.push(...N.getElement(i, v))
      col.push(...color.map((c) => Math.round(Math.min(1, c) * 65535)))
    }
    const I = p.getIndices()
    if (I) for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i))
    else for (let i = 0; i < P.getCount(); i++) idx.push(base + i)
  }
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
  const mat =
    doc.getRoot().listMaterials().find((m) => m.getName() === name) ??
    doc.createMaterial(name).setMetallicFactor(metallic).setRoughnessFactor(roughness)
  const joined = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
    .setAttribute('NORMAL', acc('VEC3', new Float32Array(norm)))
    .setAttribute('COLOR_0', acc('VEC3', new Uint16Array(col)).setNormalized(true))
    .setIndices(acc('SCALAR', pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)))
  for (const p of prims) mesh.removePrimitive(p)
  mesh.addPrimitive(joined)
}

/** Splits a primitive into its separate, unconnected pieces, each a list of vertex numbers */
function findPieces(prim) {
  const P = prim.getAttribute('POSITION').getArray()
  const I = prim.getIndices().getArray()
  const first = new Map()
  const same = new Int32Array(P.length / 3)
  for (let i = 0; i < same.length; i++) {
    const k = `${P[i * 3].toFixed(4)},${P[i * 3 + 1].toFixed(4)},${P[i * 3 + 2].toFixed(4)}`
    if (!first.has(k)) first.set(k, i)
    same[i] = first.get(k)
  }
  const parent = same.map((_, i) => i)
  const root = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]]
    return x
  }
  for (let i = 0; i < I.length; i += 3) {
    parent[root(same[I[i + 1]])] = root(same[I[i]])
    parent[root(same[I[i + 2]])] = root(same[I[i]])
  }
  const pieces = new Map()
  for (let i = 0; i < I.length; i += 3) {
    const r = root(same[I[i]])
    if (!pieces.has(r)) pieces.set(r, [])
    pieces.get(r).push(I[i], I[i + 1], I[i + 2])
  }
  return [...pieces.values()]
}

/** Removes pieces shorter than `size` metres from corner to corner */
function dropSmallPieces(prim, size) {
  const P = prim.getAttribute('POSITION').getArray()
  const kept = findPieces(prim).filter((piece) => {
    const span = [0, 1, 2].map((a) => {
      let [lo, hi] = [Infinity, -Infinity]
      for (const v of piece) {
        lo = Math.min(lo, P[v * 3 + a])
        hi = Math.max(hi, P[v * 3 + a])
      }
      return hi - lo
    })
    return Math.hypot(...span) >= size
  })
  if (kept.length === 0) return false
  const indices = prim.getIndices()
  prim.setIndices(indices.clone().setArray(new (indices.getArray().constructor)(kept.flat())))
  return true
}

/**
 * Thins out grass, petals and leaves, which are thousands of separate little pieces: keeps a share
 * of them and grows those to fill the gaps. The pieces are left in shuffled order, so drawing just
 * the first part of the list gives an even thinner version for far away.
 */
function thinPieces(doc, prim, keep, grow) {
  const P = prim.getAttribute('POSITION').getArray()
  const N = prim.getAttribute('NORMAL')?.getArray()
  const list = findPieces(prim)
  const random = seeded(list.length + 7)
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  const pos = []
  const norm = []
  const idx = []
  for (const piece of list.slice(0, Math.max(1, Math.round(list.length * keep)))) {
    const verts = [...new Set(piece)]
    const c = [0, 1, 2].map((a) => verts.reduce((s, v) => s + P[v * 3 + a], 0) / verts.length)
    const remap = new Map()
    for (const v of verts) {
      remap.set(v, pos.length / 3)
      for (let a = 0; a < 3; a++) {
        // Grass only widens: growing it upwards would lift its roots or hide the road
        const g = a === 1 ? grow.y : grow.xz
        pos.push(c[a] + (P[v * 3 + a] - c[a]) * g)
        norm.push(N ? N[v * 3 + a] : a === 1 ? 1 : 0)
      }
    }
    for (const v of piece) idx.push(remap.get(v))
  }
  const buffer = doc.getRoot().listBuffers()[0]
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
  for (const s of prim.listSemantics()) prim.setAttribute(s, null)
  prim
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos)))
    .setAttribute('NORMAL', acc('VEC3', new Float32Array(norm)))
    .setIndices(acc('SCALAR', pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx)))
}

async function save(doc, rel, textureSize) {
  await doc.transform(
    prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }),
    dedup({ keepUniqueNames: true }),
    textureCompress({ encoder: sharp, resize: [textureSize, textureSize], quality: 82 }),
  )
  const file = path.join(OUT, rel)
  await mkdir(path.dirname(file), { recursive: true })
  await io.write(file, doc)
  let tris = 0
  let calls = 0
  for (const n of doc.getRoot().listNodes()) {
    for (const p of n.getMesh()?.listPrimitives() ?? []) {
      tris += triCount(p)
      calls++
    }
  }
  console.log(rel.padEnd(36), `${((await stat(file)).size / 1e6).toFixed(1)} MB`, `${Math.round(tris).toLocaleString()} triangles`, `${calls} parts`)
}

// ---- Cars ------------------------------------------------------------------------------------

/** Looked up by name in the game, see-through, glowing or painted: these stay separate */
const CAR_KEEP = /^(Glass|Lens|Lamp_|LED|Plate$|Mesh_|Screens|Paint_|Race_)/i
/** Same pattern as in src/utils/carDamage.ts: parts that never dent */
const CAR_NO_DAMAGE =
  /^(Seat|Carpet|Headliner|Screen|Speaker|Pedal|Belt|Cage|Tyre|Tread|Sidewall|Mirror|Plate|Skin|Wood|Disc|Pad|Caliper|Lamp_|LED|Projector|Reflector|Lens|Arch|Under|Chassis|Spring|Damper|Exhaust|Cast|Bolt)/i

async function buildCar(name) {
  const doc = await io.read(path.join(ASSETS, 'models/cars', name))
  for (const mesh of doc.getRoot().listMeshes()) {
    const isWheel = doc.getRoot().listNodes().some((n) => n.getMesh() === mesh && /^Wheel_/.test(n.getName()))
    const groups = new Map()
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial()
      const matName = mat.getName()
      const isPaint = /^(Paint_|Race_)/i.test(matName)
      simplify(prim, isPaint ? 0.3 : isWheel ? 0.22 : 0.16, isPaint ? 0.002 : 0.012)
      if (CAR_KEEP.test(matName) && !isWheel) {
        mat.setNormalTexture(null)
        continue
      }
      // The names decide whether the joined part can dent, so they must match the patterns above
      const shiny = mat.getMetallicFactor() > 0.5
      const mirror = shiny && mat.getRoughnessFactor() < 0.2
      const inert = isWheel || CAR_NO_DAMAGE.test(matName)
      const key = `${inert ? 'Under' : 'Body'}_${mirror ? 'Mirror' : shiny ? 'Metal' : 'Matte'}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(prim)
    }
    for (const [key, prims] of groups) {
      const [metal, rough] = key.endsWith('Mirror') ? [1, 0.08] : key.endsWith('Metal') ? [0.9, 0.38] : [0, 0.75]
      await joinWithColors(doc, mesh, prims, key, metal, rough)
    }
  }
  await save(doc, `models/cars/${name}`, 512)
}

async function buildDriver() {
  const name = 'biker_rigged_tpose.glb'
  const doc = await io.read(path.join(ASSETS, 'models/characters', name))
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) crush(p, 0.14, 0.01, true)
  await save(doc, `models/characters/${name}`, 512)
}

// ---- Tracks ----------------------------------------------------------------------------------

/** Pipes, railings and machines: too small for their texture to show, so a flat colour will do */
const CITY_SMALL_PARTS = /^(Steel|Galv|Pipe|Unit|Tank|Grille|Cable|Dark|Bag|Deck|Sticker|Alu|Wood|Cont_Grey)/i
/** Separate details smaller than this (metres) are left out of the buildings */
const CITY_DETAIL_M = 0.45

/** A copy of one building's parts, moved to where they sit inside the building */
function bakeParts(doc, building) {
  const buffer = doc.getRoot().listBuffers()[0]
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
  const inverse = invert(building.getWorldMatrix())
  const byMaterial = new Map()
  building.traverse((node) => {
    const m = multiply(inverse, node.getWorldMatrix())
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const mat = prim.getMaterial()
      if (!byMaterial.has(mat)) byMaterial.set(mat, { pos: [], norm: [], uv: [], idx: [] })
      const out = byMaterial.get(mat)
      const [P, N, T, I] = [prim.getAttribute('POSITION'), prim.getAttribute('NORMAL'), prim.getAttribute('TEXCOORD_0'), prim.getIndices()]
      const base = out.pos.length / 3
      const v = []
      for (let i = 0; i < P.getCount(); i++) {
        const [x, y, z] = P.getElement(i, v)
        for (let r = 0; r < 3; r++) out.pos.push(m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r])
        const [nx, ny, nz] = N.getElement(i, v)
        const n = [0, 1, 2].map((r) => m[r] * nx + m[4 + r] * ny + m[8 + r] * nz)
        const len = Math.hypot(...n) || 1
        out.norm.push(...n.map((c) => c / len))
        out.uv.push(...(T ? T.getElement(i, v).slice(0, 2) : [0, 0]))
      }
      for (let i = 0; i < I.getCount(); i++) out.idx.push(base + I.getScalar(i))
    }
  })
  return [...byMaterial].map(([mat, out]) => {
    const prim = doc
      .createPrimitive()
      .setMaterial(mat)
      .setAttribute('POSITION', acc('VEC3', new Float32Array(out.pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(out.norm)))
      .setIndices(acc('SCALAR', new Uint32Array(out.idx)))
    if (mat.getBaseColorTexture() || mat.getEmissiveTexture()) prim.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(out.uv)))
    return prim
  })
}

function multiply(a, b) {
  const out = new Array(16).fill(0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return out
}

/** Inverse of a move + turn + scale matrix */
function invert(m) {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  const r = [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ]
  const t = r.map((row) => -(row[0] * m[12] + row[1] * m[13] + row[2] * m[14]))
  return [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, t[0], t[1], t[2], 1]
}

async function buildClassic() {
  const doc = await io.read(path.join(ASSETS, 'models/tracks/classic_map.glb'))
  const root = doc.getRoot()
  const library = root.listNodes().filter((n) => /^LIB_/i.test(n.getName()))
  for (const node of library) {
    const all = []
    node.traverse((n) => all.push(n))
    for (const n of all) n.dispose() // the game hides these templates anyway
  }
  const buildings = root.listNodes().filter((n) => /^(BLDG|TOWER)_\d+_\d+$/i.test(n.getName()))
  const models = new Map()
  for (const building of buildings) {
    const inverse = invert(building.getWorldMatrix())
    const parts = []
    building.traverse((n) => {
      if (n.getMesh()) parts.push([n.getMesh().getName(), ...multiply(inverse, n.getWorldMatrix()).map((v) => v.toFixed(2).replace('-0.00', '0.00'))].join())
    })
    const signature = parts.sort().join('|')
    if (!models.has(signature)) {
      const mesh = doc.createMesh(`${building.getName()}_Model`)
      const joinable = new Map()
      for (const prim of bakeParts(doc, building)) {
        const mat = prim.getMaterial()
        const small = CITY_SMALL_PARTS.test(mat.getName())
        if (triCount(prim) > 150 && !dropSmallPieces(prim, CITY_DETAIL_M)) continue
        crush(prim, small ? 0.2 : 0.35, small ? 0.02 : 0.006, small)
        if (triCount(prim) === 0) continue
        mesh.addPrimitive(prim)
        const glows = Math.max(...mat.getEmissiveFactor()) > 0 || mat.getEmissiveTexture()
        if (glows || (mat.getBaseColorTexture() && !small) || mat.getAlphaMode() !== 'OPAQUE') continue
        const key = mat.getMetallicFactor() > 0.5 ? 'City_Metal' : 'City_Matte'
        joinable.set(key, [...(joinable.get(key) ?? []), prim])
      }
      for (const [key, prims] of joinable) {
        await joinWithColors(doc, mesh, prims, key, key === 'City_Metal' ? 0.85 : 0, key === 'City_Metal' ? 0.4 : 0.75)
      }
      models.set(signature, mesh)
    }
    const old = []
    building.traverse((n) => n !== building && old.push(n))
    for (const n of old) n.dispose()
    building.setMesh(models.get(signature))
  }
  console.log(`  ${buildings.length} buildings, ${models.size} different models`)
  await save(doc, 'models/tracks/classic_map.glb', 512)
}

async function buildTunnel() {
  const doc = await io.read(path.join(ASSETS, 'models/tracks/new_map.glb'))
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      if (/^M_GRASS_/.test(p.getMaterial()?.getName() ?? '')) thinPieces(doc, p, 0.22, { xz: 2.4, y: 1 })
    }
  }
  await save(doc, 'models/tracks/new_map.glb', 2048)
}

async function buildBlossom() {
  const doc = await io.read(path.join(ASSETS, 'models/tracks/Blossam_map.glb'))
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial()?.getName() ?? ''
      const dense = /Dense/.test(mesh.getName())
      if (/^SK_Pink/.test(mat)) {
        simplify(p, 0.34, 0.2)
        thinPieces(doc, p, dense ? 0.16 : 0.3, { xz: 1.7, y: 1.7 })
      } else if (/^SK_(Center|Leaf)$/.test(mat)) {
        thinPieces(doc, p, mat === 'SK_Leaf' ? 0.2 : 0.06, { xz: 1.8, y: 1.8 })
      } else if (mat === 'SK_Bark') {
        simplify(p, 0.2, 0.02)
      } else if (/^GR_/.test(mat)) {
        thinPieces(doc, p, /Hair/i.test(mesh.getName()) ? 0.12 : 0.4, { xz: 2.6, y: 1 })
      } else if (!/^RT_/.test(mat)) {
        simplify(p, 0.3, 0.006) // temples and pagodas; RT_ is road and fence, which are physics
      }
    }
  }
  await save(doc, 'models/tracks/Blossam_map.glb', 512)
}

// ---- Sky -------------------------------------------------------------------------------------

/** Halves a Radiance .hdr picture in both directions, averaging light rather than pixels */
async function buildSky() {
  const file = await readFile(path.join(ASSETS, 'hdri/clarens_midday_4k.hdr'))
  const head = /-Y (\d+) \+X (\d+)\n/.exec(file.subarray(0, 2048).toString('latin1'))
  const [h, w] = [Number(head[1]), Number(head[2])]
  let at = head.index + head[0].length
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    at += 4
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < w; ) {
        const n = file[at++]
        if (n > 128) {
          const v = file[at++]
          for (let k = 0; k < n - 128; k++) px[(y * w + x++) * 4 + c] = v
        } else for (let k = 0; k < n; k++) px[(y * w + x++) * 4 + c] = file[at++]
      }
    }
  }
  const [W, H] = [w / 2, h / 2]
  const chunks = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`, 'latin1')]
  const row = new Uint8Array(W * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const rgb = [0, 0, 0]
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = ((y * 2 + dy) * w + x * 2 + dx) * 4
        const f = px[i + 3] ? 2 ** (px[i + 3] - 136) / 4 : 0
        for (let a = 0; a < 3; a++) rgb[a] += px[i + a] * f
      }
      const max = Math.max(...rgb)
      const e = max > 1e-32 ? Math.floor(Math.log2(max)) + 1 : -128
      for (let a = 0; a < 3; a++) row[a * W + x] = max > 1e-32 ? Math.min(255, rgb[a] * 2 ** (8 - e)) : 0
      row[3 * W + x] = max > 1e-32 ? e + 128 : 0
    }
    const out = [2, 2, W >> 8, W & 255]
    for (let c = 0; c < 4; c++) {
      const line = row.subarray(c * W, (c + 1) * W)
      for (let x = 0; x < W; ) {
        let run = 1
        while (run < 127 && x + run < W && line[x + run] === line[x]) run++
        if (run > 3) {
          out.push(128 + run, line[x])
          x += run
          continue
        }
        const start = x
        while (x < W && x - start < 128 && !(x + 3 < W && line[x] === line[x + 1] && line[x] === line[x + 2] && line[x] === line[x + 3])) x++
        out.push(x - start, ...line.subarray(start, x))
      }
    }
    chunks.push(Buffer.from(out))
  }
  await mkdir(path.join(OUT, 'hdri'), { recursive: true })
  const data = Buffer.concat(chunks)
  await writeFile(path.join(OUT, 'hdri/clarens_midday_4k.hdr'), data)
  console.log('hdri/clarens_midday_4k.hdr'.padEnd(36), `${(data.length / 1e6).toFixed(1)} MB`, `${W}x${H}`)
}

const only = process.argv[2]
const jobs = {
  cars: async () => {
    for (const f of await readdir(path.join(ASSETS, 'models/cars'))) if (f.endsWith('.glb')) await buildCar(f)
  },
  driver: buildDriver,
  classic: buildClassic,
  tunnel: buildTunnel,
  blossom: buildBlossom,
  sky: buildSky,
}
const wanted = only === 'tracks' ? ['classic', 'tunnel', 'blossom'] : only ? [only] : Object.keys(jobs)
for (const job of wanted) await jobs[job]()
