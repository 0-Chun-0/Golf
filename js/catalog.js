// Liste des parcours proposés. Un même fichier GeoJSON contient souvent plusieurs
// parcours : "loop" indique lequel garder (comparé au résultat de getLoopName).
const NATIONAL = './Courses/LeGolfNational.geojson';
const LESIGNY = './Courses/Lesigny.geojson';
const STANDREWS = './Courses/StAndrews.geojson';
const PEBBLE = './Courses/PebbleBeach.geojson';

// AJOUTER UN PARCOURS
// 1. Mettre le fichier dans le dossier Courses, par exemple MonGolf.geojson
// 2. Ajouter une ligne dans la liste ci-dessous (avec une virgule après la ligne précédente) :
//      { group: 'Mon golf', url: './Courses/MonGolf.geojson', label: 'Mon golf' }
//    Sans "loop", tous les trous du fichier sont gardés. Si un trou apparaît deux fois,
//    le fichier contient plusieurs parcours : préciser alors loop.
export const COURSES = [
  { group: 'Le Golf National', url: NATIONAL, loop: "L'Albatros", label: "National · L'Albatros" },
  { group: 'Le Golf National', url: NATIONAL, loop: "L'Aigle", label: "National · L'Aigle" },
  { group: 'Le Golf National', url: NATIONAL, loop: "L'Oiselet", label: "National · L'Oiselet" },
  { group: 'Golf de Lésigny', url: LESIGNY, loop: 'Blanc', label: 'Lésigny · Blanc' },
  { group: 'Golf de Lésigny', url: LESIGNY, loop: 'Jaune', label: 'Lésigny · Jaune' },
  { group: 'Golf de Lésigny', url: LESIGNY, loop: 'Orange', label: 'Lésigny · Orange' },
  { group: 'Golf de Lésigny', url: './Courses/lesigny_Compact.geojson', loop: 'Rouge', label: 'Lésigny · Compact' },
  { group: 'Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Blanc', label: 'Disney · Blanc' },
  { group: 'Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Bleu', label: 'Disney · Bleu' },
  { group: 'Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Rouge', label: 'Disney · Rouge' },
  { group: 'Golf de Torcy', url: './Courses/Torcy.geojson', label: 'Torcy' },
  { group: 'Parc du Tremblay', url: './Courses/Parc_du_Tremblay.geojson', label: 'Parc du Tremblay (par 3)' },
  { group: 'St Andrews', url: STANDREWS, loop: 'Old', label: 'St Andrews · Old' },
  { group: 'St Andrews', url: STANDREWS, loop: 'New Course', label: 'St Andrews · New' },
  { group: 'St Andrews', url: STANDREWS, loop: 'Eden Course', label: 'St Andrews · Eden' },
  { group: 'St Andrews', url: STANDREWS, loop: 'Strathtyrum Course', label: 'St Andrews · Strathtyrum' },
  { group: 'St Andrews', url: STANDREWS, loop: 'Balgove Course', label: 'St Andrews · Balgove' },
  { group: 'Pebble Beach', url: PEBBLE, loop: '', label: 'Pebble Beach' },
  { group: 'Pebble Beach', url: PEBBLE, loop: 'The Hay', label: 'The Hay (par 3)' }
].map(c => ({ ...c, id: `${c.url}#${c.loop ?? '*'}` }));

// Retrouve le nom du parcours auquel appartient un tracé golf=hole
export function getLoopName(props, url) {
  const tag = props['golf:course:name'] || props['course:name'] || props['golf:hole:course'] || props['golf:course'];
  if (tag) return tag;
  const name = props.name || '';
  if (url === PEBBLE) return name ? 'The Hay' : '';
  return name.split(' - Trou')[0].trim();
}
