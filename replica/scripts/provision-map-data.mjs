import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import shp from 'shpjs';

const ARCHIVE_SHA256 = 'e6c435703b13d89fb871cf6f20868c2b283ccf56f314078c45d8197a4035a04b';
const ARCHIVE_NAME = '福建乡镇区划与站点归属_20260928.zip';
const ARCHIVE_BYTES = 8_375_273;
const ROOT_MEMBER = '福建乡镇区划与站点归属_20260928/';
const MANIFEST_SHA256 = '7ddc271b5a2e27c5be16af4e3ed9d47ac90cd348ad9e4a802409d69f3203606f';
const TOWN_GEOJSON_SHA256 = 'e0ce755b43b296481b9a92e73e5ae574bca6df3470aa00ae4a463685980e00f0';
const TOWN_FIELDS = ['PAC', 'NAME', '省代码', '省', '市代码', '市', '类型', '县代码', '县', 'ZNO', '备注'];
const OUTPUT_COUNTS = {
  'fujian.province.geojson': 1,
  'fujian.city.geojson': 9,
  'fujian.county.geojson': 85,
  'nanping.town.geojson': 142,
};
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const replicaRoot = path.resolve(scriptDir, '..');
const archivePath = path.resolve(process.env.JCYB_MAP_ZIP || path.join(replicaRoot, '.local', 'map', 'source', ARCHIVE_NAME));
const outputDir = path.resolve(process.env.JCYB_MAP_OUTPUT_DIR || path.join(replicaRoot, 'public', 'map'));
const checkOnly = process.argv.includes('--check');

function fail(message) {
  throw new Error('BLOCK: ' + message);
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function assert(condition, message) {
  if (!condition) fail(message);
}

function validateCoordinates(value) {
  if (!Array.isArray(value) || value.length === 0) fail('A source geometry has empty or invalid coordinates.');
  if (typeof value[0] === 'number') {
    const longitude = value[0];
    const latitude = value[1];
    assert(Number.isFinite(longitude) && Number.isFinite(latitude), 'A source coordinate is not finite.');
    assert(longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90, 'A source coordinate is outside WGS84 bounds.');
    return;
  }
  for (const item of value) validateCoordinates(item);
}

function validateFeatureCollection(collection, expectedCount, label) {
  assert(collection && collection.type === 'FeatureCollection' && Array.isArray(collection.features), label + ' is not a GeoJSON FeatureCollection.');
  assert(collection.features.length === expectedCount, label + ' feature count is ' + collection.features.length + '; expected ' + expectedCount + '.');
  for (const feature of collection.features) {
    assert(feature && feature.type === 'Feature' && feature.geometry, label + ' contains an invalid feature.');
    assert(['Polygon', 'MultiPolygon'].includes(feature.geometry.type), label + ' contains an unexpected geometry type.');
    validateCoordinates(feature.geometry.coordinates);
  }
}

async function memberBytes(zip, memberPath) {
  const entry = zip.file(ROOT_MEMBER + memberPath);
  assert(entry !== null, 'Required archive member is missing: ' + memberPath + '.');
  return new Uint8Array(await entry.async('uint8array'));
}

async function loadAuthorizedArchive() {
  let bytes;
  try {
    bytes = await readFile(archivePath);
  } catch {
    fail('Authorized map archive is missing. Put ' + ARCHIVE_NAME + ' in replica/.local/map/source/ or set JCYB_MAP_ZIP, then run npm run provision:map.');
  }
  const archiveHash = sha256(bytes);
  assert(bytes.length === ARCHIVE_BYTES, 'Archive byte count is ' + bytes.length + '; expected ' + ARCHIVE_BYTES + '.');
  assert(archiveHash === ARCHIVE_SHA256, 'Archive SHA-256 mismatch: got ' + archiveHash + '; expected ' + ARCHIVE_SHA256 + '.');

  let zip;
  try {
    // The locked archive uses UTF-8 filename bytes with ZIP's UTF-8 flag unset.
    // Decode raw central-directory names as fatal UTF-8; never guess a local code page.
    zip = await JSZip.loadAsync(bytes, {
      checkCRC32: true,
      decodeFileName: (rawNameBytes) => new TextDecoder('utf-8', { fatal: true }).decode(rawNameBytes),
    });
  } catch (error) {
    fail('Archive ZIP/CRC/filename validation failed: ' + (error instanceof Error ? error.message : String(error)) + '.');
  }

  const entries = Object.values(zip.files);
  assert(entries.length === 40, 'Archive entry count is ' + entries.length + '; expected 40.');
  const files = entries.filter((entry) => !entry.dir);
  const directories = entries.filter((entry) => entry.dir);
  assert(files.length === 36 && directories.length === 4, 'Archive layout is ' + files.length + ' files and ' + directories.length + ' directories; expected 36 and 4.');
  for (const entry of entries) {
    const normalized = path.posix.normalize(entry.name);
    assert(entry.name.startsWith(ROOT_MEMBER) && !normalized.startsWith('../') && !path.posix.isAbsolute(entry.name), 'Archive contains a path outside its expected root.');
  }

  const internalSumsBytes = await memberBytes(zip, 'SHA256SUMS');
  const internalSumsText = new TextDecoder('utf-8', { fatal: true }).decode(internalSumsBytes);
  const lines = internalSumsText.trim().split(/\r?\n/);
  assert(lines.length === 34, 'SHA256SUMS has ' + lines.length + ' rows; expected 34.');
  const listed = new Map();
  for (const line of lines) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    assert(match, 'SHA256SUMS contains a malformed row.');
    const expectedHash = match[1];
    const memberPath = match[2];
    assert(!listed.has(memberPath), 'SHA256SUMS repeats member ' + memberPath + '.');
    const data = await memberBytes(zip, memberPath);
    assert(sha256(data) === expectedHash, 'Internal SHA-256 mismatch for ' + memberPath + '.');
    listed.set(memberPath, expectedHash);
  }
  const unhashed = files
    .map((entry) => entry.name.slice(ROOT_MEMBER.length))
    .filter((memberPath) => memberPath !== 'SHA256SUMS' && memberPath !== 'MANIFEST.txt');
  assert(unhashed.length === 34 && unhashed.every((memberPath) => listed.has(memberPath)), 'SHA256SUMS does not cover every non-metadata file.');
  const manifest = await memberBytes(zip, 'MANIFEST.txt');
  assert(sha256(manifest) === MANIFEST_SHA256, 'MANIFEST.txt SHA-256 mismatch.');
  return { zip, archiveHash };
}

async function buildExpectedOutputs(zip, archiveHash) {
  const sourcePrefix = '边界数据/';
  const townBytes = await memberBytes(zip, sourcePrefix + '福建省_乡镇.geojson');
  assert(sha256(townBytes) === TOWN_GEOJSON_SHA256, 'Town GeoJSON source SHA-256 mismatch.');
  const townText = new TextDecoder('utf-8', { fatal: true }).decode(townBytes).replace(/^\uFEFF/, '');
  let townCollection;
  try {
    townCollection = JSON.parse(townText);
  } catch {
    fail('Town GeoJSON source is not valid UTF-8 JSON.');
  }
  validateFeatureCollection(townCollection, 1117, 'Town source GeoJSON');
  const sourcePrj = await memberBytes(zip, sourcePrefix + '福建省_乡镇.prj');
  const prjText = new TextDecoder('utf-8', { fatal: true }).decode(sourcePrj);
  assert(/WGS[_ ]?1984|WGS 84/i.test(prjText), 'Town source projection is not explicitly WGS84.');

  for (const feature of townCollection.features) {
    const properties = feature.properties;
    assert(properties && JSON.stringify(Object.keys(properties)) === JSON.stringify(TOWN_FIELDS), 'Town source property fields do not match the locked field contract.');
    for (const field of ['PAC', '省代码', '市代码', '县代码']) assert(Number.isFinite(properties[field]), 'Town source field ' + field + ' is not numeric.');
    for (const field of TOWN_FIELDS.filter((name) => !['PAC', '省代码', '市代码', '县代码'].includes(name))) {
      assert(typeof properties[field] === 'string', 'Town source field ' + field + ' is not a string.');
    }
  }
  const nanping = {
    type: 'FeatureCollection',
    features: townCollection.features.filter((feature) => feature.properties['市'] === '南平市'),
  };
  validateFeatureCollection(nanping, OUTPUT_COUNTS['nanping.town.geojson'], 'Nanping town output');

  const upperSources = [
    ['福建省', 'fujian.province.geojson', 1],
    ['福建省_市', 'fujian.city.geojson', 9],
    ['福建省_县', 'fujian.county.geojson', 85],
  ];
  const outputs = new Map();
  const sourceMembers = [{ path: sourcePrefix + '福建省_乡镇.geojson', sha256: TOWN_GEOJSON_SHA256, featureCount: 1117 }];
  for (const [stem, outputName, count] of upperSources) {
    const shpBytes = await memberBytes(zip, sourcePrefix + stem + '.shp');
    const prjBytes = await memberBytes(zip, sourcePrefix + stem + '.prj');
    const prj = new TextDecoder('utf-8', { fatal: true }).decode(prjBytes);
    assert(/WGS[_ ]?1984|WGS 84/i.test(prj), stem + ' projection is not explicitly WGS84.');
    const parsed = await shp({ shp: shpBytes, prj: prjBytes });
    validateFeatureCollection(parsed, count, stem + ' source shapefile');
    // These DBF files have no accompanying .cpg encoding declaration. Omit DBF
    // properties rather than guessing an encoding; retain source geometries only.
    const geometryOnly = {
      type: 'FeatureCollection',
      features: parsed.features.map((feature) => ({ type: 'Feature', properties: {}, geometry: feature.geometry })),
    };
    validateFeatureCollection(geometryOnly, count, outputName);
    outputs.set(outputName, Buffer.from(JSON.stringify(geometryOnly) + '\n'));
    sourceMembers.push({
      path: sourcePrefix + stem + '.shp',
      sha256: sha256(shpBytes),
      featureCount: count,
      properties: 'omitted: source DBF has no .cpg encoding declaration',
    });
  }
  outputs.set('nanping.town.geojson', Buffer.from(JSON.stringify(nanping) + '\n'));

  const manifest = {
    schema: 'authorized-map-provision/v1',
    sourceArchive: { filename: ARCHIVE_NAME, sha256: archiveHash, byteLength: ARCHIVE_BYTES },
    sourceMembers,
    outputs: Object.fromEntries([...outputs.entries()].map(([name, data]) => [name, { sha256: sha256(data), featureCount: OUTPUT_COUNTS[name] }])),
  };
  outputs.set('provision-manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  return outputs;
}

async function run() {
  const loaded = await loadAuthorizedArchive();
  const outputs = await buildExpectedOutputs(loaded.zip, loaded.archiveHash);
  const expectedNames = [...outputs.keys()].sort();
  if (checkOnly) {
    let actualNames;
    try {
      actualNames = (await readdir(outputDir)).sort();
    } catch {
      fail('Generated map resources are missing. Run npm run provision:map after placing the authorized archive.');
    }
    assert(JSON.stringify(actualNames) === JSON.stringify(expectedNames), 'Generated map directory contents do not match the locked output contract. Run npm run provision:map.');
    for (const [name, expected] of outputs) {
      let actual;
      try {
        actual = await readFile(path.join(outputDir, name));
      } catch {
        fail('Generated map resource is missing: ' + name + '. Run npm run provision:map.');
      }
      assert(sha256(actual) === sha256(expected), 'Generated map resource hash mismatch: ' + name + '. Run npm run provision:map.');
    }
    console.log('OK: archive, internal SHA256SUMS (34/34), GeoJSON contracts, and ' + (outputs.size - 1) + ' generated map resources verified.');
    return;
  }

  await mkdir(outputDir, { recursive: true });
  for (const [name, data] of outputs) await writeFile(path.join(outputDir, name), data);
  console.log('OK: provisioned ' + (outputs.size - 1) + ' authorized map resources from SHA-256 ' + loaded.archiveHash + '.');
  for (const [name, data] of outputs) {
    if (name === 'provision-manifest.json') continue;
    console.log(name + ': sha256=' + sha256(data) + ' features=' + OUTPUT_COUNTS[name]);
  }
  console.log('Generated map data stays local and is excluded from Git.');
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
