import JSZip from 'jszip';
import type { ChapterItem, MangaItem } from '../types';

export interface LocalSeriesBundle {
  manga: MangaItem;
  chapters: ChapterItem[];
}

function buildPanelSvgDataUrl(opts: {
  title: string;
  chapter: string;
  page: number;
  total: number;
  palette: [string, string, string];
  lines: string[];
  caption: string;
}): string {
  const [bg, ink, accent] = opts.palette;
  const escapedTitle = escapeXml(opts.title);
  const escapedCaption = escapeXml(opts.caption);
  const panelText = opts.lines
    .map(
      (line, idx) =>
        `<text x="64" y="${640 + idx * 38}" fill="${ink}" font-family="system-ui, sans-serif" font-size="24" font-weight="500">${escapeXml(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1160" width="800" height="1160">
  <rect width="800" height="1160" fill="${bg}"/>
  <rect x="34" y="34" width="732" height="1092" fill="#ffffff" stroke="${ink}" stroke-width="4"/>
  <!-- Top Wide Panel -->
  <rect x="54" y="54" width="692" height="310" fill="${bg}" stroke="${ink}" stroke-width="3"/>
  <path d="M54 270 Q240 205 420 260 T746 230 L746 364 L54 364 Z" fill="${accent}" opacity="0.18"/>
  <path d="M54 300 Q260 250 500 295 T746 270 L746 364 L54 364 Z" fill="${ink}" opacity="0.12"/>
  <circle cx="${170 + opts.page * 95}" cy="160" r="36" fill="${accent}" opacity="0.85"/>
  <text x="80" y="106" fill="${ink}" font-family="system-ui, sans-serif" font-size="18" font-weight="700" letter-spacing="1.5">${escapedTitle.toUpperCase()} — CH. ${escapeXml(opts.chapter)}</text>
  <!-- Split Middle Panels -->
  <rect x="54" y="384" width="336" height="200" fill="#F8F9FB" stroke="${ink}" stroke-width="3"/>
  <line x1="54" y1="530" x2="390" y2="410" stroke="${accent}" stroke-width="2" opacity="0.5"/>
  <line x1="54" y1="555" x2="390" y2="435" stroke="${ink}" stroke-width="1.5" opacity="0.2"/>
  <rect x="78" y="408" width="220" height="44" fill="#ffffff" stroke="${ink}" stroke-width="2"/>
  <text x="94" y="437" fill="${ink}" font-family="system-ui, sans-serif" font-size="18" font-weight="600">${escapedCaption}</text>

  <rect x="410" y="384" width="336" height="200" fill="${bg}" stroke="${ink}" stroke-width="3"/>
  <path d="M440 560 L540 430 L620 510 L710 420 L746 470 L746 584 L410 584 Z" fill="${ink}" opacity="0.16"/>
  <circle cx="645" cy="436" r="20" fill="#ffffff" stroke="${ink}" stroke-width="2.5"/>

  <!-- Lower Narrative Panel -->
  <rect x="54" y="604" width="692" height="440" fill="#FCFCFD" stroke="${ink}" stroke-width="3"/>
  <rect x="64" y="604" width="672" height="2" fill="none"/>
  ${panelText}
  <line x1="80" y1="860" x2="720" y2="860" stroke="${ink}" stroke-width="2" opacity="0.15"/>
  <path d="M120 970 C240 870, 560 870, 680 970" fill="none" stroke="${accent}" stroke-width="3" opacity="0.45"/>
  <text x="400" y="1010" text-anchor="middle" fill="${ink}" opacity="0.55" font-family="monospace" font-size="16">Local Edition · Illustrated Storyboard Preview</text>
  <text x="746" y="1098" text-anchor="end" fill="${ink}" font-family="monospace" font-size="20" font-weight="700">${String(opts.page).padStart(2, '0')} / ${String(opts.total).padStart(2, '0')}</text>
  <text x="54" y="1098" fill="${ink}" opacity="0.5" font-family="system-ui, sans-serif" font-size="16">Koma Local Shelf</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function makeSamplePages(
  title: string,
  chapter: string,
  palette: [string, string, string],
  beats: Array<{ caption: string; lines: string[] }>
): string[] {
  return beats.map((beat, idx) =>
    buildPanelSvgDataUrl({
      title,
      chapter,
      page: idx + 1,
      total: beats.length,
      palette,
      lines: beat.lines,
      caption: beat.caption,
    })
  );
}

export const BUILTIN_LOCAL_SERIES: LocalSeriesBundle[] = [
  {
    manga: {
      id: 'local-harbor-lanterns',
      sourceId: 'local',
      title: 'Harbor of Paper Lanterns',
      description:
        'Each autumn the tide recedes far enough to reveal an older stone pier below the port town of Minato. An apprentice cartographer charts the glowing buoys left behind by ships that no longer appear on any timetable.',
      coverUrl: '/src/assets/images/cover_harbor_lanterns_1797949977881.jpg',
      author: 'Sora Takahashi',
      status: 'ongoing',
      year: 2025,
      genres: ['Mystery', 'Slice of Life', 'Supernatural'],
      updatedAt: '2026-12-20T09:00:00Z',
    },
    chapters: [
      {
        id: 'local-harbor-ch-1',
        mangaId: 'local-harbor-lanterns',
        volume: '1',
        chapter: '1',
        title: 'Low Tide at Pier Four',
        language: 'en',
        pages: 5,
        publishAt: '2026-12-12T08:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Harbor of Paper Lanterns',
          '1',
          ['#EDF1F7', '#182235', '#D97706'],
          [
            {
              caption: '5:42 PM · Evening Ebb',
              lines: [
                'By the time the ferry sounded its second horn,',
                'the harbor lamps were already awake along the hill.',
                'Ren adjusted the strap of her satchel and counted the steps.',
              ],
            },
            {
              caption: 'Stone Jetty',
              lines: [
                'Below the high-water mark, pale barnacles spelled out',
                'coordinates no municipal chart bothered to keep.',
              ],
            },
            {
              caption: 'Paper Glow',
              lines: [
                'A single lantern drifted past the mooring ring,',
                'still warm despite the salt wind blowing off the strait.',
                'Inside its folded ribs sat a stamped transit stub.',
              ],
            },
            {
              caption: 'The Harbor Keeper',
              lines: [
                '"If you want to map what comes back with the tide,"',
                'the old keeper said, "start before the moon clears the ridge."',
              ],
            },
            {
              caption: 'End of Chapter 1',
              lines: [
                'Note: Import your own .cbz or .zip manga archive',
                'under Browse → Local Source to read real image pages.',
              ],
            },
          ]
        ),
      },
      {
        id: 'local-harbor-ch-2',
        mangaId: 'local-harbor-lanterns',
        volume: '1',
        chapter: '2',
        title: 'The Salt Timetable',
        language: 'en',
        pages: 4,
        publishAt: '2026-12-20T09:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Harbor of Paper Lanterns',
          '2',
          ['#EBF0F7', '#182235', '#2B5CE6'],
          [
            {
              caption: '06:10 AM · Wharf Ledger',
              lines: [
                'Every vessel listed in red ink carried mail between',
                'islands that sat just beyond the morning haze.',
              ],
            },
            {
              caption: 'Brass Compass',
              lines: [
                'The needle hesitated before settling northeast,',
                'pointing directly across the quiet bay.',
              ],
            },
            {
              caption: 'First Sounding',
              lines: [
                'She dipped the plumb line twice and recorded',
                'a depth twice as deep as last October.',
              ],
            },
            {
              caption: 'End of Chapter 2',
              lines: ['Tap the Chapters button or arrow keys to continue to Chapter 3.'],
            },
          ]
        ),
      },
      {
        id: 'local-harbor-ch-3',
        mangaId: 'local-harbor-lanterns',
        volume: '1',
        chapter: '3',
        title: 'North Breakwater Signal',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-22T08:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Harbor of Paper Lanterns',
          '3',
          ['#EAEFF7', '#182235', '#0D9488'],
          [
            {
              caption: '07:15 AM · Lighthouse Stair',
              lines: [
                'Mist curled over the brass railing as the harbor bell',
                'rang three slow notes to open the morning channel.',
              ],
            },
            {
              caption: 'Folded Chart',
              lines: [
                'Ren spread the damp paper flat beneath a glass paperweight.',
                'Three red triangles lined up with the sunken jetty.',
              ],
            },
            {
              caption: 'End of Chapter 3',
              lines: ['All three chapters of Harbor of Paper Lanterns are complete.'],
            },
          ]
        ),
      },
    ],
  },
  {
    manga: {
      id: 'local-clockwork-botanist',
      sourceId: 'local',
      title: 'The Conservatory Almanac',
      description:
        'Inside a restored glasshouse above the river, a meticulous illustrator catalogs rare alpine ferns alongside brass hygrometers left by her grandmother.',
      coverUrl: '/src/assets/images/cover_clockwork_botanist_1797949978159.jpg',
      author: 'Hana Mori',
      status: 'completed',
      year: 2024,
      genres: ['Slice of Life', 'Historical', 'Drama'],
      updatedAt: '2026-12-18T11:30:00Z',
    },
    chapters: [
      {
        id: 'local-conservatory-ch-1',
        mangaId: 'local-clockwork-botanist',
        volume: '1',
        chapter: '1',
        title: 'Glass & Mist',
        language: 'en',
        pages: 4,
        publishAt: '2026-12-18T11:30:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'The Conservatory Almanac',
          '1',
          ['#EFF4F0', '#1E2D24', '#3F6A52'],
          [
            {
              caption: 'Morning Light',
              lines: [
                'Condensation traced pale lines down the vaulted glass,',
                'gathering in small droplets above the fern beds.',
              ],
            },
            {
              caption: 'Drafting Table',
              lines: [
                'With ink nib steady, Mio copied the vein pattern',
                'of a specimen bloomed for the first time in twelve winters.',
              ],
            },
            {
              caption: 'Pressed Leaf',
              lines: [
                'Between pages forty and forty-one lay a folded note:',
                '"Never prune before checking the barometer twice."',
              ],
            },
            {
              caption: 'End of Chapter 1',
              lines: ['Try switching between Webtoon, LTR, and RTL reader modes.'],
            },
          ]
        ),
      },
      {
        id: 'local-conservatory-ch-2',
        mangaId: 'local-clockwork-botanist',
        volume: '1',
        chapter: '2',
        title: 'Copper Hygrometer',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-19T10:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'The Conservatory Almanac',
          '2',
          ['#EFF4F0', '#1E2D24', '#B45309'],
          [
            {
              caption: 'Afternoon Sun',
              lines: [
                'The south pane warmed the cedar benches while dust motes',
                'floated lazily between hanging baskets of maidenhair fern.',
              ],
            },
            {
              caption: 'Calibration',
              lines: [
                'Mio tightened the tiny brass screw by a quarter turn',
                'until the needle matched her grandmother’s winter logbook.',
              ],
            },
            {
              caption: 'End of Chapter 2',
              lines: ['Use the Next arrow or Chapters list to open Chapter 3.'],
            },
          ]
        ),
      },
      {
        id: 'local-conservatory-ch-3',
        mangaId: 'local-clockwork-botanist',
        volume: '1',
        chapter: '3',
        title: 'Seed Vault Entry',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-21T16:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'The Conservatory Almanac',
          '3',
          ['#EEF3EE', '#1E2D24', '#2B5CE6'],
          [
            {
              caption: 'Dusk',
              lines: [
                'Paper packets rested in neat oak drawers labeled by altitude,',
                'ridge, and the month rain returned to the valley.',
              ],
            },
            {
              caption: 'New Page',
              lines: [
                'She inked the final specimen number into the ledger',
                'and closed the brass clasp before nightfall.',
              ],
            },
            {
              caption: 'End of Chapter 3',
              lines: ['You have finished all chapters of The Conservatory Almanac.'],
            },
          ]
        ),
      },
    ],
  },
  {
    manga: {
      id: 'local-ridge-express',
      sourceId: 'local',
      title: 'Midnight Ridge Express',
      description:
        'A retired sleeper train departs once a week along the northern viaducts. Its passengers trade postcards, recipes, and small stories until dawn breaks over the pines.',
      coverUrl: '/src/assets/images/cover_ridge_express_1797949980127.jpg',
      author: 'Kenji Watanabe',
      status: 'ongoing',
      year: 2026,
      genres: ['Adventure', 'Slice of Life'],
      updatedAt: '2026-12-21T07:15:00Z',
    },
    chapters: [
      {
        id: 'local-ridge-ch-1',
        mangaId: 'local-ridge-express',
        volume: '1',
        chapter: '1',
        title: 'Across the Iron Viaduct',
        language: 'en',
        pages: 4,
        publishAt: '2026-12-21T07:15:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Midnight Ridge Express',
          '1',
          ['#EAEFF5', '#17202E', '#C27803'],
          [
            {
              caption: 'Car No. 4 · 23:45',
              lines: [
                'Outside the dining car window, pine ridges vanished',
                'into silver fog while the tea kettle softly hummed.',
              ],
            },
            {
              caption: 'Crossing the Valley',
              lines: [
                'Iron girders rang underfoot in steady triplets,',
                'echoing back from the far granite cliff face.',
              ],
            },
            {
              caption: 'First Horizon',
              lines: [
                'A narrow ribbon of gold separated night from morning',
                'just as the conductor called out the summit platform.',
              ],
            },
            {
              caption: 'End of Chapter 1',
              lines: ['Reading progress automatically syncs to your Koma library.'],
            },
          ]
        ),
      },
      {
        id: 'local-ridge-ch-2',
        mangaId: 'local-ridge-express',
        volume: '1',
        chapter: '2',
        title: 'Postcards at Mile Forty',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-21T19:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Midnight Ridge Express',
          '2',
          ['#ECEFF6', '#17202E', '#2B5CE6'],
          [
            {
              caption: '01:12 AM · Dining Car',
              lines: [
                'A ceramic tray slid gently with the sway of the curve,',
                'holding two mugs of ginger tea and a stack of stamped cards.',
              ],
            },
            {
              caption: 'Station Halt',
              lines: [
                'No one stepped off at the timber platform—only a mailbag',
                'swapped hands beneath the warm amber signal lamp.',
              ],
            },
            {
              caption: 'End of Chapter 2',
              lines: ['Continue to Chapter 3 using the arrow button below.'],
            },
          ]
        ),
      },
      {
        id: 'local-ridge-ch-3',
        mangaId: 'local-ridge-express',
        volume: '1',
        chapter: '3',
        title: 'Summit Platform Dawn',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-22T06:30:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Midnight Ridge Express',
          '3',
          ['#F2F4F8', '#17202E', '#D97706'],
          [
            {
              caption: '05:48 AM · Ridge Pass',
              lines: [
                'Frost dusted the brake wheels as the pines opened onto',
                'a wide plateau bathed in crisp peach sunlight.',
              ],
            },
            {
              caption: 'Last Stop',
              lines: [
                'Passengers traded farewells beside the stone water tower,',
                'already planning what stories to bring next Friday.',
              ],
            },
            {
              caption: 'End of Chapter 3',
              lines: ['You have finished all chapters of Midnight Ridge Express.'],
            },
          ]
        ),
      },
    ],
  },
  {
    manga: {
      id: 'local-paper-kite',
      sourceId: 'local',
      title: 'Rooftop Windward',
      description:
        'Over a single quiet summer above tiled city rooftops, two neighbors test handmade paper kites to measure the afternoon sea breeze.',
      coverUrl: '/src/assets/images/cover_paper_kite_1797949980149.jpg',
      author: 'Aoi Fujimoto',
      status: 'ongoing',
      year: 2025,
      genres: ['Slice of Life', 'Drama'],
      updatedAt: '2026-12-19T14:20:00Z',
    },
    chapters: [
      {
        id: 'local-kite-ch-1',
        mangaId: 'local-paper-kite',
        volume: '1',
        chapter: '1',
        title: 'Cobalt Thread',
        language: 'en',
        pages: 4,
        publishAt: '2026-12-19T14:20:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Rooftop Windward',
          '1',
          ['#EEF3FA', '#162032', '#2B5CE6'],
          [
            {
              caption: '15:20 · East Terrace',
              lines: [
                'Laundry lines rippled across three consecutive alleys',
                'before the gust finally climbed onto the cedar deck.',
              ],
            },
            {
              caption: 'Spool Check',
              lines: [
                'She let out thirty paces of cotton twine and watched',
                'the cobalt diamond steady itself against the cumulus.',
              ],
            },
            {
              caption: 'City Below',
              lines: [
                'From four stories up, tiled roofs looked like calm waves',
                'stretching all the way toward the distant hills.',
              ],
            },
            {
              caption: 'End of Chapter 1',
              lines: ['Try tapping the left/right edges or using Arrow keys to turn pages.'],
            },
          ]
        ),
      },
      {
        id: 'local-kite-ch-2',
        mangaId: 'local-paper-kite',
        volume: '1',
        chapter: '2',
        title: 'Crosswind Over the Canal',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-20T15:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Rooftop Windward',
          '2',
          ['#ECF2FA', '#162032', '#0D9488'],
          [
            {
              caption: '16:05 · West Rail',
              lines: [
                'A sudden gust lifted the kite tail clean above the',
                'telephone poles, tracing slow figure-eights against the clouds.',
              ],
            },
            {
              caption: 'Sketchbook Note',
              lines: [
                'They timed every dip with a kitchen stopwatch and marked',
                'the sea-breeze arrows right along the margin.',
              ],
            },
            {
              caption: 'End of Chapter 2',
              lines: ['Open Chapter 3 from the reader arrows or chapter drawer.'],
            },
          ]
        ),
      },
      {
        id: 'local-kite-ch-3',
        mangaId: 'local-paper-kite',
        volume: '1',
        chapter: '3',
        title: 'Evening Thermal',
        language: 'en',
        pages: 3,
        publishAt: '2026-12-21T18:00:00Z',
        groupName: 'Local Shelf',
        localPageUrls: makeSamplePages(
          'Rooftop Windward',
          '3',
          ['#F0F3FA', '#162032', '#C27803'],
          [
            {
              caption: '18:22 · Sunset Deck',
              lines: [
                'Warm air rising from the slate roofs held the diamond aloft',
                'long after the streetlamps blinked on below.',
              ],
            },
            {
              caption: 'Reeling In',
              lines: [
                'When the sky turned deep indigo, they wound the spool slowly',
                'and hung the kite beside the sliding porch door.',
              ],
            },
            {
              caption: 'End of Chapter 3',
              lines: ['All three chapters of Rooftop Windward are complete.'],
            },
          ]
        ),
      },
    ],
  },
];

const importedLocalMap = new Map<string, LocalSeriesBundle>();

export function getAllLocalSeries(): LocalSeriesBundle[] {
  return [...Array.from(importedLocalMap.values()), ...BUILTIN_LOCAL_SERIES];
}

export function getLocalBundle(mangaId: string): LocalSeriesBundle | undefined {
  return getAllLocalSeries().find((b) => b.manga.id === mangaId);
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function makeSlugId(prefix: string, name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${slug || 'series'}-${rand}`;
}

export async function importCbzArchive(file: File): Promise<LocalSeriesBundle> {
  const zip = await JSZip.loadAsync(file);
  const imageEntries = Object.values(zip.files)
    .filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX') && IMAGE_EXT_RE.test(entry.name))
    .sort((a, b) => naturalCompare(a.name, b.name));

  if (imageEntries.length === 0) {
    throw new Error('No supported image pages were found inside this archive.');
  }

  const pageUrls: string[] = [];
  for (const entry of imageEntries) {
    const blob = await entry.async('blob');
    const ext = entry.name.split('.').pop()?.toLowerCase() || 'jpeg';
    const mime =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : ext === 'avif'
              ? 'image/avif'
              : 'image/jpeg';
    const typedBlob = new Blob([blob], { type: mime });
    pageUrls.push(URL.createObjectURL(typedBlob));
  }

  const cleanTitle = file.name.replace(/\.(cbz|zip)$/i, '').replace(/[_]+/g, ' ').trim() || 'Imported Comic';
  const mangaId = makeSlugId('local-cbz', cleanTitle);
  const chapterId = `${mangaId}-ch-1`;

  const bundle: LocalSeriesBundle = {
    manga: {
      id: mangaId,
      sourceId: 'local',
      title: cleanTitle,
      description: `Imported locally from ${file.name} (${pageUrls.length} pages). Local archive pages remain inside your browser session and are never uploaded.`,
      coverUrl: pageUrls[0],
      author: 'Local Archive',
      status: 'completed',
      year: new Date().getFullYear(),
      genres: ['Local Archive'],
      updatedAt: new Date().toISOString(),
    },
    chapters: [
      {
        id: chapterId,
        mangaId,
        volume: '1',
        chapter: '1',
        title: cleanTitle,
        language: 'en',
        pages: pageUrls.length,
        publishAt: new Date().toISOString(),
        groupName: 'Local CBZ',
        localPageUrls: pageUrls,
      },
    ],
  };

  importedLocalMap.set(mangaId, bundle);
  return bundle;
}

export function importLocalImages(files: FileList | File[], titleInput?: string): LocalSeriesBundle {
  const imageFiles = Array.from(files)
    .filter((f) => IMAGE_EXT_RE.test(f.name) || f.type.startsWith('image/'))
    .sort((a, b) => naturalCompare(a.name, b.name));

  if (imageFiles.length === 0) {
    throw new Error('Select one or more PNG, JPG, or WebP images.');
  }

  const pageUrls = imageFiles.map((f) => URL.createObjectURL(f));
  const cleanTitle = titleInput?.trim() || imageFiles[0].name.replace(IMAGE_EXT_RE, '').replace(/[_-]+/g, ' ') || 'Local Gallery';
  const mangaId = makeSlugId('local-img', cleanTitle);
  const chapterId = `${mangaId}-ch-1`;

  const bundle: LocalSeriesBundle = {
    manga: {
      id: mangaId,
      sourceId: 'local',
      title: cleanTitle,
      description: `Imported locally from ${imageFiles.length} image files. Files remain on your device for this session.`,
      coverUrl: pageUrls[0],
      author: 'Local Images',
      status: 'completed',
      year: new Date().getFullYear(),
      genres: ['Local Archive'],
      updatedAt: new Date().toISOString(),
    },
    chapters: [
      {
        id: chapterId,
        mangaId,
        volume: '1',
        chapter: '1',
        title: cleanTitle,
        language: 'en',
        pages: pageUrls.length,
        publishAt: new Date().toISOString(),
        groupName: 'Local Folder',
        localPageUrls: pageUrls,
      },
    ],
  };

  importedLocalMap.set(mangaId, bundle);
  return bundle;
}
