// Liste des parcours proposés. Un même fichier GeoJSON contient souvent plusieurs
// parcours : "loop" indique lequel garder (comparé au résultat de getLoopName).
const NATIONAL = './Courses/LeGolfNational.geojson';
const LESIGNY = './Courses/Lesigny.geojson';
const STANDREWS = './Courses/StAndrews.geojson';
const PEBBLE = './Courses/PebbleBeach.geojson';

// AJOUTER UN PARCOURS
// 1. Mettre le fichier dans le dossier Courses, par exemple MonGolf.geojson
// Les noms commencent par le pays : FR_ (France), US_ (États-Unis), SCO_ (Écosse)
// 2. Ajouter une ligne dans la liste ci-dessous (avec une virgule après la ligne précédente) :
//      { group: 'FR_Mon golf', url: './Courses/MonGolf.geojson', label: 'FR_Mon golf' }
//    Sans "loop", tous les trous du fichier sont gardés. Si un trou apparaît deux fois,
//    le fichier contient plusieurs parcours : préciser alors loop.
export const COURSES = [
  { group: 'FR_Le Golf National', url: NATIONAL, loop: "L'Albatros", label: "FR_National · L'Albatros" },
  { group: 'FR_Le Golf National', url: NATIONAL, loop: "L'Aigle", label: "FR_National · L'Aigle" },
  { group: 'FR_Le Golf National', url: NATIONAL, loop: "L'Oiselet", label: "FR_National · L'Oiselet" },
  { group: 'FR_Golf de Lésigny', url: LESIGNY, loop: 'Blanc', label: 'FR_Lésigny · Blanc' },
  { group: 'FR_Golf de Lésigny', url: LESIGNY, loop: 'Jaune', label: 'FR_Lésigny · Jaune' },
  { group: 'FR_Golf de Lésigny', url: LESIGNY, loop: 'Orange', label: 'FR_Lésigny · Orange' },
  { group: 'FR_Golf de Lésigny', url: './Courses/lesigny_Compact.geojson', loop: 'Rouge', label: 'FR_Lésigny · Compact' },
  { group: 'FR_Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Blanc', label: 'FR_Disney · Blanc' },
  { group: 'FR_Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Bleu', label: 'FR_Disney · Bleu' },
  { group: 'FR_Golf Disneyland', url: './Courses/Disney.geojson', loop: 'Rouge', label: 'FR_Disney · Rouge' },
  { group: 'FR_Golf de Torcy', url: './Courses/Torcy.geojson', label: 'FR_Torcy' },
  { group: 'FR_Parc du Tremblay', url: './Courses/Parc_du_Tremblay.geojson', label: 'FR_Parc du Tremblay (par 3)' },
  { group: 'FR_Golf de Chantilly', url: './Courses/FR_Chantilly.geojson', label: 'FR_Chantilly · Vineuil' },
  { group: 'FR_Golf de Fontainebleau', url: './Courses/FR_Fontainebleau.geojson', label: 'FR_Fontainebleau' },
  { group: 'FR_Les Bordes', url: './Courses/FR_Les_Bordes.geojson', label: 'FR_Les Bordes · Old' },
  { group: 'FR_Golf de Morfontaine', url: './Courses/FR_Morfontaine.geojson', loop: 'Grand Parcours', label: 'FR_Morfontaine · Grand' },
  { group: 'FR_Golf de Morfontaine', url: './Courses/FR_Morfontaine.geojson', loop: 'Vallière', label: 'FR_Morfontaine · Vallière' },
  { group: 'FR_Ozoir-la-Ferrière', url: './Courses/FR_Ozoir-la-Ferriere.geojson', loop: 'Château-Monthéty', label: 'FR_Ozoir · Château-Monthéty' },
  { group: 'FR_Ozoir-la-Ferrière', url: './Courses/FR_Ozoir-la-Ferriere.geojson', loop: 'Agneaux', label: 'FR_Ozoir · Agneaux' },
  { group: 'SCO_St Andrews', url: STANDREWS, loop: 'Old', label: 'SCO_St Andrews · Old' },
  { group: 'SCO_St Andrews', url: STANDREWS, loop: 'New Course', label: 'SCO_St Andrews · New' },
  { group: 'SCO_St Andrews', url: STANDREWS, loop: 'Eden Course', label: 'SCO_St Andrews · Eden' },
  { group: 'SCO_St Andrews', url: STANDREWS, loop: 'Strathtyrum Course', label: 'SCO_St Andrews · Strathtyrum' },
  { group: 'SCO_St Andrews', url: STANDREWS, loop: 'Balgove Course', label: 'SCO_St Andrews · Balgove' },
  { group: 'US_Augusta', url: './Courses/US_Augusta.geojson', loop: 'Augusta National', label: 'US_Augusta National' },
  { group: 'US_Augusta', url: './Courses/US_Augusta.geojson', loop: 'Par 3 Course', label: 'US_Augusta (par 3)' },
  { group: 'US_Cypress Point', url: './Courses/US_Cypress_Point.geojson', loop: 'Cypress Point', label: 'US_Cypress Point' },
  { group: 'US_Pebble Beach', url: PEBBLE, loop: '', label: 'US_Pebble Beach' },
  { group: 'US_Pebble Beach', url: PEBBLE, loop: 'The Hay', label: 'US_The Hay (par 3)' }
].map(c => ({ ...c, id: `${c.url}#${c.loop ?? '*'}` }));

// Retrouve le nom du parcours auquel appartient un tracé golf=hole
export function getLoopName(props, url) {
  const tag = props['golf:course:name'] || props['course:name'] || props['golf:hole:course'] || props['golf:course'];
  if (tag) return tag;
  const name = props.name || '';
  if (url === PEBBLE) return name ? 'The Hay' : '';
  return name.split(' - Trou')[0].trim();
}
