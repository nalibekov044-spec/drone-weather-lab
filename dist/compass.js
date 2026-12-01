// 0.97: small helpers shared by the scene and the panels.

// Eight compass points for a meteorological direction (where the wind comes from).
const POINTS = {
  ru: ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'],
  en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  es: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']
};
export function compassPoint(degrees, language = 'ru') {
  const list = POINTS[language] || POINTS.en;
  const d = ((Number(degrees) % 360) + 360) % 360;
  return list[Math.round(d / 45) % 8];
}

// "wind from the north-west" in each language, for the scene caption.
export function windFromText(speedText, degrees, language = 'ru') {
  const point = compassPoint(degrees, language);
  if (language === 'en') return `Wind ${speedText} from ${point}`;
  if (language === 'es') return `Viento ${speedText} del ${point}`;
  return `Ветер ${speedText} с ${point}`;
}

// Words of a search query, each with its synonyms. A control matches when every word (or one of its synonyms)
// is found in its text.
const SYNONYMS = [
  ['аккум', 'акб', 'батар', 'battery', 'pack', 'lipo', 'батарея'],
  ['пропеллер', 'винт', 'prop', 'лопаст'],
  ['обороты', 'rpm', 'об/мин'],
  ['вес', 'масс', 'mass', 'weight', 'кг'],
  ['ветер', 'ветр', 'wind', 'порыв', 'gust'],
  ['темп', 'температур', 'мороз', 'холод', 'temperature', 'cold'],
  ['высот', 'altitude', 'height', 'гор'],
  ['мотор', 'двигател', 'motor', 'kv'],
  ['давлен', 'pressure', 'гпа', 'hpa'],
  ['дожд', 'rain', 'осадк'],
  ['напряж', 'вольт', 'voltage', 'банк', 'cells'],
  ['ёмкост', 'емкост', 'capacity', 'мач', 'mah']
];
export function searchMatches(text, query) {
  const haystack = String(text || '').toLocaleLowerCase();
  const words = String(query || '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return words.every(word => {
    if (haystack.includes(word)) return true;
    if (word.length < 3) return false;
    const group = SYNONYMS.find(g => g.some(s => word.startsWith(s) || s.startsWith(word)));
    return !!group && group.some(s => haystack.includes(s));
  });
}
