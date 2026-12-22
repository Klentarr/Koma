import express, { type Request, type Response } from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MANGADEX_API_BASE = 'https://api.mangadex.org';
const USER_AGENT = 'KomaReader/1.0 (https://localhost:3000)';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANG_RE = /^[a-z]{2}(-[a-z]{2})?$/i;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_REPO_BYTES = 6 * 1024 * 1024;
const MAX_REPO_UNZIPPED_BYTES = 18 * 1024 * 1024;

function isPrivateIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(raw: unknown): Promise<URL | null> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1024) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;

  if (net.isIP(host)) {
    if (isPrivateIp(host)) return null;
    return parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) return null;
    if (records.some((rec) => isPrivateIp(rec.address))) return null;
  } catch {
    return null;
  }
  return parsed;
}

async function safePublicFetch(
  rawUrl: string,
  options: { accept?: string; maxBytes: number; timeoutMs?: number }
): Promise<{ status: number; contentType: string; buffer: Buffer; finalUrl: string } | null> {
  let current = await assertSafePublicUrl(rawUrl);
  if (!current) return null;

  for (let redirects = 0; redirects < 4; redirects++) {
    const res = await fetch(current.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: options.accept || '*/*',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return null;
      const resolved = new URL(location, current).toString();
      current = await assertSafePublicUrl(resolved);
      if (!current) return null;
      continue;
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > options.maxBytes) {
      throw new Error('Payload exceeds allowed size limit.');
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength > options.maxBytes) {
      throw new Error('Payload exceeds allowed size limit.');
    }
    return {
      status: res.status,
      contentType: res.headers.get('content-type') || '',
      buffer: Buffer.from(arr),
      finalUrl: current.toString(),
    };
  }
  return null;
}

function isAllowedImageHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'uploads.mangadex.org' ||
    lower === 'cdn.jsdelivr.net' ||
    lower === 'raw.githubusercontent.com' ||
    lower === 'imgs.xkcd.com' ||
    lower === 'keiyoushi.github.io' ||
    lower === 'avatars.githubusercontent.com' ||
    lower === 'archive.org'
  ) {
    return true;
  }
  if (/^[a-z0-9-]+\.mangadex\.network$/.test(lower)) return true;
  if (/^[a-z0-9-]+\.(?:us\.)?archive\.org$/.test(lower)) return true;
  return false;
}

function parseSafeImageUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1024) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  if (!isAllowedImageHost(parsed.hostname)) return null;
  return parsed;
}

function proxyImageUrl(target: string): string {
  return `/api/image?url=${encodeURIComponent(target)}`;
}

// ============================================================================
// Pure TypeScript Protobuf Wire Decoder for Mihon / Keiyoushi index.pb
// ============================================================================

interface ParsedExtensionSource {
  id: string;
  name: string;
  lang: string;
  baseUrl: string;
  mirrors: string[];
}

interface ParsedExtension {
  name: string;
  pkg: string;
  version: string;
  code: number;
  libVersion: string;
  lang: string;
  nsfw: boolean;
  contentWarning: number;
  apkUrl: string;
  iconUrl: string;
  sources: ParsedExtensionSource[];
}

interface ParsedRepo {
  name: string;
  shortName: string;
  website: string;
  signingKeyFingerprint: string;
  iconUrl: string;
  format: 'protobuf' | 'json';
  resolvedUrl: string;
  extensions: ParsedExtension[];
}

function readVarint(buf: Buffer, offset: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length && shift < 70n) {
    const byte = buf[pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result, pos];
    }
    shift += 7n;
  }
  throw new Error('Malformed protobuf varint.');
}

function skipField(buf: Buffer, offset: number, wireType: number): number {
  if (wireType === 0) {
    const [, next] = readVarint(buf, offset);
    return next;
  }
  if (wireType === 1) return offset + 8;
  if (wireType === 2) {
    const [len, next] = readVarint(buf, offset);
    return next + Number(len);
  }
  if (wireType === 5) return offset + 4;
  throw new Error(`Unsupported protobuf wire type ${wireType}`);
}

function decodeSourceMessage(buf: Buffer, start: number, end: number): ParsedExtensionSource {
  let pos = start;
  let id = '';
  let name = '';
  let lang = 'all';
  let baseUrl = '';
  const mirrors: string[] = [];

  while (pos < end) {
    const [tag, o1] = readVarint(buf, pos);
    pos = o1;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 0 && field === 1) {
      const [val, o2] = readVarint(buf, pos);
      pos = o2;
      id = val.toString();
    } else if (wire === 2) {
      const [len, o2] = readVarint(buf, pos);
      pos = o2;
      const slice = buf.subarray(pos, pos + Number(len));
      pos += Number(len);
      if (field === 2) name = slice.toString('utf8');
      else if (field === 3) lang = slice.toString('utf8') || 'all';
      else if (field === 4) baseUrl = slice.toString('utf8');
      else if (field === 5) mirrors.push(slice.toString('utf8'));
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return { id, name, lang, baseUrl, mirrors };
}

function decodeExtensionUrls(buf: Buffer, start: number, end: number): { apkUrl: string; iconUrl: string } {
  let pos = start;
  let apkUrl = '';
  let iconUrl = '';
  while (pos < end) {
    const [tag, o1] = readVarint(buf, pos);
    pos = o1;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 2) {
      const [len, o2] = readVarint(buf, pos);
      pos = o2;
      const slice = buf.subarray(pos, pos + Number(len));
      pos += Number(len);
      if (field === 1) apkUrl = slice.toString('utf8');
      else if (field === 2) iconUrl = slice.toString('utf8');
    } else {
      pos = skipField(buf, pos, wire);
    }
  }
  return { apkUrl, iconUrl };
}

function decodeExtensionMessage(buf: Buffer, start: number, end: number): ParsedExtension {
  let pos = start;
  let name = '';
  let pkg = '';
  let apkUrl = '';
  let iconUrl = '';
  let libVersion = '';
  let code = 0;
  let version = '';
  let contentWarning = 1;
  const sources: ParsedExtensionSource[] = [];

  while (pos < end) {
    const [tag, o1] = readVarint(buf, pos);
    pos = o1;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 0) {
      const [val, o2] = readVarint(buf, pos);
      pos = o2;
      if (field === 5) code = Number(val);
      else if (field === 7) contentWarning = Number(val);
    } else if (wire === 2) {
      const [len, o2] = readVarint(buf, pos);
      pos = o2;
      const subStart = pos;
      const subEnd = pos + Number(len);
      pos = subEnd;
      if (field === 1) name = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 2) pkg = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 3) {
        const urls = decodeExtensionUrls(buf, subStart, subEnd);
        apkUrl = urls.apkUrl;
        iconUrl = urls.iconUrl;
      } else if (field === 4) libVersion = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 6) version = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 8) sources.push(decodeSourceMessage(buf, subStart, subEnd));
    } else {
      pos = skipField(buf, pos, wire);
    }
  }

  const pkgParts = pkg.split('.');
  const derivedLang = sources[0]?.lang || (pkgParts.length >= 5 ? pkgParts[4] : 'all');
  const safeIcon = parseSafeImageUrl(iconUrl) ? proxyImageUrl(iconUrl) : '';

  return {
    name: name || pkg,
    pkg,
    version,
    code,
    libVersion,
    lang: derivedLang || 'all',
    nsfw: contentWarning >= 3,
    contentWarning,
    apkUrl: apkUrl.startsWith('https://') ? apkUrl : '',
    iconUrl: safeIcon,
    sources,
  };
}

function decodeIndexPb(rawBuffer: Buffer, resolvedUrl: string): ParsedRepo {
  let buf = rawBuffer;
  // Detect gzip magic bytes (0x1f 0x8b)
  if (rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
    buf = zlib.gunzipSync(rawBuffer, { maxOutputLength: MAX_REPO_UNZIPPED_BYTES });
  }

  let pos = 0;
  let name = '';
  let shortName = '';
  let signingKeyFingerprint = '';
  let website = '';
  let iconUrl = '';
  const extensions: ParsedExtension[] = [];

  while (pos < buf.length) {
    const [tag, o1] = readVarint(buf, pos);
    pos = o1;
    const field = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 2) {
      const [len, o2] = readVarint(buf, pos);
      pos = o2;
      const subStart = pos;
      const subEnd = Math.min(pos + Number(len), buf.length);
      pos = subEnd;
      if (field === 1) name = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 2) shortName = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 3) signingKeyFingerprint = buf.subarray(subStart, subEnd).toString('utf8');
      else if (field === 4) {
        let lPos = subStart;
        while (lPos < subEnd) {
          const [lTag, lo1] = readVarint(buf, lPos);
          lPos = lo1;
          const lField = Number(lTag >> 3n);
          const lWire = Number(lTag & 7n);
          if (lWire === 2) {
            const [lLen, lo2] = readVarint(buf, lPos);
            lPos = lo2;
            const s = buf.subarray(lPos, lPos + Number(lLen)).toString('utf8');
            lPos += Number(lLen);
            if (lField === 1) website = s;
          } else {
            lPos = skipField(buf, lPos, lWire);
          }
        }
      } else if (field === 5) {
        const rawIcon = buf.subarray(subStart, subEnd).toString('utf8');
        iconUrl = parseSafeImageUrl(rawIcon) ? proxyImageUrl(rawIcon) : '';
      } else if (field === 101) {
        let ePos = subStart;
        while (ePos < subEnd) {
          const [eTag, eo1] = readVarint(buf, ePos);
          ePos = eo1;
          const eField = Number(eTag >> 3n);
          const eWire = Number(eTag & 7n);
          if (eWire === 2 && eField === 1) {
            const [eLen, eo2] = readVarint(buf, ePos);
            ePos = eo2;
            const extStart = ePos;
            const extEnd = Math.min(ePos + Number(eLen), subEnd);
            ePos = extEnd;
            extensions.push(decodeExtensionMessage(buf, extStart, extEnd));
          } else {
            ePos = skipField(buf, ePos, eWire);
          }
        }
      }
    } else {
      pos = skipField(buf, pos, wire);
    }
  }

  return {
    name: name || deriveRepoNameFromUrl(resolvedUrl),
    shortName: shortName || '',
    website: website.startsWith('https://') ? website : '',
    signingKeyFingerprint,
    iconUrl,
    format: 'protobuf',
    resolvedUrl,
    extensions,
  };
}

function deriveRepoNameFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const parts = u.pathname.split('/').filter(Boolean);
    if (u.hostname.includes('github') && parts.length >= 2) {
      return `${parts[0]}/${parts[1]}`;
    }
    return u.hostname;
  } catch {
    return 'Custom Repository';
  }
}

interface LegacyJsonExtension {
  name?: string;
  pkg?: string;
  apk?: string;
  lang?: string;
  code?: number;
  version?: string;
  nsfw?: number | boolean;
  sources?: Array<{
    name?: string;
    lang?: string;
    id?: string | number;
    baseUrl?: string;
  }>;
}

function parseLegacyJsonArray(
  arr: LegacyJsonExtension[],
  resolvedUrl: string,
  meta?: { name?: string; shortName?: string; website?: string; signingKeyFingerprint?: string }
): ParsedRepo {
  const baseDir = resolvedUrl.slice(0, resolvedUrl.lastIndexOf('/') + 1);
  const extensions: ParsedExtension[] = arr
    .filter((entry) => entry && typeof entry.pkg === 'string')
    .map((entry) => {
      const cleanName = String(entry.name || entry.pkg).replace(/^Tachiyomi:\s*/i, '').trim();
      const apkFile = typeof entry.apk === 'string' ? entry.apk : '';
      const apkUrl = apkFile
        ? apkFile.startsWith('https://')
          ? apkFile
          : `${baseDir}apk/${encodeURIComponent(apkFile)}`
        : '';
      const pkg = String(entry.pkg);
      const rawIcon = `${baseDir}icon/${encodeURIComponent(pkg)}.png`;
      const sources: ParsedExtensionSource[] = Array.isArray(entry.sources)
        ? entry.sources.map((s) => ({
            id: String(s.id ?? ''),
            name: String(s.name || cleanName),
            lang: String(s.lang || entry.lang || 'all'),
            baseUrl: String(s.baseUrl || ''),
            mirrors: [],
          }))
        : [];
      const nsfwFlag = entry.nsfw === true || Number(entry.nsfw) === 1;
      return {
        name: cleanName,
        pkg,
        version: String(entry.version || ''),
        code: Number(entry.code || 0),
        libVersion: '',
        lang: String(entry.lang || sources[0]?.lang || 'all'),
        nsfw: nsfwFlag,
        contentWarning: nsfwFlag ? 3 : 1,
        apkUrl: apkUrl.startsWith('https://') ? apkUrl : '',
        iconUrl: parseSafeImageUrl(rawIcon) ? proxyImageUrl(rawIcon) : '',
        sources,
      };
    });

  return {
    name: meta?.name || deriveRepoNameFromUrl(resolvedUrl),
    shortName: meta?.shortName || '',
    website: meta?.website && meta.website.startsWith('https://') ? meta.website : '',
    signingKeyFingerprint: meta?.signingKeyFingerprint || '',
    iconUrl: '',
    format: 'json',
    resolvedUrl,
    extensions,
  };
}

const repoCache = new Map<string, { expiresAt: number; data: ParsedRepo }>();

async function loadExtensionRepo(rawUrl: string): Promise<ParsedRepo> {
  const cached = repoCache.get(rawUrl);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const parsed = new URL(rawUrl);
  const baseDir = rawUrl.slice(0, rawUrl.lastIndexOf('/') + 1);
  const fileName = parsed.pathname.split('/').pop()?.toLowerCase() || '';

  let repoMeta: {
    name?: string;
    shortName?: string;
    website?: string;
    signingKeyFingerprint?: string;
  } = {};

  const candidates: string[] = [];
  if (fileName === 'repo.json') {
    candidates.push(rawUrl, `${baseDir}index.pb`, `${baseDir}index.min.json`);
  } else if (fileName.endsWith('.pb')) {
    candidates.push(rawUrl, `${baseDir}index.min.json`);
  } else if (fileName.endsWith('.json')) {
    candidates.push(rawUrl, `${baseDir}index.pb`);
  } else {
    const dir = rawUrl.endsWith('/') ? rawUrl : `${rawUrl}/`;
    candidates.push(`${dir}index.pb`, `${dir}index.min.json`, `${dir}repo.json`);
  }

  let result: ParsedRepo | null = null;
  for (const candidate of candidates) {
    const resp = await safePublicFetch(candidate, {
      accept: candidate.endsWith('.pb')
        ? 'application/octet-stream,*/*'
        : 'application/json,text/plain,*/*',
      maxBytes: MAX_REPO_BYTES,
      timeoutMs: 15000,
    });
    if (!resp || resp.status < 200 || resp.status >= 300) continue;

    if (candidate.endsWith('.pb')) {
      result = decodeIndexPb(resp.buffer, resp.finalUrl);
      break;
    }

    const text = resp.buffer.toString('utf8');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }

    if (Array.isArray(json)) {
      result = parseLegacyJsonArray(json as LegacyJsonExtension[], resp.finalUrl, repoMeta);
      break;
    }
    if (json && typeof json === 'object') {
      const obj = json as {
        meta?: {
          name?: string;
          shortName?: string;
          website?: string;
          signingKeyFingerprint?: string;
        };
        name?: string;
        shortName?: string;
        website?: string;
        signingKeyFingerprint?: string;
        extensions?: LegacyJsonExtension[];
      };
      const meta = obj.meta || obj;
      repoMeta = {
        name: typeof meta.name === 'string' ? meta.name : undefined,
        shortName: typeof meta.shortName === 'string' ? meta.shortName : undefined,
        website: typeof meta.website === 'string' ? meta.website : undefined,
        signingKeyFingerprint:
          typeof meta.signingKeyFingerprint === 'string' ? meta.signingKeyFingerprint : undefined,
      };
      if (Array.isArray(obj.extensions)) {
        result = parseLegacyJsonArray(obj.extensions, resp.finalUrl, repoMeta);
        break;
      }
      // Continue loop to fetch sibling index.pb or index.min.json
    }
  }

  if (!result) {
    throw new Error('Could not find a valid index.pb or index.min.json at that repository URL.');
  }

  repoCache.set(rawUrl, { expiresAt: Date.now() + 30 * 60 * 1000, data: result });
  return result;
}

// ============================================================================
// MangaDex Proxy Helpers
// ============================================================================

async function fetchMangaDex(apiPath: string): Promise<unknown> {
  const url = `${MANGADEX_API_BASE}${apiPath}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    const err = new Error(`Catalog upstream returned ${response.status}`);
    (err as Error & { status?: number }).status = response.status;
    throw err;
  }
  return response.json();
}

interface MangaDexTag {
  id: string;
  attributes?: {
    name?: { en?: string };
    group?: string;
  };
}

interface MangaDexRelationship {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
}

interface MangaDexManga {
  id: string;
  attributes?: {
    title?: Record<string, string>;
    description?: Record<string, string>;
    status?: string;
    year?: number | null;
    contentRating?: string;
    tags?: MangaDexTag[];
    updatedAt?: string;
  };
  relationships?: MangaDexRelationship[];
}

function pickLocalizedText(map?: Record<string, string>): string {
  if (!map) return '';
  if (map.en) return map.en;
  if (map['ja-ro']) return map['ja-ro'];
  const first = Object.values(map).find((v) => typeof v === 'string' && v.trim().length > 0);
  return first || '';
}

function normalizeManga(raw: MangaDexManga) {
  const attrs = raw.attributes || {};
  const rels = raw.relationships || [];
  const title = pickLocalizedText(attrs.title) || 'Untitled';
  const description = pickLocalizedText(attrs.description) || '';
  const coverRel = rels.find((r) => r.type === 'cover_art');
  const fileName =
    coverRel && coverRel.attributes && typeof coverRel.attributes.fileName === 'string'
      ? coverRel.attributes.fileName
      : '';
  const rawCover = fileName
    ? `https://uploads.mangadex.org/covers/${encodeURIComponent(raw.id)}/${encodeURIComponent(fileName)}.512.jpg`
    : '';
  const authors = rels
    .filter((r) => r.type === 'author' || r.type === 'artist')
    .map((r) => (r.attributes && typeof r.attributes.name === 'string' ? r.attributes.name : ''))
    .filter((name, idx, arr) => name.length > 0 && arr.indexOf(name) === idx);
  const genres = (attrs.tags || [])
    .filter((t) => t.attributes?.group === 'genre' || t.attributes?.group === 'theme')
    .map((t) => t.attributes?.name?.en || '')
    .filter((g) => g.length > 0)
    .slice(0, 12);

  return {
    id: raw.id,
    sourceId: 'mangadex' as const,
    title,
    description: description.slice(0, 2400),
    coverUrl: rawCover ? proxyImageUrl(rawCover) : '',
    author: authors.slice(0, 2).join(', ') || 'Unknown creator',
    status: attrs.status || 'ongoing',
    year: attrs.year ?? null,
    contentRating: attrs.contentRating || 'safe',
    genres,
    updatedAt: attrs.updatedAt || '',
  };
}

let cachedTags: { expiresAt: number; data: Array<{ id: string; name: string; group: string }> } | null = null;

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // ---- Extension Repository Endpoint ----
  app.post('/api/extensions/fetch-repo', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({ error: 'Provide a repository URL.' });
    }
    const safeUrl = await assertSafePublicUrl(rawUrl);
    if (!safeUrl) {
      return res.status(400).json({ error: 'Repository URL must be a valid public HTTPS address.' });
    }
    try {
      const repo = await loadExtensionRepo(safeUrl.toString());
      const safeExtensions = repo.extensions.filter((e) => !e.nsfw);
      const langs = Array.from(new Set(safeExtensions.map((e) => e.lang))).sort();
      return res.json({
        name: repo.name,
        shortName: repo.shortName,
        website: repo.website,
        signingKeyFingerprint: repo.signingKeyFingerprint,
        iconUrl: repo.iconUrl,
        format: repo.format,
        requestedUrl: safeUrl.toString(),
        resolvedUrl: repo.resolvedUrl,
        totalCount: safeExtensions.length,
        filteredNsfwCount: repo.extensions.length - safeExtensions.length,
        languages: langs,
        extensions: safeExtensions,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch extension repository.',
      });
    }
  });

  // ---- Safe Extension Media Proxy (SSRF/DNS-checked public HTTPS images only) ----
  function proxyExtImageUrl(target: string, referer = ''): string {
    if (!target.startsWith('https://')) return '';
    const refParam = referer.startsWith('https://') ? `&ref=${encodeURIComponent(referer)}` : '';
    return `/api/ext-image?url=${encodeURIComponent(target)}${refParam}`;
  }

  app.get('/api/ext-image', async (req: Request, res: Response) => {
    const initialUrl = await assertSafePublicUrl(req.query.url);
    if (!initialUrl) {
      return res.status(400).send('Invalid image URL');
    }
    const safeRef = typeof req.query.ref === 'string' ? await assertSafePublicUrl(req.query.ref) : null;
    try {
      let currentUrl = initialUrl;
      let upstream: globalThis.Response | null = null;
      for (let redirects = 0; redirects < 4; redirects++) {
        const headers: Record<string, string> = {
          'User-Agent': 'Mozilla/5.0 (compatible; KomaReader/1.0)',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        };
        if (safeRef) headers.Referer = `${safeRef.origin}/`;

        upstream = await fetch(currentUrl.toString(), {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          const location = upstream.headers.get('location');
          if (!location) break;
          const next = await assertSafePublicUrl(new URL(location, currentUrl).toString());
          if (!next) {
            return res.status(403).send('Disallowed redirect target');
          }
          currentUrl = next;
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) {
        return res.status(upstream?.status || 502).send('Image fetch failed');
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        return res.status(415).send('Unsupported media type');
      }

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > 12 * 1024 * 1024) {
        return res.status(413).send('Image exceeds size limit');
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 12 * 1024 * 1024) {
        return res.status(413).send('Image exceeds size limit');
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(Buffer.from(arrayBuf));
    } catch {
      return res.status(502).send('Extension image proxy error');
    }
  });

  // ---- Shared Safe Entity Decoder & URL Resolver ----
  const decodeHtmlText = (s: string): string =>
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
        const code = Number.parseInt(h, 16);
        return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_m, n) => {
        const code = Number(n);
        return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const resolveHttpsUrl = (raw: string, base: string): string => {
    const clean = raw
      .trim()
      .replace(/&amp;/g, '&')
      .replace(/\\u002F/g, '/')
      .replace(/\\\//g, '/');
    if (!clean || clean.startsWith('data:') || clean.startsWith('javascript:') || clean.startsWith('mailto:')) {
      return '';
    }
    try {
      const abs = new URL(clean, base);
      return abs.protocol === 'https:' ? abs.toString() : '';
    } catch {
      return '';
    }
  };

  const extractImgAttr = (tag: string, base: string): string => {
    const attrs = ['data-src', 'data-original', 'data-lazy-src', 'data-full-url', 'data-cdn', 'data-img', 'src'];
    for (const attr of attrs) {
      const re = new RegExp(`\\b${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
      const m = tag.match(re);
      if (m && m[1]) {
        const u = resolveHttpsUrl(m[1], base);
        if (u && !/placeholder|spacer|blank\.|loading\.|pixel|1x1|\.svg(\?|$)/i.test(u)) {
          return u;
        }
      }
    }
    const srcset = tag.match(/\bsrcset\s*=\s*["']([^"']+)["']/i);
    if (srcset && srcset[1]) {
      const first = srcset[1].split(',')[0]?.trim().split(/\s+/)[0] || '';
      const u = resolveHttpsUrl(first, base);
      if (u && !/\.svg(\?|$)/i.test(u)) return u;
    }
    return '';
  };

  const looksLikeJunkImage = (url: string, alt = ''): boolean => {
    const target = `${url} ${alt}`.toLowerCase();
    return /logo|favicon|avatar|badge|banner-ad|adsense|doubleclick|googlesyndication|paypal|patreon|ko-fi|discord|twitter|facebook|instagram|reddit-icon|emoji|smilie|pixel|tracker|analytics|spinner|loader|placeholder|blank\.gif|1x1|btn_|button-|icon[-_./]|social[-_]|sprite|gravatar|\/assets\/brand/.test(
      target
    );
  };

  const looksLikeChapterLink = (title: string, url: string): boolean => {
    const t = title.toLowerCase();
    const u = url.toLowerCase();
    if (
      /\/(chapter|chapters|ch|episode|ep|issue|read|viewer|comic|strip|view\.php)/i.test(u) ||
      /\b(chapter|ch\.?\s*\d|ep\.?\s*\d|episode|vol\.?\s*\d|issue\s*#?\d|#\d+)\b/i.test(t)
    ) {
      return true;
    }
    return false;
  };

  // ---- Universal In-App Extension Catalog / Series Inspector ----
  app.post('/api/extensions/browse-site', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const safeUrl = await assertSafePublicUrl(rawUrl);
    if (!safeUrl) {
      return res.status(400).json({ error: 'Source URL must be a valid public HTTPS address.' });
    }
    try {
      const resp = await safePublicFetch(safeUrl.toString(), {
        accept: 'application/atom+xml,application/rss+xml,application/json,text/html;q=0.9,*/*;q=0.5',
        maxBytes: 3 * 1024 * 1024,
        timeoutMs: 14000,
      });
      if (!resp) {
        return res.json({
          siteUrl: safeUrl.toString(),
          pageTitle: safeUrl.hostname,
          description: '',
          reachable: false,
          blockedReason: 'The source address could not be reached or redirected to a restricted host.',
          feedType: 'none',
          items: [],
          chapterLinks: [],
          entries: [],
        });
      }
      if (resp.status === 403 || resp.status === 429 || resp.status === 503) {
        return res.json({
          siteUrl: resp.finalUrl,
          pageTitle: safeUrl.hostname,
          description: '',
          reachable: false,
          blockedReason: `Site returned HTTP ${resp.status} (often Cloudflare or browser verification). Open it directly in your browser or try a built-in reader.`,
          feedType: 'none',
          items: [],
          chapterLinks: [],
          entries: [],
        });
      }
      if (resp.status < 200 || resp.status >= 300) {
        return res.json({
          siteUrl: resp.finalUrl,
          pageTitle: safeUrl.hostname,
          description: '',
          reachable: false,
          blockedReason: `Site responded with HTTP ${resp.status}.`,
          feedType: 'none',
          items: [],
          chapterLinks: [],
          entries: [],
        });
      }

      const body = resp.buffer.toString('utf8');
      const ct = resp.contentType.toLowerCase();

      // 1) JSON API / Custom Comic Feed support (e.g. Dynasty Scans, Komga/custom APIs)
      if (ct.includes('json') || /^\s*[[{]/.test(body)) {
        try {
          const parsed = JSON.parse(body) as unknown;
          const findArray = (obj: unknown): unknown[] => {
            if (Array.isArray(obj)) return obj;
            if (obj && typeof obj === 'object') {
              for (const key of ['chapters', 'items', 'data', 'results', 'series', 'comics', 'entries']) {
                const val = (obj as Record<string, unknown>)[key];
                if (Array.isArray(val) && val.length > 0) return val;
              }
            }
            return [];
          };
          const arr = findArray(parsed);
          if (arr.length > 0) {
            const origin = new URL(resp.finalUrl).origin;
            const entries = arr.slice(0, 60).flatMap((rawItem) => {
              if (!rawItem || typeof rawItem !== 'object') return [];
              const rec = rawItem as Record<string, unknown>;
              const title = String(rec.title || rec.name || rec.series || '').trim();
              const slug = typeof rec.permalink === 'string' ? rec.permalink : '';
              const rawLink = String(
                rec.url || rec.link || rec.href || (slug ? `${origin}/chapters/${slug}` : '')
              ).trim();
              const url = resolveHttpsUrl(rawLink, resp.finalUrl);
              const rawCover = String(rec.cover || rec.coverUrl || rec.thumbnail || rec.image || '').trim();
              const coverAbs = rawCover ? resolveHttpsUrl(rawCover, resp.finalUrl) : '';
              const subtitle = typeof rec.series === 'string' && rec.series !== title ? rec.series : undefined;
              if (!title || !url) return [];
              return [
                {
                  title: title.slice(0, 140),
                  url,
                  subtitle,
                  imageUrl: coverAbs ? proxyExtImageUrl(coverAbs, resp.finalUrl) : undefined,
                  kind: 'chapter' as const,
                },
              ];
            });
            if (entries.length > 0) {
              return res.json({
                siteUrl: resp.finalUrl,
                pageTitle: safeUrl.hostname,
                description: `${entries.length} entries loaded from JSON catalog`,
                reachable: true,
                feedType: 'json',
                items: entries,
                chapterLinks: entries,
                entries,
              });
            }
          }
        } catch {
          // Fall through to XML / HTML parsing
        }
      }

      // 2) OPDS / Atom / RSS feed support (with embedded image extraction for instant reading!)
      const looksLikeFeed =
        ct.includes('xml') || body.includes('<feed') || body.includes('<rss');
      if (looksLikeFeed) {
        const isAtom = body.includes('<entry');
        const feedTitleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const pageTitle = feedTitleMatch ? decodeHtmlText(feedTitleMatch[1]) : safeUrl.hostname;
        const blocks = body.match(isAtom ? /<entry[\s\S]*?<\/entry>/gi : /<item[\s\S]*?<\/item>/gi) || [];
        const entries = blocks.slice(0, 40).flatMap((blk) => {
          const tMatch = blk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const lMatch = isAtom
            ? blk.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*>/i) ||
              blk.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i)
            : blk.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
          const title = tMatch ? decodeHtmlText(tMatch[1]) : '';
          let linkUrl = lMatch ? resolveHttpsUrl(decodeHtmlText(lMatch[1]), resp.finalUrl) : '';

          // Extract any embedded comic/cover images (handles raw HTML, CDATA, and escaped &lt;img&gt;)
          const unescapedBlk = blk
            .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&');
          const imgUrls: string[] = [];
          const seenImgs = new Set<string>();
          const pushImg = (u: string) => {
            const abs = resolveHttpsUrl(u, resp.finalUrl);
            if (!abs || seenImgs.has(abs) || looksLikeJunkImage(abs)) return;
            seenImgs.add(abs);
            imgUrls.push(abs);
          };

          const mediaRe = /<(?:media:thumbnail|media:content|enclosure)[^>]*url=["']([^"']+)["'][^>]*>/gi;
          let mm: RegExpExecArray | null;
          while ((mm = mediaRe.exec(unescapedBlk)) !== null) {
            if (/\.(?:jpe?g|png|webp|gif|avif)(\?|$)/i.test(mm[1])) pushImg(mm[1]);
          }
          const opdsImgRe = /<link[^>]*type=["']image\/[^"']+["'][^>]*href=["']([^"']+)["'][^>]*>/gi;
          while ((mm = opdsImgRe.exec(unescapedBlk)) !== null) {
            pushImg(mm[1]);
          }
          const htmlImgRe = /<img\b[^>]+>/gi;
          while ((mm = htmlImgRe.exec(unescapedBlk)) !== null) {
            const src = extractImgAttr(mm[0], resp.finalUrl);
            if (src) pushImg(src);
          }

          if (!linkUrl && imgUrls[0]) linkUrl = imgUrls[0];
          if (!title || !linkUrl) return [];

          const proxiedPages = imgUrls.map((u) => proxyExtImageUrl(u, resp.finalUrl));
          return [
            {
              title: title.slice(0, 140),
              url: linkUrl,
              imageUrl: proxiedPages[0],
              kind: 'chapter' as const,
              directPages: proxiedPages.length > 0 ? proxiedPages : undefined,
            },
          ];
        });
        if (entries.length > 0) {
          return res.json({
            siteUrl: resp.finalUrl,
            pageTitle,
            description: `${entries.length} entries loaded from ${isAtom ? 'OPDS / Atom' : 'RSS'} feed`,
            reachable: true,
            feedType: isAtom ? 'opds' : 'rss',
            items: entries,
            chapterLinks: entries,
            entries,
          });
        }
      }

      // 3) Check for Cloudflare challenge text
      if (/just a moment|cf-browser-verification|attention required! \| cloudflare/i.test(body)) {
        return res.json({
          siteUrl: resp.finalUrl,
          pageTitle: safeUrl.hostname,
          description: '',
          reachable: false,
          blockedReason: 'This site requires browser verification (Cloudflare) that cannot be loaded through the server proxy.',
          feedType: 'none',
          items: [],
          chapterLinks: [],
          entries: [],
        });
      }

      const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const descMatch =
        body.match(/<meta[^>]+(?:name=["']description["']|property=["']og:description["'])[^>]+content=["']([^"']+)["']/i) ||
        body.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name=["']description["']|property=["']og:description["'])/i);
      const ogImgMatch =
        body.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        body.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      const pageTitle = titleMatch ? decodeHtmlText(titleMatch[1]).slice(0, 120) : safeUrl.hostname;
      const description = descMatch ? decodeHtmlText(descMatch[1]).slice(0, 320) : '';
      const rawOgImg = ogImgMatch ? resolveHttpsUrl(ogImgMatch[1], resp.finalUrl) : '';
      const coverUrl = rawOgImg && !looksLikeJunkImage(rawOgImg) ? proxyExtImageUrl(rawOgImg, resp.finalUrl) : undefined;

      // Auto-detect alternate RSS / Atom feeds declared in <head>
      const detectedFeeds: Array<{ title: string; url: string; type: 'opds' | 'rss' | 'json' }> = [];
      const seenFeeds = new Set<string>();
      const linkTagRe = /<link\b[^>]+rel=["']alternate["'][^>]*>/gi;
      let lf: RegExpExecArray | null;
      while ((lf = linkTagRe.exec(body)) !== null && detectedFeeds.length < 4) {
        const tag = lf[0];
        const typeMatch = tag.match(/\btype=["']([^"']+)["']/i);
        const hrefMatch = tag.match(/\bhref=["']([^"']+)["']/i);
        const fTitleMatch = tag.match(/\btitle=["']([^"']+)["']/i);
        if (!typeMatch || !hrefMatch) continue;
        const t = typeMatch[1].toLowerCase();
        if (!t.includes('rss') && !t.includes('atom') && !t.includes('opds')) continue;
        const abs = resolveHttpsUrl(hrefMatch[1], resp.finalUrl);
        if (!abs || seenFeeds.has(abs)) continue;
        seenFeeds.add(abs);
        detectedFeeds.push({
          title: fTitleMatch ? decodeHtmlText(fTitleMatch[1]).slice(0, 60) : 'RSS Feed',
          url: abs,
          type: t.includes('atom') || t.includes('opds') ? 'opds' : 'rss',
        });
      }

      // Auto-detect search form URL template
      let searchTemplate: string | undefined;
      const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
      let fm: RegExpExecArray | null;
      while ((fm = formRe.exec(body)) !== null) {
        const attrs = fm[1];
        const inner = fm[2];
        const inputMatch =
          inner.match(/<input\b[^>]*type=["']?search["']?[^>]*>/i) ||
          inner.match(/<input\b[^>]*name=["']?(q|s|search|query|keyword|text|title)["']?[^>]*>/i);
        if (!inputMatch) continue;
        const nameMatch = inputMatch[0].match(/\bname=["']?([a-zA-Z0-9_-]+)["']?/i);
        const paramName = nameMatch ? nameMatch[1] : 'q';
        const actionMatch = attrs.match(/\baction=["']([^"']*)["']/i);
        const methodMatch = attrs.match(/\bmethod=["']?([a-z]+)["']?/i);
        if (methodMatch && methodMatch[1].toLowerCase() === 'post') continue;
        const actionUrl = actionMatch && actionMatch[1]
          ? resolveHttpsUrl(actionMatch[1], resp.finalUrl)
          : resp.finalUrl;
        if (actionUrl) {
          const u = new URL(actionUrl);
          u.searchParams.set(paramName, '__KOMA_Q__');
          searchTemplate = u.toString().replace('__KOMA_Q__', '{query}');
          break;
        }
      }

      // Extract visual cards (<a href="..."><img ...></a>) + chapter links + readable anchors
      const navNoiseRe = /^(login|log in|sign in|sign up|register|privacy|terms|cookie|discord|twitter|facebook|instagram|donate|dmca|contact|home|menu|about|faq|rss|help|bookmarks?|history|settings|profile|logout|search)$/i;
      const items: Array<{ title: string; url: string; imageUrl?: string; kind: 'series' | 'chapter' | 'link' }> = [];
      const seenItems = new Set<string>();
      const chapterLinks: Array<{ title: string; url: string; imageUrl?: string; kind: 'chapter' }> = [];
      const seenChapters = new Set<string>();
      const entries: Array<{ title: string; url: string; imageUrl?: string; kind: 'series' | 'chapter' | 'link' }> = [];
      const seenEntries = new Set<string>();

      const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = anchorRegex.exec(body)) !== null) {
        const aAttrs = match[1];
        const aInner = match[2];
        const hrefMatch = aAttrs.match(/\bhref=["']([^"'#]+)["']/i);
        if (!hrefMatch) continue;
        const absUrl = resolveHttpsUrl(hrefMatch[1], resp.finalUrl);
        if (!absUrl) continue;

        const imgTagMatch = aInner.match(/<img\b[^>]+>/i);
        const titleAttrMatch = aAttrs.match(/\btitle=["']([^"']+)["']/i);
        const innerText = decodeHtmlText(aInner);
        const imgAltMatch = imgTagMatch ? imgTagMatch[0].match(/\balt=["']([^"']+)["']/i) : null;
        const rawLabel = (
          innerText.length >= 2 && innerText.length <= 120
            ? innerText
            : imgAltMatch?.[1]
              ? decodeHtmlText(imgAltMatch[1])
              : titleAttrMatch?.[1]
                ? decodeHtmlText(titleAttrMatch[1])
                : ''
        ).slice(0, 110);

        if (!rawLabel || rawLabel.length < 2 || navNoiseRe.test(rawLabel)) continue;

        let proxiedThumb: string | undefined;
        if (imgTagMatch) {
          const imgUrl = extractImgAttr(imgTagMatch[0], resp.finalUrl);
          if (imgUrl && !looksLikeJunkImage(imgUrl, imgAltMatch?.[1] || '')) {
            proxiedThumb = proxyExtImageUrl(imgUrl, resp.finalUrl);
          }
        }

        const isCh = looksLikeChapterLink(rawLabel, absUrl);
        if (proxiedThumb && !seenItems.has(absUrl) && items.length < 48) {
          seenItems.add(absUrl);
          items.push({
            title: rawLabel,
            url: absUrl,
            imageUrl: proxiedThumb,
            kind: isCh ? 'chapter' : 'series',
          });
        }
        if (isCh && !seenChapters.has(absUrl) && chapterLinks.length < 120) {
          seenChapters.add(absUrl);
          chapterLinks.push({
            title: rawLabel,
            url: absUrl,
            imageUrl: proxiedThumb,
            kind: 'chapter',
          });
        }
        if (
          rawLabel.length >= 4 &&
          !/login|sign in|register|privacy|terms|cookie|discord|twitter|facebook|instagram|donate|dmca|contact/i.test(rawLabel) &&
          !seenEntries.has(absUrl) &&
          entries.length < 40
        ) {
          seenEntries.add(absUrl);
          entries.push({
            title: rawLabel,
            url: absUrl,
            imageUrl: proxiedThumb,
            kind: isCh ? 'chapter' : 'link',
          });
        }
      }

      return res.json({
        siteUrl: resp.finalUrl,
        pageTitle,
        description,
        coverUrl,
        reachable: true,
        feedType: items.length > 0 || entries.length > 0 ? 'html' : 'none',
        searchTemplate,
        detectedFeeds: detectedFeeds.length > 0 ? detectedFeeds : undefined,
        items,
        chapterLinks,
        entries,
      });
    } catch {
      return res.json({
        siteUrl: safeUrl.toString(),
        pageTitle: safeUrl.hostname,
        description: '',
        reachable: false,
        blockedReason: 'Connection timed out or the site blocked server previews.',
        feedType: 'none',
        items: [],
        chapterLinks: [],
        entries: [],
      });
    }
  });

  // ---- Universal In-App Extension Chapter Page Extractor ----
  app.post('/api/extensions/read-chapter', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const safeUrl = await assertSafePublicUrl(rawUrl);
    if (!safeUrl) {
      return res.status(400).json({ error: 'Chapter URL must be a valid public HTTPS address.' });
    }
    try {
      const resp = await safePublicFetch(safeUrl.toString(), {
        accept: 'text/html,application/json,application/xml;q=0.9,*/*;q=0.5',
        maxBytes: 3 * 1024 * 1024,
        timeoutMs: 14000,
      });
      if (!resp || resp.status < 200 || resp.status >= 300) {
        return res.json({
          siteUrl: safeUrl.toString(),
          title: safeUrl.hostname,
          pageUrls: [],
          blockedReason: resp
            ? `Chapter page returned HTTP ${resp.status}. Open it in your browser to verify.`
            : 'Unable to reach chapter page.',
        });
      }

      // Direct image URL passed directly
      if (resp.contentType.toLowerCase().startsWith('image/')) {
        return res.json({
          siteUrl: resp.finalUrl,
          title: safeUrl.pathname.split('/').pop() || 'Page',
          pageUrls: [proxyExtImageUrl(resp.finalUrl, resp.finalUrl)],
        });
      }

      const body = resp.buffer.toString('utf8');
      if (/just a moment|cf-browser-verification|attention required! \| cloudflare/i.test(body)) {
        return res.json({
          siteUrl: resp.finalUrl,
          title: safeUrl.hostname,
          pageUrls: [],
          blockedReason: 'This chapter page requires Cloudflare browser verification.',
        });
      }

      const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? decodeHtmlText(titleMatch[1]).slice(0, 140) : safeUrl.hostname;

      const rawPages: string[] = [];
      const seen = new Set<string>();
      const pushPage = (u: string, alt = '') => {
        const abs = resolveHttpsUrl(u, resp.finalUrl);
        if (!abs || seen.has(abs)) return;
        if (looksLikeJunkImage(abs, alt)) return;
        if (/\.svg(\?|$)/i.test(abs)) return;
        // Skip tiny thumbnail query patterns when obvious
        if (/width=([1-9]\d|1[0-4]\d)(&|$)|\/thumb|small_icon/i.test(abs)) return;
        seen.add(abs);
        rawPages.push(abs);
      };

      // 1) Collect all <img> elements in DOM order (including lazy-load attrs)
      const imgRe = /<img\b[^>]+>/gi;
      let m: RegExpExecArray | null;
      while ((m = imgRe.exec(body)) !== null && rawPages.length < 180) {
        const tag = m[0];
        const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
        const src = extractImgAttr(tag, resp.finalUrl);
        if (src) pushPage(src, altMatch?.[1] || '');
      }

      // 2) If very few <img> tags were found, try a sibling .json chapter manifest (e.g. Dynasty/JSON APIs)
      if (rawPages.length < 2 && !resp.finalUrl.toLowerCase().endsWith('.json')) {
        try {
          const jsonCandidate = `${resp.finalUrl.replace(/\/$/, '')}.json`;
          const jResp = await safePublicFetch(jsonCandidate, {
            accept: 'application/json',
            maxBytes: 1024 * 1024,
            timeoutMs: 8000,
          });
          if (jResp && jResp.status >= 200 && jResp.status < 300) {
            const jData = JSON.parse(jResp.buffer.toString('utf8')) as {
              pages?: Array<{ url?: string; image?: string } | string>;
            };
            if (Array.isArray(jData.pages) && jData.pages.length > 0) {
              for (const p of jData.pages) {
                const raw = typeof p === 'string' ? p : p?.url || p?.image || '';
                if (raw) pushPage(raw);
              }
            }
          }
        } catch {
          // Ignore optional .json manifest failure
        }
      }

      // 3) If still very few <img> tags were found (common when readers inject pages via JS array),
      //    safely regex-extract HTTPS raster image URLs embedded in the page markup without executing scripts.
      if (rawPages.length < 2) {
        const embeddedRe = /https?:\\?\/\\?\/[^"'\s<>\\]+\.(?:jpe?g|png|webp|avif)(?:\?[^"'\s<>\\]*)?/gi;
        while ((m = embeddedRe.exec(body)) !== null && rawPages.length < 160) {
          pushPage(m[0]);
        }
      }

      // 3) Detect Previous / Next chapter navigation links
      let prevUrl: string | undefined;
      let nextUrl: string | undefined;
      const relPrev = body.match(/<link[^>]+rel=["']prev["'][^>]+href=["']([^"']+)["']/i);
      const relNext = body.match(/<link[^>]+rel=["']next["'][^>]+href=["']([^"']+)["']/i);
      if (relPrev) prevUrl = resolveHttpsUrl(relPrev[1], resp.finalUrl) || undefined;
      if (relNext) nextUrl = resolveHttpsUrl(relNext[1], resp.finalUrl) || undefined;

      if (!prevUrl || !nextUrl) {
        const navAnchorRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let am: RegExpExecArray | null;
        while ((am = navAnchorRe.exec(body)) !== null) {
          const text = decodeHtmlText(am[2]).toLowerCase();
          if (!prevUrl && /^(prev|previous|prev\.?|prev chapter|previous chapter|< prev|‹)$/.test(text)) {
            const u = resolveHttpsUrl(am[1], resp.finalUrl);
            if (u) prevUrl = u;
          }
          if (!nextUrl && /^(next|next\.?|next chapter|next >|›)$/.test(text)) {
            const u = resolveHttpsUrl(am[1], resp.finalUrl);
            if (u) nextUrl = u;
          }
          if (prevUrl && nextUrl) break;
        }
      }

      // Filter out unrelated chrome images if we got a clear majority from a single CDN/path
      let finalPages = rawPages;
      if (rawPages.length >= 4) {
        const hostCounts = new Map<string, number>();
        for (const u of rawPages) {
          try {
            const h = new URL(u).hostname;
            hostCounts.set(h, (hostCounts.get(h) || 0) + 1);
          } catch {}
        }
        const dominant = Array.from(hostCounts.entries()).sort((a, b) => b[1] - a[1])[0];
        if (dominant && dominant[1] >= Math.max(3, Math.floor(rawPages.length * 0.55))) {
          finalPages = rawPages.filter((u) => {
            try {
              return new URL(u).hostname === dominant[0];
            } catch {
              return false;
            }
          });
        }
      }

      return res.json({
        siteUrl: resp.finalUrl,
        title,
        pageUrls: finalPages.slice(0, 150).map((u) => proxyExtImageUrl(u, resp.finalUrl)),
        prevUrl,
        nextUrl,
      });
    } catch {
      return res.json({
        siteUrl: safeUrl.toString(),
        title: safeUrl.hostname,
        pageUrls: [],
        blockedReason: 'Could not extract pages from this chapter right now.',
      });
    }
  });

  // ---- Internet Archive Open Comics API Proxy ----
  app.get('/api/archive/search', async (req: Request, res: Response) => {
    try {
      const qRaw = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const rawPage = Number(req.query.page ?? 1);
      const page = Number.isFinite(rawPage) ? Math.min(Math.max(Math.floor(rawPage), 1), 20) : 1;
      const safeTerm = qRaw.replace(/[^a-zA-Z0-9 _-]/g, ' ').trim();
      const baseQuery =
        'mediatype:texts AND collection:(comics) AND NOT access-restricted-item:true AND NOT subject:(erotica OR nsfw OR adult OR hentai) AND imagecount:[8 TO 120]';
      const fullQuery = safeTerm ? `${baseQuery} AND (${safeTerm})` : baseQuery;
      const params = new URLSearchParams({
        q: fullQuery,
        'fl[]': 'identifier',
        'sort[]': 'downloads desc',
        rows: '20',
        page: String(page),
        output: 'json',
      });
      // Append extra fields individually
      params.append('fl[]', 'title');
      params.append('fl[]', 'creator');
      params.append('fl[]', 'year');
      params.append('fl[]', 'description');
      params.append('fl[]', 'imagecount');

      const r = await fetch(`https://archive.org/advancedsearch.php?${params.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) return res.status(502).json({ error: 'Internet Archive unavailable.' });
      const data = (await r.json()) as {
        response?: {
          numFound?: number;
          docs?: Array<{
            identifier?: string;
            title?: string | string[];
            creator?: string | string[];
            year?: string | number;
            description?: string | string[];
            imagecount?: number;
          }>;
        };
      };
      const docs = data.response?.docs || [];
      const items = docs
        .filter((d) => typeof d.identifier === 'string' && /^[a-zA-Z0-9._-]+$/.test(d.identifier))
        .map((d) => {
          const id = String(d.identifier);
          const title = Array.isArray(d.title) ? d.title[0] : d.title || id;
          const creator = Array.isArray(d.creator) ? d.creator.join(', ') : d.creator || 'Archive Contributor';
          const desc = Array.isArray(d.description) ? d.description.join(' ') : d.description || '';
          const cleanDesc = String(desc).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200);
          return {
            id: `ia-${id}`,
            sourceId: 'archive' as const,
            title: String(title).slice(0, 200),
            author: String(creator).slice(0, 120),
            status: 'completed',
            year: d.year ? Number(d.year) || null : null,
            description: cleanDesc || `Open-access comic volume (${d.imagecount || '?'} pages) from Internet Archive.`,
            coverUrl: proxyImageUrl(`https://archive.org/services/img/${encodeURIComponent(id)}`),
            genres: ['Open Archive', `${d.imagecount || 0} pages`],
            updatedAt: '',
          };
        });

      return res.json({
        items,
        total: data.response?.numFound || items.length,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to load Internet Archive comics.' });
    }
  });

  app.get('/api/archive/item/:id', async (req: Request, res: Response) => {
    const rawId = req.params.id.replace(/^ia-/, '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawId) || rawId.length > 160) {
      return res.status(400).json({ error: 'Invalid archive identifier.' });
    }
    try {
      const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(rawId)}/metadata`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return res.status(502).json({ error: 'Archive metadata unavailable.' });
      const json = (await r.json()) as { result?: { title?: string; imagecount?: string | number; date?: string } };
      const count = Math.min(Math.max(Number(json.result?.imagecount || 0), 1), 80);
      const localPageUrls = Array.from({ length: count }, (_v, idx) =>
        proxyImageUrl(`https://archive.org/download/${encodeURIComponent(rawId)}/page/n${idx}_w900.jpg`)
      );
      return res.json({
        chapter: {
          id: `ia-${rawId}-full`,
          mangaId: `ia-${rawId}`,
          volume: '1',
          chapter: '1',
          title: String(json.result?.title || 'Full Issue').slice(0, 180),
          language: 'en',
          pages: count,
          publishAt: String(json.result?.date || ''),
          groupName: 'Internet Archive',
          localPageUrls,
        },
      });
    } catch {
      return res.status(502).json({ error: 'Unable to load archive pages.' });
    }
  });

  // ---- xkcd Public Webcomic API Proxy ----
  app.get('/api/xkcd/latest', async (_req: Request, res: Response) => {
    try {
      const r = await fetch('https://xkcd.com/info.0.json', {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return res.status(502).json({ error: 'xkcd unavailable.' });
      const data = (await r.json()) as {
        num: number;
        title: string;
        alt: string;
        img: string;
        year: string;
        month: string;
        day: string;
      };
      return res.json({
        ...data,
        img: parseSafeImageUrl(data.img) ? proxyImageUrl(data.img) : '',
      });
    } catch {
      return res.status(502).json({ error: 'xkcd unavailable.' });
    }
  });

  app.get('/api/xkcd/:num', async (req: Request, res: Response) => {
    const num = Number(req.params.num);
    if (!Number.isInteger(num) || num < 1 || num > 100000) {
      return res.status(400).json({ error: 'Invalid comic number.' });
    }
    try {
      const r = await fetch(`https://xkcd.com/${num}/info.0.json`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return res.status(r.status).json({ error: 'Comic not found.' });
      const data = (await r.json()) as {
        num: number;
        title: string;
        alt: string;
        img: string;
        year: string;
        month: string;
        day: string;
      };
      return res.json({
        ...data,
        img: parseSafeImageUrl(data.img) ? proxyImageUrl(data.img) : '',
      });
    } catch {
      return res.status(502).json({ error: 'Unable to load comic.' });
    }
  });

  // ---- MangaDex API Proxy Endpoints ----
  app.get('/api/mangadex/tags', async (_req: Request, res: Response) => {
    try {
      if (cachedTags && Date.now() < cachedTags.expiresAt) {
        return res.json({ tags: cachedTags.data });
      }
      const json = (await fetchMangaDex('/manga/tag')) as { data?: MangaDexTag[] };
      const tags = (json.data || [])
        .filter((t) => t.attributes?.group === 'genre' || t.attributes?.group === 'theme')
        .map((t) => ({
          id: t.id,
          name: t.attributes?.name?.en || '',
          group: t.attributes?.group || 'genre',
        }))
        .filter((t) => t.name.length > 0)
        .sort((a, b) => a.name.localeCompare(b.name));
      cachedTags = { expiresAt: Date.now() + 60 * 60 * 1000, data: tags };
      return res.json({ tags });
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 502;
      return res.status(status).json({ error: 'Unable to load catalog tags.' });
    }
  });

  app.get('/api/mangadex/search', async (req: Request, res: Response) => {
    try {
      const params = new URLSearchParams();
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 100) : '';
      if (title) params.set('title', title);

      const rawLimit = Number(req.query.limit ?? 24);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 40) : 24;
      const rawOffset = Number(req.query.offset ?? 0);
      const offset = Number.isFinite(rawOffset) ? Math.min(Math.max(Math.floor(rawOffset), 0), 1000) : 0;

      params.set('limit', String(limit));
      params.set('offset', String(offset));
      params.append('includes[]', 'cover_art');
      params.append('includes[]', 'author');
      params.append('includes[]', 'artist');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('availableTranslatedLanguage[]', 'en');
      params.set('hasAvailableChapters', 'true');

      const sort = typeof req.query.sort === 'string' ? req.query.sort : 'popular';
      if (sort === 'latest') params.set('order[latestUploadedChapter]', 'desc');
      else if (sort === 'updated') params.set('order[updatedAt]', 'desc');
      else if (sort === 'rating') params.set('order[rating]', 'desc');
      else params.set('order[followedCount]', 'desc');

      const status = typeof req.query.status === 'string' ? req.query.status : '';
      if (['ongoing', 'completed', 'hiatus', 'cancelled'].includes(status)) {
        params.append('status[]', status);
      }

      const tagId = typeof req.query.tagId === 'string' ? req.query.tagId : '';
      if (UUID_RE.test(tagId)) {
        params.append('includedTags[]', tagId);
      }

      const json = (await fetchMangaDex(`/manga?${params.toString()}`)) as {
        data?: MangaDexManga[];
        total?: number;
      };
      const items = (json.data || []).map(normalizeManga);
      return res.json({
        items,
        total: typeof json.total === 'number' ? json.total : items.length,
        limit,
        offset,
      });
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 502;
      return res.status(status).json({ error: 'Unable to load manga catalog right now.' });
    }
  });

  app.get('/api/mangadex/manga/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      return res.status(400).json({ error: 'Invalid manga identifier.' });
    }
    try {
      const json = (await fetchMangaDex(
        `/manga/${id}?includes[]=cover_art&includes[]=author&includes[]=artist`
      )) as { data?: MangaDexManga };
      if (!json.data) {
        return res.status(404).json({ error: 'Manga not found.' });
      }
      return res.json({ item: normalizeManga(json.data) });
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 502;
      return res.status(status).json({ error: 'Unable to load manga details.' });
    }
  });

  app.get('/api/mangadex/manga/:id/feed', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      return res.status(400).json({ error: 'Invalid manga identifier.' });
    }
    try {
      const rawLang =
        typeof req.query.lang === 'string' && LANG_RE.test(req.query.lang) ? req.query.lang : 'en';
      const order = req.query.order === 'asc' ? 'asc' : 'desc';
      const rawLimit = Number(req.query.limit ?? 60);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 60;
      const rawOffset = Number(req.query.offset ?? 0);
      const offset = Number.isFinite(rawOffset) ? Math.min(Math.max(Math.floor(rawOffset), 0), 2000) : 0;

      const params = new URLSearchParams();
      params.append('translatedLanguage[]', rawLang);
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('includes[]', 'scanlation_group');
      params.set('order[volume]', order);
      params.set('order[chapter]', order);
      params.set('limit', String(limit));
      params.set('offset', String(offset));

      const json = (await fetchMangaDex(`/manga/${id}/feed?${params.toString()}`)) as {
        data?: Array<{
          id: string;
          attributes?: {
            volume?: string | null;
            chapter?: string | null;
            title?: string | null;
            translatedLanguage?: string;
            pages?: number;
            publishAt?: string;
            externalUrl?: string | null;
          };
          relationships?: MangaDexRelationship[];
        }>;
        total?: number;
      };

      const chapters = (json.data || [])
        .filter((ch) => !ch.attributes?.externalUrl && (ch.attributes?.pages ?? 0) > 0)
        .map((ch) => {
          const attrs = ch.attributes || {};
          const groupRel = (ch.relationships || []).find((r) => r.type === 'scanlation_group');
          const groupName =
            groupRel && groupRel.attributes && typeof groupRel.attributes.name === 'string'
              ? groupRel.attributes.name
              : 'Independent';
          return {
            id: ch.id,
            mangaId: id,
            volume: attrs.volume || '',
            chapter: attrs.chapter || '0',
            title: attrs.title || '',
            language: attrs.translatedLanguage || rawLang,
            pages: attrs.pages || 0,
            publishAt: attrs.publishAt || '',
            groupName,
          };
        });

      return res.json({
        chapters,
        total: typeof json.total === 'number' ? json.total : chapters.length,
        limit,
        offset,
      });
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 502;
      return res.status(status).json({ error: 'Unable to load chapter list.' });
    }
  });

  app.get('/api/mangadex/at-home/:chapterId', async (req: Request, res: Response) => {
    const chapterId = req.params.chapterId;
    if (!UUID_RE.test(chapterId)) {
      return res.status(400).json({ error: 'Invalid chapter identifier.' });
    }
    try {
      const json = (await fetchMangaDex(`/at-home/server/${chapterId}`)) as {
        baseUrl?: string;
        chapter?: {
          hash?: string;
          data?: string[];
          dataSaver?: string[];
        };
      };
      const baseUrl = json.baseUrl || '';
      const hash = json.chapter?.hash || '';
      const parsedBase = parseSafeImageUrl(baseUrl);
      if (!parsedBase || !hash || !/^[a-f0-9]+$/i.test(hash)) {
        return res.status(502).json({ error: 'Chapter server returned an invalid address.' });
      }
      const cleanBase = `${parsedBase.origin}`;
      const dataFiles = Array.isArray(json.chapter?.data) ? json.chapter.data : [];
      const dataSaverFiles = Array.isArray(json.chapter?.dataSaver) ? json.chapter.dataSaver : [];

      const safeFile = (name: string) => /^[a-zA-Z0-9._-]+$/.test(name);
      const data = dataFiles
        .filter(safeFile)
        .map((f) => proxyImageUrl(`${cleanBase}/data/${hash}/${f}`));
      const dataSaver = dataSaverFiles
        .filter(safeFile)
        .map((f) => proxyImageUrl(`${cleanBase}/data-saver/${hash}/${f}`));

      return res.json({ data, dataSaver });
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 502;
      return res.status(status).json({ error: 'Unable to load chapter pages.' });
    }
  });

  app.get('/api/image', async (req: Request, res: Response) => {
    const initialUrl = parseSafeImageUrl(req.query.url);
    if (!initialUrl) {
      return res.status(400).send('Invalid image URL');
    }
    try {
      let currentUrl = initialUrl;
      let upstream: globalThis.Response | null = null;
      for (let redirects = 0; redirects < 3; redirects++) {
        upstream = await fetch(currentUrl.toString(), {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          const location = upstream.headers.get('location');
          if (!location) break;
          const next = parseSafeImageUrl(new URL(location, currentUrl).toString());
          if (!next) {
            return res.status(403).send('Disallowed redirect target');
          }
          currentUrl = next;
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) {
        return res.status(upstream?.status || 502).send('Image fetch failed');
      }

      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.startsWith('image/')) {
        return res.status(415).send('Unsupported media type');
      }

      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > MAX_IMAGE_BYTES) {
        return res.status(413).send('Image exceeds size limit');
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > MAX_IMAGE_BYTES) {
        return res.status(413).send('Image exceeds size limit');
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(Buffer.from(arrayBuf));
    } catch {
      return res.status(502).send('Image proxy error');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Koma server running on http://localhost:${PORT}`);
  });
}

startServer();
