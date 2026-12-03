// Player names: shape rules, a uniqueness key and a profanity filter, shared by the game (browser) and the server.
// Loaded as a classic script in both: the browser gets `globalThis.PFNames`, Node gets `module.exports`.
(function (root) {
  'use strict';
  const MIN = 2, MAX = 16;
  // invisible / control / bidi characters never belong in a name
  const JUNK = new RegExp('[' + [[0x0, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x200b, 0x200f], [0x2028, 0x202f], [0x205f, 0x206f], [0x3164, 0x3164], [0xfeff, 0xfeff], [0xffa0, 0xffa0]].map(([a, b]) => '\\u' + a.toString(16).padStart(4, '0') + '-\\u' + b.toString(16).padStart(4, '0')).join('') + ']', 'g');
  const ALLOWED = /^[\p{L}\p{M}\p{N} ._\-']+$/u;

  // Display form: trimmed, inner spaces collapsed, invisible characters removed.
  function clean(s) {
    return String(s == null ? '' : s).normalize('NFC').replace(JUNK, '').replace(/\s+/g, ' ').trim();
  }

  // Latin letters that look like Cyrillic ones (and digits used as letters): «Зурaб» with a Latin «a» or
  // «3ураб» with a three must not count as a different name from «Зураб».
  const TO_CYR = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у', u: 'и', n: 'п', r: 'г', '3': 'з', '0': 'о', '6': 'б', '4': 'ч' };
  const CYR_RE = /[а-яё]/;
  // Uniqueness key: case, ё/е, accents, spaces and punctuation are ignored; a name written mostly in Cyrillic
  // has its Latin look-alikes folded into Cyrillic.
  function key(s) {
    let t = clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/ё/g, 'е').replace(/й/g, 'и');
    t = t.replace(/[\s._\-']/g, '');
    const cyr = (t.match(/[а-я]/g) || []).length, lat = (t.match(/[a-z]/g) || []).length;
    if (cyr && cyr >= lat) t = t.replace(/[a-z0-9]/g, (ch) => TO_CYR[ch] || ch);
    return t;
  }

  // ---- profanity ----
  // Two skeletons of the name are checked: a Cyrillic one (Latin look-alikes and digits folded into Cyrillic) and a
  // Latin one (Cyrillic transliterated, leet digits read as letters). Both have spaces/punctuation removed so
  // «х у й» or «f.u.c.k» do not slip through, and a copy with repeated letters squeezed catches «fuuuck».
  const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'i', є: 'e', ґ: 'g' };
  const LEET_LAT = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', '$': 's', '!': 'i', '|': 'l', '€': 'e', '¥': 'y' };
  const LEET_CYR = { '0': 'о', '3': 'з', '4': 'ч', '6': 'б', '@': 'а', 'a': 'а', 'b': 'в', 'c': 'с', 'e': 'е', 'k': 'к', 'm': 'м', 'h': 'н', 'o': 'о', 'p': 'р', 't': 'т', 'x': 'х', 'y': 'у', 'u': 'и', 'i': 'і', 'r': 'г', 'n': 'п' };
  const squeeze = (s) => s.replace(/(.)\1+/g, '$1');
  function skel(s) {
    const low = clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
    const cyr = low.replace(/[^\p{L}\p{N}@$!|€]/gu, '').replace(/./g, (ch) => LEET_CYR[ch] || ch).replace(/ё/g, 'е').replace(/[іi]/g, 'и');
    const lat = low.replace(/[^\p{L}\p{N}@$!|€¥]/gu, '').replace(/./g, (ch) => TR[ch] !== undefined ? TR[ch] : LEET_LAT[ch] || ch);
    const words = low.split(/[\s._\-']+/).filter(Boolean);
    return { cyr, lat, words };
  }
  // Strong roots: checked on the whole name with spaces removed, so splitting a word («х у й», «f u c k») does not help.
  const RU = [
    /ху[йяеёию]/, /пизд/, /пезд/, /бляд/, /блят/, /^бля/, /бля$/, /ебан/, /ебат/, /([^ш]|^)ебал/, /еблан/, /ебло/, /ебуч/, /([^л]|^)ебн[уи]/,
    /([^л]|^)еб[ауеиоы]?ть/, /заеб/, /наеб/, /выеб/, /уеб[аоиу]/, /отъеб/, /съеб/, /разъеб/, /долбо[её]б/, /[её]баный/,
    /мудак/, /мудил/, /пидор/, /пидар/, /пидр/, /педераст/, /гандон/, /гондон/, /залуп/, /шлюх/, /шалав/, /дроч/, /ублюд/, /курв/,
    /нахер/, /нахуй/, /похуй/, /отсос/, /минет/, /ниггер/, /гитлер/, /зигхай/, /порн/,
  ];
  // Weaker words: checked word by word, so «Артур Одинцов» is not read as «…урод…»
  const RU_W = [
    /^сук[аиу]/, /сучк/, /сучар/, /мраз[ьи]/, /манд[аоуеы]$/, /^хер/, /похер/, /жоп[аоуеы]/, /говн/, /срак/, /засран/, /пердун/, /дерьм/, /^чмо(?![кт])/, /чмош/,
    /^даун/, /дебил/, /идиот/, /кретин/, /дегенерат/, /^урод/, /нацист/, /фашист/, /хохол/, /хачик/, /^жид(?!к)/, /чурк/, /негрил/, /секс/, /трах/, /^соси/, /сосат/,
    /^анал/, /^член/, /вагин/, /пенис/, /сиськ/, /^шлюш/, /^педик/,
    /админ/, /модератор/, /владелец/, /поддержк/,
  ];
  // Latin strong roots: English, Spanish, Portuguese, Italian, French, German, Polish, transliterated Russian mat
  const LAT = [
    /fu+c?k/, /fuk/, /fck/, /phuk/, /motherf/, /shit/, /bitch/, /biatch/, /cunt/, /pussy/, /whore/, /nigg/, /faggot/, /retard/, /rapist/, /hitler/, /porn/,
    /asshole/, /ashole/, /arsehole/, /blowjob/, /handjob/, /dildo/, /killyourself/, /siegheil/, /1488/,
    /hijueputa/, /hijoput/, /gilipoll/, /pendej/, /maricon/, /vaffanc/, /hurensohn/, /arschloch/, /wichser/, /pierdol/, /spierdal/,
    /khuy/, /xyu/, /xuy/, /pizd/, /pezd/, /blyat/, /bljad/, /blyad/, /pidor/, /pidar/, /mudak/, /gandon/, /gondon/, /zalup/, /nahui/, /nahuy/, /nahuj/, /dolboeb/, /zaebal/, /yeban/, /eban/, /ebat/,
  ];
  const LAT_W = [
    /dick(?!ens)/, /cock/, /slut/, /^fag/, /negro/, /^rape/, /nazi/, /^sex/, /sexy/, /xxx/, /penis/, /vagina/, /boob/, /^tits/, /titty/, /bastard/, /wank/, /twat/, /jerkoff/, /cumshot/, /^kys$/, /suicide/, /terror/, /^isis$/, /^kkk$/, /^heil/, /^88$/,
    /^puta/, /^puto/, /mierd/, /cabron/, /^polla/, /joder/, /follar/, /verga/, /marica/, /zorra/, /chinga/, /culero/, /^cono$/, /caralh/, /^porra/, /buceta/, /viado/, /^merda/,
    /cazzo/, /stronz/, /troia/, /puttan/, /minchi/, /merde/, /putain/, /connard/, /salope/, /encule/, /scheis/, /scheiss/, /fotze/, /kurw/, /jebac/, /^chuj/,
    /^huy/, /^hui$/, /^hue[sv]/, /blya/, /^suka$/, /^cyka/, /^ebal/, /^shluh/, /^hyu/,
    /admin/, /moderator/, /support/, /official/,
  ];
  // Real words and names that contain a blocked root (checked against each word of the name)
  const OK = new Set(['скипидар', 'сукно', 'сукин', 'хлеб', 'лебедь', 'психуй', 'рубля', 'страхуй', 'застрахуй', 'хуан', 'хуанита', 'херсон', 'херес', 'херувим', 'хохлома', 'мандарин', 'мандат', 'команда', 'командир', 'гандбол', 'потребитель', 'ребята', 'ребёнок', 'ребенок', 'хуанито',
    'sussex', 'essex', 'middlesex', 'dickens', 'cocktail', 'scunthorpe', 'shitake', 'shiitake', 'therapist', 'grape', 'drape', 'rapeseed', 'pussycat', 'computadora', 'disputa', 'reputa', 'dispute', 'compute', 'computer', 'deputat', 'депутат', 'класс', 'классно', 'bassist', 'sukarno', 'kalashnikov', 'hitchcock', 'peacock', 'hancock', 'babcock', 'mascot', 'snigger', 'concha', 'cono', 'cumin', 'cumbia', 'cucumber', 'circumference']);
  function profane(s) {
    const { cyr, lat, words } = skel(s);
    if (!cyr && !lat) return false;
    // whole-name exceptions: every word is a known innocent word
    if (words.length && words.every((w) => OK.has(w) || OK.has(w.replace(/./g, (ch) => TR[ch] !== undefined ? TR[ch] : ch)))) return false;
    const test = (re, str) => re.test(str) || re.test(squeeze(str));
    for (const re of RU) if (test(re, cyr)) return true;
    for (const re of LAT) if (test(re, lat)) return true;
    for (const w of words) {
      if (OK.has(w)) continue;
      const wc = w.replace(/[^\p{L}\p{N}]/gu, '').replace(/[іi]/g, 'и');
      const wl = w.replace(/./g, (ch) => TR[ch] !== undefined ? TR[ch] : LEET_LAT[ch] || ch).replace(/[^a-z0-9]/g, '');
      if (OK.has(wl)) continue;
      for (const re of RU_W) if (test(re, wc)) return true;
      for (const re of LAT_W) if (test(re, wl)) return true;
    }
    return false;
  }

  // Names nobody can take by typing them (the owner holds «Зураб» with a key)
  const RESERVED = ['зураб', 'zurab', 'zurabi', 'зураби', 'padelfuego', 'падельфуего', 'fuego', 'фуего', 'system', 'система', 'бот', 'bot', 'игрок', 'player', 'хост', 'host', 'гость', 'guest', 'claude', 'anthropic', 'пушка'];
  const OWNER_NAME = 'Зураб';
  const reservedKey = new Set(RESERVED.map(key));
  const isReserved = (s) => reservedKey.has(key(s));

  // Returns null when the name is fine, or an error code: 'short' | 'long' | 'chars' | 'letters' | 'bad' | 'reserved'
  function check(s) {
    const n = clean(s);
    if ([...n].length < MIN) return 'short';
    if ([...n].length > MAX) return 'long';
    if (!ALLOWED.test(n)) return 'chars';
    if ((n.match(/\p{L}/gu) || []).length < 2) return 'letters';
    // one alphabet per name (plus digits): mixed scripts are how look-alike impostors are made
    const scripts = new Set();
    for (const ch of n) {
      if (/[a-z]/i.test(ch)) scripts.add('lat');
      else if (/[Ѐ-ӿ]/.test(ch)) scripts.add('cyr');
      else if (/\p{L}/u.test(ch)) scripts.add('other');
    }
    if (scripts.has('lat') && scripts.has('cyr')) return 'chars';
    if (profane(n)) return 'bad';
    if (isReserved(n)) return 'reserved';
    return null;
  }
  const MESSAGES = {
    short: 'Минимум 2 символа', long: 'Максимум 16 символов', chars: 'Только буквы одного алфавита, цифры, пробел, точка, дефис, апостроф, подчёркивание',
    letters: 'Нужно хотя бы 2 буквы', bad: 'Такое имя нельзя — выбери приличное', reserved: 'Это имя зарезервировано', taken: 'Имя уже занято — придумай другое',
    owner: 'Это имя владельца игры. Введи ключ владельца', badkey: 'Неверный ключ владельца', offline: 'Нет связи с сервером', rate: 'Слишком часто — подожди минуту',
  };

  const api = { MIN, MAX, clean, key, check, profane, isReserved, OWNER_NAME, MESSAGES, ownerKey: key(OWNER_NAME) };
  root.PFNames = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
