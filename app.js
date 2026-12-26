/* ============================================================================
   LOS DARTOS – HAUPT-APP & CLOUD-SYNC (app.js)
   Schritt 1: Modularer Aufbau + Smarter Ladebildschirm mit Schreibsperre
              + Ausgelagerte Foto-Speicherung gegen das 1-MB-Firebase-Limit
   Schritt 2: Persönlicher 4-stelliger PIN-Login & Profilschutz im Kader
   Schritt 3: Offizielles Ankündigungsfenster (Home) + Pro Ultimate Darts Cards
   Schritt 4: Kasse – Getränke-Monatsabrechnung mit 24er-Kisten-Umrechnung
   Schritt 5: OneSignal Web-Push Integration (SDK v16 + Spieler-Tags + Netlify Function)
   Schritt 6: Vergangene Spiele einklappbar + Direkte Abstimmung/Details auf Home
   Schritt 7: Komplettes Pokal-System im Spielplan & Tabellen-Tab
   Schritt 8: Offizielle Ankündigungen im Benachrichtigungs-Center & Glocken-Badge
   Schritt 9: Nur 1 nächstes Spiel auf Home + Box "Anstehende Termine"
              inkl. Benachrichtigungen & Mehrfach-/Serien-Generator
   Schritt 10: Gegner- & Spielort-Infos (Spielstätte, Maps-Link, Kapitäne, HHEDL-Link)
   Schritt 11: Kasse – Trinkgeld-Reiter (ausgenommen von Monatsabrechnung),
               "Hat angeschrieben" + Erinnerung, Anlass-Auswahl & Gäste einzeln/zusammen
   Schritt 12: Zwei getrennte Monats- & Druckabrechnungen (TSV-Abrechnung à 25 € / Kiste
               & 2 € / Restflasche vs. Team-Kasse inkl. Trinkgeld, Gesamtumsatz & Überschuss)
   Schritt 13: Geburtstagseintrag bei jedem Spieler + automatische Geburtstags-Push-Erinnerung
   Schritt 14: Speicherschutz gegen veraltete Firestore-Snapshots bei frischen Änderungen
   Schritt 15: TSV-Korrekturfunktion, digitale Münz-/Scheinkasse mit Gegenrechnung
               & eigener Reiter für 15 € Steckgeldpauschale je Gegner
   Schritt 16: Monat löschen (mit Bestätigung & Kassen-PIN) + Testmonat-Generator
   Schritt 17: Zuverlässiger Cloud-Save mit Retry & Pinnwand-Merge gegen Datenverlust
   ============================================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  collection,
  setDoc,
  deleteDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { createTurnierModule } from "./turnier.js";

const STORAGE_KEY = 'los_dartos_club_app_v9';
const MEDIA_STORAGE_KEY = 'los_dartos_media_cache_v1';
const USER_STORAGE_KEY = 'los_dartos_current_user_v9';
const USER_AUTH_KEY = 'los_dartos_user_auth_v10';
const SEEN_ANN_KEY = 'los_dartos_seen_announcement_v1';
const DEFAULT_SYNC_URL = 'https://raw.githubusercontent.com/tschierstedt/los-dartos-sync/main/data.json';
const FIREBASE_APP_ID = 'los-dartos-app';
const ONESIGNAL_APP_ID = 'c543a4c6-6818-4c5a-9fec-b5b32f632479';
const PUSH_ENDPOINT_URL = 'https://netlify-2m1i.netlify.app/.netlify/functions/send-push';
const TSV_CRATE_PRICE = 25.00;
const TSV_LOOSE_BOTTLE_PRICE = 2.00;
const STECK_GELD_FEE = 15.00;

const COIN_DENOMINATIONS = [
  { key: 'c200', label: '2 €', value: 2.00 },
  { key: 'c100', label: '1 €', value: 1.00 },
  { key: 'c050', label: '50 ct', value: 0.50 },
  { key: 'c020', label: '20 ct', value: 0.20 },
  { key: 'c010', label: '10 ct', value: 0.10 },
  { key: 'c005', label: '5 ct', value: 0.05 },
  { key: 'c002', label: '2 ct', value: 0.02 },
  { key: 'c001', label: '1 ct', value: 0.01 }
];

const BILL_DENOMINATIONS = [
  { key: 'b5', label: '5 €', value: 5.00 },
  { key: 'b10', label: '10 €', value: 10.00 },
  { key: 'b20', label: '20 €', value: 20.00 },
  { key: 'b50', label: '50 €', value: 50.00 },
  { key: 'b100', label: '100 €', value: 100.00 }
];

const firebaseConfig = {
  apiKey: "AIzaSyAdaxmEL9TudtNkjqjEYDhuIMYHeJgp73M",
  authDomain: "los-dartos-app.firebaseapp.com",
  projectId: "los-dartos-app",
  storageBucket: "los-dartos-app.firebasestorage.app",
  messagingSenderId: "933251807766",
  appId: "1:933251807766:web:c2e8b517db945935089337"
};

const DEFAULT_HOME_VENUE = {
  venue: 'Clubheim Am Rosengarten (TSV Sparrieshoop)',
  address: 'Am Rosengarten, 25365 Klein Offenseth-Sparrieshoop',
  captains: 'Stephan Rollauer (Kapitän) · Marcus Haupthoff (Co-Kapitän)',
  mapsUrl: '',
  hhedlUrl: ''
};

const CARD_THEMES = [
  { key: 'club', label: 'Smaragd', dot: 'linear-gradient(135deg, #22c55e, #facc15)' },
  { key: 'gold', label: 'Icon Gold', dot: 'linear-gradient(135deg, #fde047, #a16207)' },
  { key: 'fire', label: 'Feuerrot', dot: 'linear-gradient(135deg, #ef4444, #f97316)' },
  { key: 'ice', label: 'Eisblau', dot: 'linear-gradient(135deg, #38bdf8, #0284c7)' },
  { key: 'toxic', label: 'Toxic', dot: 'linear-gradient(135deg, #a3e635, #15803d)' },
  { key: 'carbon', label: 'Carbon', dot: 'linear-gradient(135deg, #e2e8f0, #334155)' }
];

function makeDefaultPlayer(id, name, extra = {}) {
  return {
    id,
    name,
    nickname: '',
    role: 'Spieler',
    birthday: '',
    isEdel: false,
    isAdmin: false,
    photo: '',
    pin: '',
    cardTheme: 'club',
    darts: '',
    favDouble: '',
    favCheckout: '',
    highFinish: '',
    count180: '',
    since: '',
    walkOn: '',
    motto: '',
    favDrink: '',
    ...extra
  };
}

const DEFAULT_PLAYERS = [
  makeDefaultPlayer('p-1', 'André Mann'),
  makeDefaultPlayer('p-2', 'Daniel Aurich'),
  makeDefaultPlayer('p-3', 'Fabian Fubel'),
  makeDefaultPlayer('p-4', 'Alexander Maaß'),
  makeDefaultPlayer('p-5', 'Lars Grandlich'),
  makeDefaultPlayer('p-6', 'Marc Eilers'),
  makeDefaultPlayer('p-7', 'Henrik Von Holten'),
  makeDefaultPlayer('p-8', 'Florian Raabe'),
  makeDefaultPlayer('p-9', 'Marcus Haupthoff', { nickname: 'Co-Kapitän', role: 'Co-Kapitän' }),
  makeDefaultPlayer('p-10', 'Tino Schierstedt', { nickname: 'Admin', role: 'Admin', isEdel: false, isAdmin: true, cardTheme: 'gold' }),
  makeDefaultPlayer('p-11', 'Stephan Rollauer', { nickname: 'Kapitän', role: 'Kapitän' }),
  makeDefaultPlayer('p-12', 'Gösta Behrens'),
  makeDefaultPlayer('p-13', 'Malte Jürgensen'),
  makeDefaultPlayer('p-14', 'Dominik Stalter-Cornely'),
  makeDefaultPlayer('p-15', 'Patrick Baumann')
];

const DEFAULT_DRINKS = [
  { id: 'd-krombacher', name: 'Krombacher 0,33l', category: 'Biere', price: 2.00, crateSize: 24 },
  { id: 'd-krombacher-af', name: 'Krombacher Alkoholfrei 0,33l', category: 'Biere', price: 2.00, crateSize: 24 },
  { id: 'd-astra-urtyp', name: 'Astra Urtyp 0,33l', category: 'Biere', price: 2.00, crateSize: 24 },
  { id: 'd-astra-rotlicht', name: 'Astra Rotlicht 0,33l', category: 'Biere', price: 2.00, crateSize: 24 },
  { id: 'd-astra-rakete', name: 'Astra Rakete 0,33l', category: 'Biere', price: 2.00, crateSize: 24 },
  { id: 'd-weizen', name: 'Hefeweizen 0,5l', category: 'Biere', price: 3.50, crateSize: 0 },
  { id: 'd-colakorn', name: 'Cola-Korn', category: 'Longdrinks', price: 3.50, crateSize: 0 },
  { id: 'd-bacardi', name: 'Cola-Bacardi', category: 'Longdrinks', price: 4.00, crateSize: 0 },
  { id: 'd-havana', name: 'Cola-Havana', category: 'Longdrinks', price: 4.00, crateSize: 0 },
  { id: 'd-jaeger', name: 'Jägermeister', category: 'Shots', price: 2.00, crateSize: 0 },
  { id: 'd-ouzo', name: 'Ouzo', category: 'Shots', price: 2.00, crateSize: 0 },
  { id: 'd-oldesloer', name: 'Oldesloer Korn / Weizen', category: 'Shots', price: 2.00, crateSize: 0 },
  { id: 'd-mexikaner', name: 'Mexikaner (alkoholfrei)', category: 'Shots', price: 2.00, crateSize: 0 },
  { id: 'd-lakritz', name: 'Lakritzlikör', category: 'Shots', price: 2.00, crateSize: 0 },
  { id: 'd-softdrinks', name: 'Cola / Fanta / Sprite / Wasser', category: 'Alkoholfrei', price: 2.00, crateSize: 0 }
];

const GUEST_TEAMS_3A = [
  'Casa Lions', 'Portugal DC', 'Burning Darts', 'Vikings', "Havanna's",
  'Projekt Chaos', 'Die Unvergesslichen', 'Uetersener Hafensänger',
  'Rising Fights', 'Die Dart Deppen', 'Uetersener Jungs',
  "Nicole's Dragons", 'Die Giftzwerge', 'Dart Fighter'
];

const KASSE_OCCASION_OPTIONS = [
  'Ligaspiel',
  'Training',
  'EDEL-Spiel',
  'Pokalspiel',
  'Vereinsabend'
];

/* ============================================================================
   HILFSFUNKTIONEN
   ============================================================================ */
function offsetISO(days = 0) {
  const d = new Date(Date.now() + days * 86400000);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function addDaysISO(isoDate, days = 0) {
  const base = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
    ? new Date(`${isoDate}T12:00:00`)
    : new Date(`${offsetISO(0)}T12:00:00`);
  const d = new Date(base.getTime() + days * 86400000);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function addMonthsISO(isoDate, monthsToAdd = 1) {
  const parts = String(isoDate || offsetISO(0)).split('-').map(n => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return offsetISO(0);
  const year = parts[0];
  const monthIdx = parts[1] - 1 + monthsToAdd;
  const day = parts[2];
  const targetYear = year + Math.floor(monthIdx / 12);
  const targetMonth = ((monthIdx % 12) + 12) % 12;
  const maxDayInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const safeDay = Math.min(day, maxDayInMonth);
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function fmtDate(iso) {
  if (!iso || iso.length < 10) return iso || '';
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

function parseBirthdayMonthDay(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { month: m, day: d };
  }

  const deMatch = s.match(/^(\d{1,2})\.(\d{1,2})\.?(?:\d{2,4})?$/);
  if (deMatch) {
    const d = parseInt(deMatch[1], 10);
    const m = parseInt(deMatch[2], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { month: m, day: d };
  }

  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (slashMatch) {
    const d = parseInt(slashMatch[1], 10);
    const m = parseInt(slashMatch[2], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return { month: m, day: d };
  }

  return null;
}

function formatBirthdayDisplay(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const parsed = parseBirthdayMonthDay(s);
  if (!parsed) return s;
  const dd = String(parsed.day).padStart(2, '0');
  const mm = String(parsed.month).padStart(2, '0');
  const yr = s.match(/^(\d{4})-\d{1,2}-\d{1,2}$/)?.[1] || s.match(/^\d{1,2}\.\d{1,2}\.(\d{4})$/)?.[1] || '';
  return yr ? `${dd}.${mm}.${yr}` : `${dd}.${mm}.`;
}

function getDaysUntilBirthday(rawBirthday) {
  const parsed = parseBirthdayMonthDay(rawBirthday);
  if (!parsed) return null;

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let nextBday = new Date(now.getFullYear(), parsed.month - 1, parsed.day);
  if (nextBday < startToday) {
    nextBday = new Date(now.getFullYear() + 1, parsed.month - 1, parsed.day);
  }
  return Math.round((nextBday - startToday) / 86400000);
}

function getUpcomingBirthdays(maxDaysAhead = 14) {
  return (appState.players || [])
    .map(p => ({ player: p, daysUntil: getDaysUntilBirthday(p.birthday) }))
    .filter(item => typeof item.daysUntil === 'number' && item.daysUntil >= 0 && item.daysUntil <= maxDaysAhead)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}

function fmtMonthLabel(ym) {
  if (!ym || ym.length < 7) return ym || '';
  const months = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
  ];
  const mIdx = parseInt(ym.slice(5, 7), 10) - 1;
  const year = ym.slice(0, 4);
  if (mIdx < 0 || mIdx > 11) return ym;
  return `${months[mIdx]} ${year}`;
}

function nowTimeLabel() {
  const now = new Date();
  return `${fmtDate(offsetISO(0))} · ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} Uhr`;
}

function formatEuro(val) {
  return Number(val || 0).toFixed(2).replace('.', ',') + ' €';
}

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/);
  if (!parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2500);
}

function openModal(html) {
  const bd = document.getElementById('modalBackdrop');
  const ct = document.getElementById('modalContent');
  ct.innerHTML = html;
  ct.scrollTop = 0;
  bd.classList.add('is-open');
}

function closeModal(force = false) {
  if (!force && !ui.currentUser) return;
  document.getElementById('modalBackdrop').classList.remove('is-open');
}

function isValidFourDigitPin(pin) {
  return /^\d{4}$/.test(String(pin || '').trim());
}

function getSeenAnnouncementId() {
  try {
    return localStorage.getItem(SEEN_ANN_KEY) || '';
  } catch (e) {
    return '';
  }
}

function markAnnouncementRead(annId) {
  if (!annId) return;
  try {
    localStorage.setItem(SEEN_ANN_KEY, annId);
  } catch (e) {}
  renderHome();
  updateHeaderNotifDot();
  showToast('Als gelesen markiert ✓');
}

function getDrinkCrateSize(drink) {
  if (!drink) return 0;
  if (typeof drink.crateSize === 'number') return drink.crateSize;
  const n = String(drink.name || '').toLowerCase();
  if (n.includes('krombacher') || n.includes('astra')) return 24;
  return 0;
}

function formatCrateBreakdown(qty, crateSize = 24) {
  const n = Math.max(0, Number(qty || 0));
  if (!crateSize || crateSize <= 0) return `${n} Stk.`;
  const crates = Math.floor(n / crateSize);
  const rest = n % crateSize;
  if (crates > 0 && rest > 0) {
    return `${crates} ${crates === 1 ? 'Kiste' : 'Kisten'} + ${rest} Fl.`;
  }
  if (crates > 0 && rest === 0) {
    return `${crates} ${crates === 1 ? 'Kiste' : 'Kisten'}`;
  }
  return `0 Kisten + ${rest} Fl.`;
}

function isPastEvent(ev) {
  if (!ev) return false;
  const hasScore = Boolean(String(ev.score || '').trim());
  const today = offsetISO(0);
  if (ev.dateEnd) {
    return hasScore || ev.dateEnd < today;
  }
  const isBeforeToday = Boolean(ev.date && ev.date < today);
  return hasScore || isBeforeToday;
}

function isPastAppointment(apt) {
  if (!apt || !apt.date) return false;
  return apt.date < offsetISO(0);
}

function formatEventDateLabel(ev) {
  if (!ev) return '';
  const startStr = fmtDate(ev.date);
  if (ev.dateEnd && ev.dateEnd !== ev.date) {
    return `${startStr} – ${fmtDate(ev.dateEnd)}`;
  }
  return `${startStr} · ${ev.time || '19:30'}`;
}

function evaluatePokalOutcome(ev) {
  const raw = String(ev?.score || '').trim();
  if (!raw) return { status: 'open', label: 'Offen', badgeClass: 'badge-gold' };
  const m = raw.match(/(\d+)\s*[:\-]\s*(\d+)/);
  if (!m) return { status: 'played', label: raw, badgeClass: 'badge-muted' };
  const left = parseInt(m[1], 10);
  const right = parseInt(m[2], 10);
  const our = ev.isHome ? left : right;
  const opp = ev.isHome ? right : left;
  if (our > opp) return { status: 'win', label: `✓ Weiter (${raw})`, badgeClass: 'badge-green' };
  if (our < opp) return { status: 'loss', label: `✕ Raus (${raw})`, badgeClass: 'badge-red' };
  return { status: 'draw', label: raw, badgeClass: 'badge-muted' };
}

function normalizeTeamKey(name) {
  return String(name || '').trim().toLowerCase();
}

function getTeamDirectoryEntry(opponentName) {
  const dir = appState.teamDirectory || {};
  if (dir[opponentName]) return dir[opponentName];
  const targetKey = normalizeTeamKey(opponentName);
  const matchedKey = Object.keys(dir).find(k => normalizeTeamKey(k) === targetKey);
  return matchedKey ? dir[matchedKey] : null;
}

function getMatchLocationInfo(ev) {
  if (!ev) return { venue: '', address: '', captains: '', hhedlUrl: '', mapsUrl: '' };
  const base = ev.isHome
    ? { ...DEFAULT_HOME_VENUE, ...(appState.homeVenue || {}) }
    : { venue: '', address: '', captains: '', mapsUrl: '', hhedlUrl: '', ...(getTeamDirectoryEntry(ev.opponent) || {}) };

  const venue = String(ev.venue || base.venue || '').trim();
  const address = String(ev.address || base.address || '').trim();
  const captains = String(ev.captains || base.captains || '').trim();
  const hhedlUrl = String(ev.hhedlUrl || base.hhedlUrl || '').trim();
  const directMapsUrl = String(ev.mapsUrl || base.mapsUrl || '').trim();
  const queryText = [venue, address].filter(Boolean).join(', ');
  const mapsUrl = directMapsUrl || (queryText
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`
    : '');

  return { venue, address, captains, hhedlUrl, mapsUrl };
}

/* ============================================================================
   LADEBILDSCHIRM-STEUERUNG
   ============================================================================ */
function setLoadingStatus(msg) {
  const el = document.getElementById('loadingStatusText');
  if (el) el.textContent = msg;
}

function hideLoadingOverlay() {
  const overlay = document.getElementById('appLoadingOverlay');
  if (overlay && !overlay.classList.contains('is-hidden')) {
    overlay.classList.add('is-hidden');
  }
}

/* ============================================================================
   STATE & SEPARATER MEDIEN-CACHE (FÜR FOTOS)
   ============================================================================ */
let mediaCache = {};
try {
  const savedMedia = localStorage.getItem(MEDIA_STORAGE_KEY);
  if (savedMedia) mediaCache = JSON.parse(savedMedia) || {};
} catch (e) {
  mediaCache = {};
}

function saveMediaCacheLocal() {
  try {
    localStorage.setItem(MEDIA_STORAGE_KEY, JSON.stringify(mediaCache));
  } catch (e) {}
}

function getPlayerPhotoSrc(player) {
  if (!player) return '';
  const key = 'player_' + player.id;
  if (mediaCache[key]) return mediaCache[key];
  if (player.photo && String(player.photo).startsWith('data:')) return player.photo;
  return '';
}

function getAboutPhotoSrc(entry) {
  if (!entry) return '';
  if (typeof entry === 'string' && entry.startsWith('data:')) return entry;
  return mediaCache[entry] || '';
}

function createDefaultState() {
  return {
    schemaVersion: 21,
    cleanedPlaceholdersV1: true,
    homeCardOrder: ['games', 'appointments', 'pinboard', 'about'],
    homeVenue: { ...DEFAULT_HOME_VENUE },
    teamDirectory: {},
    announcement: {
      active: false,
      id: '',
      title: '',
      text: '',
      level: 'info',
      author: '',
      updatedAt: ''
    },
    pokalMeta: {
      competitionName: 'HHEDL Pokal',
      note: 'Pokalspiele finden in der jeweiligen Pokalwoche bzw. nach Absprache im Clubheim oder beim Gegner statt.'
    },
    players: JSON.parse(JSON.stringify(DEFAULT_PLAYERS)),
    aboutUs: {
      text: 'Willkommen bei Los Dartos – der Dartsparte des TSV Sparrieshoop! Wir treten in der HHEDL (Staffel 3A), im Pokal sowie in der EDEL an. Training und Heimspiele finden in unserem Clubheim Am Rosengarten statt. Neue Gesichter und Gastspieler sind jederzeit herzlich willkommen!',
      photos: []
    },
    events: [],
    appointments: [],
    pinboard: [],
    tableHhedl: [],
    tableEdel: [],
    tournament: null,
    tourneyHistory: [],
    kasse: {
      pin: '1896',
      date: offsetISO(0),
      type: 'Ligaspiel',
      guestTeam: 'Casa Lions',
      guestPayMode: 'separate',
      addedKrombacherAfV1: true,
      drinks: JSON.parse(JSON.stringify(DEFAULT_DRINKS)),
      attendees: [],
      history: [],
      tsvAdjustments: {},
      cashBox: {
        coins: {},
        bills: {}
      },
      steckgeld: {}
    },
    syncConfig: {
      url: DEFAULT_SYNC_URL,
      lastSync: null
    },
    notifConfig: {
      enabled: true,
      announcements: true,
      appointments: true,
      birthdays: true,
      pinboard: true,
      votes: true,
      reminderEnabled: true,
      reminderDays: 7,
      lastReminderDate: '',
      lastBirthdayPushDate: ''
    }
  };
}

function cleanupLegacyPlaceholders(st) {
  if (!st || typeof st !== 'object') return false;
  let changed = false;

  if (Array.isArray(st.events)) {
    const beforeLen = st.events.length;
    st.events = st.events.filter(ev => {
      if (!ev) return false;
      const idStr = String(ev.id || '').toLowerCase();
      const oppStr = String(ev.opponent || '').toLowerCase();
      const isDemoFlag = Boolean(ev.isDemo) || idStr.includes('demo') || idStr.startsWith('ev-init');
      const isEdelPlaceholder = ev.league === 'edel' && (
        isDemoFlag ||
        oppStr.includes('platzhalter') ||
        oppStr.includes('edel-gegner') ||
        oppStr.includes('edel gegner') ||
        oppStr.includes('demo')
      );
      return !isEdelPlaceholder && !isDemoFlag;
    });
    if (st.events.length !== beforeLen) changed = true;
  }

  if (Array.isArray(st.pinboard)) {
    const beforePinLen = st.pinboard.length;
    st.pinboard = st.pinboard.filter(post => {
      if (!post) return false;
      const idStr = String(post.id || '').toLowerCase();
      const authorStr = String(post.author || '').toLowerCase();
      const isLegacyDemoId = idStr.includes('demo') || idStr.startsWith('pin-init') || idStr.startsWith('pb-init');
      const isLegacyStephanPost = authorStr.includes('stephan') && !post.userCreated;
      return !isLegacyDemoId && !isLegacyStephanPost;
    });
    if (st.pinboard.length !== beforePinLen) changed = true;
  }

  if (!st.cleanedPlaceholdersV1) {
    st.cleanedPlaceholdersV1 = true;
    changed = true;
  }
  return changed;
}

function ensureStateIntegrity(st) {
  const def = createDefaultState();
  if (!st || typeof st !== 'object') return def;
  if (!Array.isArray(st.players) || !st.players.length) st.players = def.players;

  const stringFields = ['nickname', 'role', 'birthday', 'pin', 'cardTheme', 'darts', 'favDouble', 'favCheckout', 'highFinish', 'count180', 'since', 'walkOn', 'motto', 'favDrink'];
  const validThemes = new Set(CARD_THEMES.map(t => t.key));

  st.players.forEach(p => {
    if (p.name === 'Tino Schierstedt') p.isAdmin = true;
    stringFields.forEach(f => {
      if (typeof p[f] !== 'string') p[f] = p[f] != null ? String(p[f]) : '';
    });
    if (!p.role) p.role = p.isAdmin ? 'Admin' : 'Spieler';
    if (!validThemes.has(p.cardTheme)) p.cardTheme = 'club';
  });

  if (!st.homeVenue || typeof st.homeVenue !== 'object') {
    st.homeVenue = { ...DEFAULT_HOME_VENUE };
  }
  if (!st.teamDirectory || typeof st.teamDirectory !== 'object') {
    st.teamDirectory = {};
  }
  if (!st.announcement || typeof st.announcement !== 'object') {
    st.announcement = def.announcement;
  }
  if (!st.pokalMeta || typeof st.pokalMeta !== 'object') {
    st.pokalMeta = def.pokalMeta;
  }
  if (!Array.isArray(st.homeCardOrder) || st.homeCardOrder.length < 3) {
    st.homeCardOrder = def.homeCardOrder;
  } else if (!st.homeCardOrder.includes('appointments')) {
    const gamesIdx = st.homeCardOrder.indexOf('games');
    if (gamesIdx >= 0) st.homeCardOrder.splice(gamesIdx + 1, 0, 'appointments');
    else st.homeCardOrder.unshift('appointments');
  }
  if (!st.aboutUs) st.aboutUs = def.aboutUs;
  if (!Array.isArray(st.aboutUs.photos)) st.aboutUs.photos = [];
  if (!Array.isArray(st.events)) st.events = [];
  if (!Array.isArray(st.appointments)) st.appointments = [];
  if (!Array.isArray(st.pinboard)) st.pinboard = [];
  if (!Array.isArray(st.tableHhedl)) st.tableHhedl = [];
  if (!Array.isArray(st.tableEdel)) st.tableEdel = [];
  if (!Array.isArray(st.tourneyHistory)) st.tourneyHistory = [];
  if (!st.kasse) st.kasse = def.kasse;
  if (!st.kasse.type) st.kasse.type = 'Ligaspiel';
  if (!st.kasse.guestPayMode) st.kasse.guestPayMode = 'separate';
  if (!st.kasse.tsvAdjustments || typeof st.kasse.tsvAdjustments !== 'object') {
    st.kasse.tsvAdjustments = {};
  }
  if (!st.kasse.cashBox || typeof st.kasse.cashBox !== 'object') {
    st.kasse.cashBox = { coins: {}, bills: {} };
  } else {
    if (!st.kasse.cashBox.coins || typeof st.kasse.cashBox.coins !== 'object') st.kasse.cashBox.coins = {};
    if (!st.kasse.cashBox.bills || typeof st.kasse.cashBox.bills !== 'object') st.kasse.cashBox.bills = {};
  }
  if (!st.kasse.steckgeld || typeof st.kasse.steckgeld !== 'object') {
    st.kasse.steckgeld = {};
  }
  if (!Array.isArray(st.kasse.drinks) || !st.kasse.drinks.length) st.kasse.drinks = def.kasse.drinks;

  if (!st.kasse.addedKrombacherAfV1) {
    const hasKrombacherAf = st.kasse.drinks.some(d =>
      d.id === 'd-krombacher-af' ||
      (String(d.name || '').toLowerCase().includes('krombacher') && String(d.name || '').toLowerCase().includes('alk'))
    );
    if (!hasKrombacherAf) {
      const kIdx = st.kasse.drinks.findIndex(d => d.id === 'd-krombacher' || String(d.name || '').toLowerCase().includes('krombacher'));
      const newItem = { id: 'd-krombacher-af', name: 'Krombacher Alkoholfrei 0,33l', category: 'Biere', price: 2.00, crateSize: 24 };
      if (kIdx >= 0) st.kasse.drinks.splice(kIdx + 1, 0, newItem);
      else st.kasse.drinks.unshift(newItem);
    }
    st.kasse.addedKrombacherAfV1 = true;
  }

  st.kasse.drinks.forEach(d => {
    if (typeof d.crateSize !== 'number') {
      const nm = String(d.name || '').toLowerCase();
      d.crateSize = (nm.includes('krombacher') || nm.includes('astra')) ? 24 : 0;
    }
  });

  if (!Array.isArray(st.kasse.attendees)) st.kasse.attendees = [];
  st.kasse.attendees.forEach(a => {
    a.tip = Math.max(0, Number(a.tip || 0));
    a.tabbed = Boolean(a.tabbed);
    a.paid = Boolean(a.paid);
  });

  if (!Array.isArray(st.kasse.history)) st.kasse.history = [];
  if (!st.syncConfig) st.syncConfig = def.syncConfig;
  if (!st.syncConfig.url) st.syncConfig.url = DEFAULT_SYNC_URL;
  if (!st.notifConfig) st.notifConfig = def.notifConfig;
  if (typeof st.notifConfig.announcements !== 'boolean') st.notifConfig.announcements = true;
  if (typeof st.notifConfig.appointments !== 'boolean') st.notifConfig.appointments = true;
  if (typeof st.notifConfig.birthdays !== 'boolean') st.notifConfig.birthdays = true;
  cleanupLegacyPlaceholders(st);
  return st;
}

let appState = createDefaultState();
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) appState = ensureStateIntegrity(JSON.parse(saved));
} catch (e) {}

const ui = {
  view: 'home',
  currentUser: null,
  scheduleSubView: 'schedule',
  leagueFilter: 'all',
  pastEventsExpanded: false,
  pastAppointmentsExpanded: false,
  expandedEvents: {},
  expandedAppointments: {},
  tourneyName: 'Vereinsturnier',
  tourneyCategory: 'single',
  tourneyMode: 'swiss',
  tourneyDiscipline: '501 Double Out',
  tourneyFormat: 'Best of 3 Legs',
  tourneyBoards: 3,
  tourneyThirdPlace: true,
  tourneyDoubleRound: false,
  tourneyGroupCount: 2,
  tourneyGroupAdvance: 2,
  swissRounds: 0,
  swissPairing: 'standard',
  swissPointsSystem: '2-1-0',
  swissTieBreaker: 'buchholz',
  swissByeMode: 'full',
  tourneyFixedTeams: [],
  tourneyActiveTab: 'matches',
  tourneySelected: [],
  tourneyGuests: [],
  kasseUnlocked: false,
  kasseSubTab: 'buchen',
  kasseReportMonth: offsetISO(0).slice(0, 7),
  kasseReportMode: 'tsv',
  kasseModalTab: 'drinks',
  isSyncingExternal: false,
  pushReady: false,
  pushSupported: true,
  pushOptedIn: false,
  pushPermission: ('Notification' in window) ? Notification.permission : 'unsupported',
  pushError: ''
};

function readLocalAuth() {
  try {
    const raw = localStorage.getItem(USER_AUTH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.name) return parsed;
    }
  } catch (e) {}
  return null;
}

function saveLocalAuth(name, pin) {
  try {
    localStorage.setItem(USER_AUTH_KEY, JSON.stringify({ name, pin }));
    localStorage.setItem(USER_STORAGE_KEY, name);
  } catch (e) {}
}

function clearLocalAuth() {
  try {
    localStorage.removeItem(USER_AUTH_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  } catch (e) {}
}

function getCurrentPlayerObj() {
  if (!ui.currentUser) return null;
  return appState.players.find(p => p.name === ui.currentUser) || null;
}

function isCurrentUserAdmin() {
  const p = getCurrentPlayerObj();
  if (!p) return false;
  return p.name === 'Tino Schierstedt' || Boolean(p.isAdmin);
}

function canEditPlayer(playerId) {
  if (!ui.currentUser) return false;
  if (isCurrentUserAdmin()) return true;
  const p = appState.players.find(item => item.id === playerId);
  return Boolean(p && p.name === ui.currentUser);
}

/* ============================================================================
   ONESIGNAL WEB-PUSH INTEGRATION (SDK v16 + SPIELER-TAGS + NETLIFY FUNCTION)
   ============================================================================ */
let oneSignalInstance = null;

function getAppBasePath() {
  const path = window.location.pathname || '/';
  if (path.endsWith('/')) return path;
  return path.replace(/[^/]+$/, '');
}

function refreshPushUiIfModalOpen() {
  const bd = document.getElementById('modalBackdrop');
  const ct = document.getElementById('modalContent');
  if (bd && bd.classList.contains('is-open') && ct && ct.querySelector('#os-push-status-box')) {
    openNotificationModal();
  }
}

function updatePushStateFromOneSignal(os) {
  if (!os) return;
  try {
    ui.pushSupported = typeof os.Notifications?.isPushSupported === 'function'
      ? os.Notifications.isPushSupported()
      : ('Notification' in window && 'serviceWorker' in navigator);
    ui.pushPermission = ('Notification' in window) ? Notification.permission : 'unsupported';
    ui.pushOptedIn = Boolean(os.User?.PushSubscription?.optedIn);
  } catch (e) {}
  refreshPushUiIfModalOpen();
}

function syncOneSignalPlayerTags() {
  if (!oneSignalInstance || !ui.pushReady) return;
  const me = getCurrentPlayerObj();
  if (!me) return;
  try {
    oneSignalInstance.User.addTags({
      club: 'los-dartos',
      player_id: me.id,
      player_name: me.name,
      is_edel: me.isEdel ? 'true' : 'false',
      is_admin: isCurrentUserAdmin() ? 'true' : 'false'
    });
  } catch (err) {
    console.warn('OneSignal Tags Hinweis:', err);
  }
}

function initOneSignalPush() {
  if (!('serviceWorker' in navigator)) {
    ui.pushSupported = false;
    return;
  }

  const basePath = getAppBasePath();
  const swPath = (basePath === '/' ? '' : basePath.replace(/^\//, '')) + 'sw.js';

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async (OneSignal) => {
    try {
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        serviceWorkerParam: { scope: basePath },
        serviceWorkerPath: swPath,
        allowLocalhostAsSecureOrigin: true,
        notifyButton: { enable: false }
      });

      oneSignalInstance = OneSignal;
      ui.pushReady = true;
      ui.pushError = '';
      updatePushStateFromOneSignal(OneSignal);
      syncOneSignalPlayerTags();

      if (OneSignal.User?.PushSubscription?.addEventListener) {
        OneSignal.User.PushSubscription.addEventListener('change', () => {
          updatePushStateFromOneSignal(OneSignal);
          syncOneSignalPlayerTags();
        });
      }
      if (OneSignal.Notifications?.addEventListener) {
        OneSignal.Notifications.addEventListener('permissionChange', () => {
          updatePushStateFromOneSignal(OneSignal);
        });
      }
    } catch (err) {
      console.warn('OneSignal Init Hinweis:', err);
      ui.pushError = err?.message || 'Push-Dienst konnte nicht initialisiert werden';
      refreshPushUiIfModalOpen();
    }
  });
}

async function enableOneSignalPush() {
  if (!oneSignalInstance || !ui.pushReady) {
    showToast('Push-Dienst lädt noch – bitte kurz warten...');
    return;
  }
  try {
    await oneSignalInstance.Notifications.requestPermission();
    if (Notification.permission === 'granted') {
      await oneSignalInstance.User.PushSubscription.optIn();
      updatePushStateFromOneSignal(oneSignalInstance);
      syncOneSignalPlayerTags();
      showToast('Push-Benachrichtigungen aktiviert! 🔔');
    } else if (Notification.permission === 'denied') {
      updatePushStateFromOneSignal(oneSignalInstance);
      showToast('Push im Browser blockiert – bitte in den Website-Einstellungen erlauben.');
    } else {
      updatePushStateFromOneSignal(oneSignalInstance);
      showToast('Push-Anfrage abgebrochen');
    }
  } catch (err) {
    console.warn('OneSignal Opt-In Fehler:', err);
    showToast('Push konnte nicht aktiviert werden');
  }
}

async function disableOneSignalPush() {
  if (!oneSignalInstance || !ui.pushReady) return;
  try {
    await oneSignalInstance.User.PushSubscription.optOut();
    updatePushStateFromOneSignal(oneSignalInstance);
    showToast('Push-Benachrichtigungen pausiert');
  } catch (err) {
    console.warn('OneSignal Opt-Out Fehler:', err);
  }
}

async function sendRemotePushNotification(title, message, url = 'https://tschierstedt.github.io/los-dartos-sync/') {
  if (!PUSH_ENDPOINT_URL) return false;
  try {
    const res = await fetch(PUSH_ENDPOINT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ title, message, url })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      console.warn('OneSignal Push über Netlify fehlgeschlagen:', res.status, data);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('OneSignal Push Netzwerkfehler:', err);
    return false;
  }
}

/* ============================================================================
   FIREBASE FIRESTORE LIVE-SYNC MIT SCHREIBSPERRE, SCHREIBSCHUTZ & FOTO-SPEICHER
   ============================================================================ */
let db = null;
let auth = null;
let firebaseReady = false;
let cloudWriteAllowed = false;
let isApplyingRemote = false;
let postBootStarted = false;
let lastLocalMutationAt = 0;
let pendingWriteUntil = 0;
let cloudRetryTimer = null;

function buildSlimStateForCloud(st) {
  const clone = JSON.parse(JSON.stringify(st));
  if (Array.isArray(clone.players)) {
    clone.players.forEach(p => {
      if (p.photo && String(p.photo).startsWith('data:')) {
        p.photo = '';
      }
    });
  }
  if (clone.aboutUs && Array.isArray(clone.aboutUs.photos)) {
    clone.aboutUs.photos = clone.aboutUs.photos.filter(item => typeof item === 'string' && !item.startsWith('data:'));
  }
  return clone;
}

async function saveMediaDoc(mediaId, dataUrl) {
  mediaCache[mediaId] = dataUrl;
  saveMediaCacheLocal();

  if (!firebaseReady || !db || !auth?.currentUser || !cloudWriteAllowed) {
    showToast('Offline – Foto lokal zwischengespeichert');
    return false;
  }

  try {
    const mediaRef = doc(db, 'artifacts', FIREBASE_APP_ID, 'public', 'data', 'clubMedia', mediaId);
    await setDoc(mediaRef, {
      dataUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: ui.currentUser || 'unbekannt'
    });
    return true;
  } catch (err) {
    console.warn('Foto-Upload Fehler:', err);
    showToast('Cloud-Fehler beim Foto-Speichern!');
    return false;
  }
}

async function deleteMediaDoc(mediaId) {
  delete mediaCache[mediaId];
  saveMediaCacheLocal();

  if (!firebaseReady || !db || !auth?.currentUser || !cloudWriteAllowed) return;
  try {
    const mediaRef = doc(db, 'artifacts', FIREBASE_APP_ID, 'public', 'data', 'clubMedia', mediaId);
    await deleteDoc(mediaRef);
  } catch (err) {
    console.warn('Foto-Löschfehler:', err);
  }
}

async function migrateEmbeddedPhotosIfNeeded(parsedState) {
  let migratedAny = false;

  if (Array.isArray(parsedState.players)) {
    for (const p of parsedState.players) {
      if (p.photo && String(p.photo).startsWith('data:')) {
        const key = 'player_' + p.id;
        await saveMediaDoc(key, p.photo);
        p.photo = '';
        migratedAny = true;
      }
    }
  }

  if (parsedState.aboutUs && Array.isArray(parsedState.aboutUs.photos)) {
    const updatedList = [];
    for (let i = 0; i < parsedState.aboutUs.photos.length; i++) {
      const entry = parsedState.aboutUs.photos[i];
      if (typeof entry === 'string' && entry.startsWith('data:')) {
        const mediaId = `about_${Date.now()}_${i}`;
        await saveMediaDoc(mediaId, entry);
        updatedList.push(mediaId);
        migratedAny = true;
      } else if (typeof entry === 'string' && entry.length > 0) {
        updatedList.push(entry);
      }
    }
    if (migratedAny) parsedState.aboutUs.photos = updatedList;
  }

  if (migratedAny) {
    persistState();
  }
}

/* ============================================================================
   AUTHENTIFIZIERUNG & PERSÖNLICHER PIN-LOGIN
   ============================================================================ */
function ensureAuthenticatedSession() {
  const localAuth = readLocalAuth();
  let legacyUser = '';
  try {
    legacyUser = localStorage.getItem(USER_STORAGE_KEY) || '';
  } catch (e) {}

  if (localAuth && localAuth.name) {
    const player = appState.players.find(p => p.name === localAuth.name);
    if (player && player.pin && player.pin === localAuth.pin) {
      ui.currentUser = player.name;
      renderActiveView();
      checkVotingReminders();
      checkBirthdayNotifications();
      syncOneSignalPlayerTags();
      return;
    }
    if (player && !player.pin) {
      ui.currentUser = null;
      renderActiveView();
      openPinSetupModal(player.id, true);
      return;
    }
    clearLocalAuth();
    ui.currentUser = null;
    renderActiveView();
    if (player) {
      openPinVerifyModal(player.id);
    } else {
      openUserSelectionModal();
    }
    return;
  }

  if (legacyUser) {
    const legacyPlayer = appState.players.find(p => p.name === legacyUser);
    if (legacyPlayer) {
      ui.currentUser = null;
      renderActiveView();
      if (!legacyPlayer.pin) {
        openPinSetupModal(legacyPlayer.id, true);
      } else {
        openPinVerifyModal(legacyPlayer.id);
      }
      return;
    }
  }

  ui.currentUser = null;
  renderActiveView();
  openUserSelectionModal();
}

function finishAppBoot(startExternalSyncNow) {
  hideLoadingOverlay();
  renderActiveView();

  if (!postBootStarted) {
    postBootStarted = true;
    ensureAuthenticatedSession();

    if (startExternalSyncNow) {
      runExternalSync(true);
    }

    setInterval(() => {
      if (cloudWriteAllowed) runExternalSync(true);
    }, 15 * 60 * 1000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && cloudWriteAllowed) {
        runExternalSync(true);
        checkBirthdayNotifications();
      }
    });
  }
}

function mergeLocalPinboardIntoRemote(localPins, remotePins) {
  const localUserPins = (localPins || []).filter(p => p && p.userCreated);
  if (!localUserPins.length) return remotePins || [];
  const merged = Array.isArray(remotePins) ? [...remotePins] : [];
  const existingIds = new Set(merged.map(item => item && item.id).filter(Boolean));
  for (const lp of localUserPins) {
    if (!existingIds.has(lp.id)) {
      merged.unshift(lp);
    }
  }
  return merged;
}

async function initFirebaseLiveSync() {
  const statusEl = document.getElementById('liveSyncStatus');

  const offlineFallbackTimer = setTimeout(() => {
    if (!cloudWriteAllowed) {
      setLoadingStatus('Keine Cloud-Verbindung – starte Offline-Ansicht...');
      if (statusEl) statusEl.textContent = 'TSV Sparrieshoop · Offline (Schreibschutz)';
      finishAppBoot(false);
    }
  }, 4500);

  try {
    setLoadingStatus('Verbinde mit Los Dartos Cloud...');
    const fbApp = initializeApp(firebaseConfig);
    auth = getAuth(fbApp);
    db = getFirestore(fbApp);

    const cred = await signInAnonymously(auth);
    if (!cred || !cred.user) {
      throw new Error('Anonyme Anmeldung fehlgeschlagen');
    }
    firebaseReady = true;

    const mediaColRef = collection(db, 'artifacts', FIREBASE_APP_ID, 'public', 'data', 'clubMedia');
    onSnapshot(
      mediaColRef,
      (snapshot) => {
        let changed = false;
        snapshot.docChanges().forEach(change => {
          const id = change.doc.id;
          if (change.type === 'removed') {
            if (mediaCache[id]) {
              delete mediaCache[id];
              changed = true;
            }
          } else {
            const data = change.doc.data();
            if (data && data.dataUrl && mediaCache[id] !== data.dataUrl) {
              mediaCache[id] = data.dataUrl;
              changed = true;
            }
          }
        });
        if (changed) {
          saveMediaCacheLocal();
          renderActiveView();
        }
      },
      (err) => console.warn('Media-Snapshot Warnung:', err)
    );

    setLoadingStatus('Lade Kader, Spielplan & Pinnwand...');
    const stateDocRef = doc(db, 'artifacts', FIREBASE_APP_ID, 'public', 'data', 'clubState', 'main');
    onSnapshot(
      stateDocRef,
      async (snap) => {
        const fromServer = !snap.metadata.fromCache;

        if (!snap.exists()) {
          if (fromServer) {
            clearTimeout(offlineFallbackTimer);
            cloudWriteAllowed = true;
            if (statusEl) statusEl.textContent = 'TSV Sparrieshoop · Live-Sync aktiv';
            persistState();
            finishAppBoot(true);
          }
          return;
        }

        const remoteData = snap.data();
        if (!remoteData || !remoteData.payload) return;

        const remoteUpdatedMs = remoteData.updatedAt ? Date.parse(remoteData.updatedAt) : 0;
        const isFreshLocalWriteInFlight = Date.now() < pendingWriteUntil;
        const isRemoteOlderThanLocalEdit =
          !isNaN(remoteUpdatedMs) &&
          remoteUpdatedMs > 0 &&
          lastLocalMutationAt > 0 &&
          remoteUpdatedMs < lastLocalMutationAt;

        if (fromServer && !cloudWriteAllowed) {
          clearTimeout(offlineFallbackTimer);
          cloudWriteAllowed = true;
          if (statusEl) statusEl.textContent = 'TSV Sparrieshoop · Live-Sync aktiv';
        }

        if (isFreshLocalWriteInFlight || isRemoteOlderThanLocalEdit) {
          if (postBootStarted) {
            hideLoadingOverlay();
            renderActiveView();
            updateHeaderNotifDot();
          }
          return;
        }

        try {
          const parsed = ensureStateIntegrity(JSON.parse(remoteData.payload));
          const hadUnsyncedPins = (appState.pinboard || []).some(p => p && p.userCreated && !(parsed.pinboard || []).some(rp => rp && rp.id === p.id));
          parsed.pinboard = mergeLocalPinboardIntoRemote(appState.pinboard, parsed.pinboard);

          isApplyingRemote = true;
          const prevPins = appState.pinboard.length;
          const prevAptsCount = (appState.appointments || []).length;
          const prevAnnId = appState.announcement?.id || '';
          appState = parsed;
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(buildSlimStateForCloud(appState)));
          } catch (e) {}

          if (cloudWriteAllowed && appState.notifConfig?.enabled) {
            if (
              appState.notifConfig?.announcements !== false &&
              appState.announcement?.active &&
              appState.announcement.id &&
              appState.announcement.id !== prevAnnId &&
              appState.announcement.author !== ui.currentUser
            ) {
              triggerAppNotification(
                '📢 Offizielle Vereins-Ansage',
                appState.announcement.title || appState.announcement.text.slice(0, 60),
                { sendRemotePush: false }
              );
            } else if (
              appState.notifConfig?.appointments !== false &&
              (appState.appointments || []).length > prevAptsCount
            ) {
              const newestApt = appState.appointments[0];
              if (newestApt && newestApt.createdBy !== ui.currentUser) {
                const diff = appState.appointments.length - prevAptsCount;
                const label = diff > 1
                  ? `${diff} neue Termine angelegt (${newestApt.title})`
                  : `${newestApt.title} (${fmtDate(newestApt.date)})`;
                triggerAppNotification('📆 Neuer Vereins-Termin', label, { sendRemotePush: false });
              }
            } else if (appState.pinboard.length > prevPins && appState.notifConfig?.pinboard) {
              const newest = appState.pinboard[0];
              if (newest && newest.author !== ui.currentUser) {
                triggerAppNotification(
                  '📌 Neue Pinnwand-Nachricht',
                  `${newest.author}: ${newest.text.slice(0, 60)}`,
                  { sendRemotePush: false }
                );
              }
            }
          }

          if (postBootStarted && ui.currentUser) {
            const me = getCurrentPlayerObj();
            const localAuth = readLocalAuth();
            if (!me) {
              ui.currentUser = null;
              clearLocalAuth();
              openUserSelectionModal();
            } else if (!me.pin) {
              ui.currentUser = null;
              openPinSetupModal(me.id, true);
            } else if (localAuth && localAuth.pin !== me.pin) {
              ui.currentUser = null;
              clearLocalAuth();
              openPinVerifyModal(me.id);
            }
          }

          if (!postBootStarted && cloudWriteAllowed) {
            finishAppBoot(true);
            migrateEmbeddedPhotosIfNeeded(appState);
          } else {
            if (!fromServer && !cloudWriteAllowed) {
              hideLoadingOverlay();
            }
            renderActiveView();
            updateHeaderNotifDot();
            if (cloudWriteAllowed) checkBirthdayNotifications();
          }

          if (hadUnsyncedPins && cloudWriteAllowed) {
            setTimeout(() => persistState(), 250);
          }
        } catch (err) {
          console.warn('Remote-Parsing Fehler:', err);
        } finally {
          isApplyingRemote = false;
        }
      },
      (err) => {
        console.warn('Firestore Snapshot Warnung:', err);
        clearTimeout(offlineFallbackTimer);
        if (statusEl) statusEl.textContent = 'TSV Sparrieshoop · Offline (Schreibschutz)';
        finishAppBoot(false);
      }
    );
  } catch (err) {
    console.warn('Firebase Init Fallback auf Lokal:', err);
    clearTimeout(offlineFallbackTimer);
    if (statusEl) statusEl.textContent = 'TSV Sparrieshoop · Lokal aktiv';
    finishAppBoot(false);
  }
}

async function writeStateDocWithRetry(stateDocRef, docBody, retriesLeft = 1) {
  try {
    await setDoc(stateDocRef, docBody);
    pendingWriteUntil = Math.min(pendingWriteUntil, Date.now() + 500);
    return true;
  } catch (err) {
    if (retriesLeft > 0) {
      await new Promise(resolve => setTimeout(resolve, 900));
      return writeStateDocWithRetry(stateDocRef, docBody, retriesLeft - 1);
    }
    pendingWriteUntil = Math.max(pendingWriteUntil, Date.now() + 4000);
    console.warn('Firestore Schreibfehler:', err);
    showToast('Cloud-Sync verzögert – lokal gespeichert, versuche erneut...');
    clearTimeout(cloudRetryTimer);
    cloudRetryTimer = setTimeout(() => {
      if (firebaseReady && db && auth?.currentUser && cloudWriteAllowed && !isApplyingRemote) {
        setDoc(stateDocRef, docBody).catch(() => {});
      }
    }, 3500);
    return false;
  }
}

function persistState() {
  const slimState = buildSlimStateForCloud(appState);
  if (!isApplyingRemote) {
    lastLocalMutationAt = Date.now();
    pendingWriteUntil = lastLocalMutationAt + 3500;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slimState));
  } catch (e) {}

  if (!firebaseReady || !db || !auth?.currentUser || !cloudWriteAllowed || isApplyingRemote) {
    return;
  }

  const stateDocRef = doc(db, 'artifacts', FIREBASE_APP_ID, 'public', 'data', 'clubState', 'main');
  const payloadStr = JSON.stringify(slimState);
  const writeStamp = new Date(lastLocalMutationAt || Date.now()).toISOString();

  if (payloadStr.length > 900000) {
    showToast('Warnung: Datenpaket sehr groß! Bitte alte Fotos/Verläufe prüfen.');
  }

  const docBody = {
    updatedAt: writeStamp,
    updatedBy: ui.currentUser || 'unbekannt',
    payload: payloadStr
  };

  writeStateDocWithRetry(stateDocRef, docBody, 1);
}

/* ============================================================================
   BILD-KOMPRIMIERUNG (FÜR KADER- & ÜBER-UNS-FOTOS)
   ============================================================================ */
function compressImageFile(file, maxDim = 360, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ============================================================================
   EXTERNE LIGEN- & POKAL-SYNCHRONISIERUNG (GITHUB DATA.JSON)
   ============================================================================ */
async function runExternalSync(silent = true) {
  if (ui.isSyncingExternal) return;
  const url = (appState.syncConfig?.url || DEFAULT_SYNC_URL).trim();
  if (!url) return;

  ui.isSyncingExternal = true;
  const iconEl = document.getElementById('headerSyncIcon');
  if (iconEl) iconEl.classList.add('spinning');

  try {
    const res = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();

    if (data.pokal && typeof data.pokal.note === 'string' && data.pokal.note.trim()) {
      appState.pokalMeta.note = data.pokal.note.trim();
    }
    if (data.pokal && typeof data.pokal.competitionName === 'string' && data.pokal.competitionName.trim()) {
      appState.pokalMeta.competitionName = data.pokal.competitionName.trim();
    }

    if (data.teams && typeof data.teams === 'object') {
      Object.entries(data.teams).forEach(([teamName, info]) => {
        if (!teamName || !info) return;
        const existingInfo = appState.teamDirectory[teamName] || {};
        appState.teamDirectory[teamName] = {
          venue: info.venue || existingInfo.venue || '',
          address: info.address || existingInfo.address || '',
          captains: info.captains || existingInfo.captains || '',
          mapsUrl: info.mapsUrl || existingInfo.mapsUrl || '',
          hhedlUrl: info.hhedlUrl || existingInfo.hhedlUrl || ''
        };
      });
    }

    if (data.hhedl && Array.isArray(data.hhedl.table) && data.hhedl.table.length > 0) {
      appState.tableHhedl = data.hhedl.table.map((r, i) => ({
        rank: r.rank || (i + 1),
        team: r.team || '',
        games: Number(r.games || 0),
        wins: Number(r.wins || 0),
        draws: Number(r.draws || 0),
        losses: Number(r.losses || 0),
        points: Number(r.points || 0),
        diff: r.diff || ''
      }));
    }

    if (data.edel && Array.isArray(data.edel.table) && data.edel.table.length > 0) {
      appState.tableEdel = data.edel.table.map((r, i) => {
        let pts = Number(r.points);
        if (Array.isArray(r.raw)) {
          const validNums = r.raw
            .map(x => String(x).trim())
            .filter(s => s && !s.includes(':') && !s.includes('/'))
            .map(s => parseInt(s.replace(/[^\d-]/g, ''), 10))
            .filter(n => !isNaN(n));
          if (validNums.length > 0) pts = validNums[validNums.length - 1];
        }
        return {
          rank: r.rank || (i + 1),
          team: r.team || '',
          games: Number(r.games || 0),
          points: isNaN(pts) ? 0 : pts
        };
      });
    }

    const incoming = [
      ...(data.hhedl?.matches || []).map(m => ({ ...m, league: m.league || 'hhedl' })),
      ...(data.pokal?.matches || []).map(m => ({ ...m, league: 'pokal' })),
      ...(data.edel?.matches || []).map(m => ({ ...m, league: m.league || 'edel' }))
    ];

    incoming.forEach(m => {
      if (!m.date) return;
      const oppClean = (m.opponent || '').trim();
      if (!oppClean || oppClean.toLowerCase().includes('platzhalter') || oppClean.toLowerCase().includes('edel-gegner')) return;

      const normLeague = (m.league === 'pokal' || m.league === 'edel' || m.league === 'hhedl') ? m.league : 'hhedl';
      const existing = appState.events.find(e =>
        e.id === m.id || (e.league === normLeague && e.date === m.date && e.opponent === oppClean)
      );
      if (existing) {
        if (m.score) existing.score = m.score;
        if (m.time) existing.time = m.time;
        if (m.dateEnd) existing.dateEnd = m.dateEnd;
        if (m.roundLabel || m.round) existing.roundLabel = m.roundLabel || m.round;
        if (m.deadline) existing.pokalDeadline = m.deadline;
        if (m.venue && !existing.venue) existing.venue = m.venue;
        if (m.address && !existing.address) existing.address = m.address;
        if (m.captains && !existing.captains) existing.captains = m.captains;
        if (m.mapsUrl && !existing.mapsUrl) existing.mapsUrl = m.mapsUrl;
        if (m.hhedlUrl && !existing.hhedlUrl) existing.hhedlUrl = m.hhedlUrl;
        if (typeof m.isHome === 'boolean') existing.isHome = m.isHome;
      } else {
        appState.events.push({
          id: m.id || `ev-${normLeague}-${m.date}-${Math.random().toString(36).slice(2, 6)}`,
          league: normLeague,
          date: m.date,
          dateEnd: m.dateEnd || '',
          roundLabel: m.roundLabel || m.round || (normLeague === 'pokal' ? 'Pokalrunde' : ''),
          pokalDeadline: m.deadline || '',
          time: m.time || (normLeague === 'pokal' ? 'Pokalwoche' : '19:30'),
          opponent: oppClean,
          isHome: typeof m.isHome === 'boolean' ? m.isHome : true,
          score: m.score || '',
          venue: m.venue || '',
          address: m.address || '',
          captains: m.captains || '',
          mapsUrl: m.mapsUrl || '',
          hhedlUrl: m.hhedlUrl || '',
          votes: {},
          comments: []
        });
      }
    });

    cleanupLegacyPlaceholders(appState);
    appState.syncConfig.lastSync = new Date().toISOString();
    persistState();
    renderActiveView();
    checkVotingReminders();
    checkBirthdayNotifications();
    if (!silent) showToast('Spielplan, Pokal & Tabellen aktualisiert!');
  } catch (err) {
    if (!silent) showToast('Sync-Hinweis: ' + err.message);
  } finally {
    ui.isSyncingExternal = false;
    if (iconEl) iconEl.classList.remove('spinning');
  }
}

function manualSyncNow() {
  runExternalSync(false);
}

/* ============================================================================
   BENACHRICHTIGUNGEN, GEBURTSTAGE, ONESIGNAL PUSH & ABSTIMMUNGS-ERINNERUNG
   ============================================================================ */
function triggerAppNotification(title, body, options = {}) {
  const { sendRemotePush = false, url = 'https://tschierstedt.github.io/los-dartos-sync/' } = options;
  showToast(`${title}: ${body}`);
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch (e) {}
  }
  if (sendRemotePush && appState.notifConfig?.enabled !== false) {
    sendRemotePushNotification(title, body, url);
  }
}

function checkBirthdayNotifications(forceNotify = false) {
  const cfg = appState.notifConfig || {};
  if (!forceNotify && (!cfg.enabled || cfg.birthdays === false)) return;

  const todayBirthdays = getUpcomingBirthdays(0);
  if (!todayBirthdays.length) {
    if (forceNotify) showToast('Heute hat niemand aus dem Kader Geburtstag.');
    return;
  }

  const today = offsetISO(0);
  if (!forceNotify && cfg.lastBirthdayPushDate === today) return;

  cfg.lastBirthdayPushDate = today;
  persistState();

  const names = todayBirthdays.map(x => x.player.name).join(', ');
  const msg = todayBirthdays.length === 1
    ? `Heute hat ${names} Geburtstag – herzlichen Glückwunsch! 🎂🎯`
    : `Heute haben ${names} Geburtstag – herzlichen Glückwunsch! 🎂🎯`;

  triggerAppNotification('🎂 Geburtstag bei Los Dartos!', msg, { sendRemotePush: true });
}

function getActiveAnnouncementNotification() {
  const ann = appState.announcement;
  if (!ann || !ann.active || (!ann.title && !ann.text) || !ann.id) return null;
  const isUnread = getSeenAnnouncementId() !== ann.id;
  return {
    id: ann.id,
    title: ann.title || 'Offizielle Vereins-Ansage',
    text: ann.text || '',
    level: ann.level || 'info',
    author: ann.author || 'Vereinsleitung',
    updatedAt: ann.updatedAt || '',
    isUnread
  };
}

function getOpenReminderEvents() {
  const cfg = appState.notifConfig || {};
  if (!cfg.enabled || !cfg.reminderEnabled || !ui.currentUser) return [];
  const me = getCurrentPlayerObj();
  const today = offsetISO(0);
  const limitDate = offsetISO(Number(cfg.reminderDays || 7));

  return appState.events.filter(ev => {
    if (!ev.date || ev.date < today || ev.date > limitDate) return false;
    if (ev.score) return false;
    if (ev.league === 'edel' && me && !me.isEdel) return false;
    const myVote = ev.votes ? ev.votes[ui.currentUser] : '';
    return !myVote;
  });
}

function getOpenReminderAppointments() {
  const cfg = appState.notifConfig || {};
  if (!cfg.enabled || cfg.appointments === false || !ui.currentUser) return [];
  const today = offsetISO(0);
  const limitDate = offsetISO(Number(cfg.reminderDays || 7));

  return (appState.appointments || []).filter(apt => {
    if (!apt.date || apt.date < today || apt.date > limitDate) return false;
    const myVote = apt.votes ? apt.votes[ui.currentUser] : '';
    return !myVote;
  });
}

function updateHeaderNotifDot() {
  const openEvents = getOpenReminderEvents();
  const openApts = getOpenReminderAppointments();
  const annNotif = getActiveAnnouncementNotification();
  const hasUnreadAnn = Boolean(
    annNotif &&
    annNotif.isUnread &&
    appState.notifConfig?.enabled &&
    appState.notifConfig?.announcements !== false
  );
  const dot = document.getElementById('headerNotifDot');
  if (dot) dot.classList.toggle('hidden', openEvents.length === 0 && openApts.length === 0 && !hasUnreadAnn);
}

function checkVotingReminders(forceNotify = false) {
  const openEvents = getOpenReminderEvents();
  const openApts = getOpenReminderAppointments();
  const annNotif = getActiveAnnouncementNotification();
  const hasUnreadAnn = Boolean(
    annNotif &&
    annNotif.isUnread &&
    appState.notifConfig?.enabled &&
    appState.notifConfig?.announcements !== false
  );

  updateHeaderNotifDot();

  if (openEvents.length === 0 && openApts.length === 0) {
    if (forceNotify && hasUnreadAnn) {
      triggerAppNotification('📢 Ungelesene Vereins-Ansage', annNotif.title, { sendRemotePush: false });
      return;
    }
    if (forceNotify) showToast('Alle anstehenden Spiele & Termine sind abgestimmt! 🎯');
    return;
  }

  const today = offsetISO(0);
  if (forceNotify || appState.notifConfig.lastReminderDate !== today) {
    appState.notifConfig.lastReminderDate = today;
    persistState();
    if (openEvents.length > 0) {
      const nextEv = openEvents.sort((a, b) => a.date.localeCompare(b.date))[0];
      triggerAppNotification(
        '⏰ Spiel-Abstimmung offen',
        `Bitte noch für ${fmtDate(nextEv.date)} vs. ${nextEv.opponent} abstimmen!`,
        { sendRemotePush: false }
      );
    } else if (openApts.length > 0) {
      const nextApt = openApts.sort((a, b) => a.date.localeCompare(b.date))[0];
      triggerAppNotification(
        '📆 Termin-Rückmeldung offen',
        `Bitte noch für ${nextApt.title} (${fmtDate(nextApt.date)}) abstimmen!`,
        { sendRemotePush: false }
      );
    }
  }
}

function openNotificationModal() {
  const cfg = appState.notifConfig;
  const annNotif = getActiveAnnouncementNotification();
  const openApts = getOpenReminderAppointments();
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  let pushBadge = '<span class="badge badge-muted">⏳ Verbinde...</span>';
  let pushDesc = 'Verbinde mit dem Push-Dienst...';
  let pushActionBtn = '';

  if (!ui.pushSupported) {
    pushBadge = '<span class="badge badge-red">Nicht unterstützt</span>';
    pushDesc = isIOS && !isStandalone
      ? 'Auf iPhones funktioniert Push erst, wenn du die App über „Teilen → Zum Home-Bildschirm“ installierst.'
      : 'Dieser Browser unterstützt leider keine Push-Mitteilungen.';
  } else if (ui.pushError) {
    pushBadge = '<span class="badge badge-red">Hinweis</span>';
    pushDesc = ui.pushError;
  } else if (ui.pushPermission === 'denied') {
    pushBadge = '<span class="badge badge-red">🚫 Blockiert</span>';
    pushDesc = 'Benachrichtigungen sind in den Browser-Einstellungen blockiert. Bitte dort für diese Seite wieder erlauben.';
  } else if (ui.pushReady && ui.pushOptedIn) {
    pushBadge = '<span class="badge badge-green">✅ Aktiv</span>';
    pushDesc = 'Du erhältst Vereins-Push-Nachrichten direkt aufs Handy – auch wenn die App geschlossen ist.';
    pushActionBtn = `<button type="button" class="btn btn-red btn-sm" style="width:100%;" onclick="disableOneSignalPush()">🔕 Push auf diesem Handy pausieren</button>`;
  } else if (ui.pushReady) {
    pushBadge = '<span class="badge badge-gold">🔕 Aus</span>';
    pushDesc = 'Aktiviere Push, damit du wichtige Vereins-Ansagen und Erinnerungen direkt aufs Sperrbildschirm-Display bekommst.';
    pushActionBtn = `<button type="button" class="btn btn-green" style="width:100%;" onclick="enableOneSignalPush()">📲 Push aufs Handy aktivieren</button>`;
  }

  const announcementBoxHtml = annNotif ? `
    <div class="tourney-box" style="margin:0; border-color:${annNotif.level === 'important' ? 'var(--red)' : 'var(--gold-border)'};">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
        <strong style="font-size:0.88rem;">${annNotif.level === 'important' ? '🚨' : '📢'} ${esc(annNotif.title)}</strong>
        <span class="badge ${annNotif.isUnread ? 'badge-gold' : 'badge-green'}">${annNotif.isUnread ? 'NEU' : 'Gelesen'}</span>
      </div>
      ${annNotif.text ? `<p style="margin:0 0 8px; font-size:0.8rem; color:var(--text-muted); white-space:pre-line;">${esc(annNotif.text)}</p>` : ''}
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <span style="font-size:0.72rem; color:var(--text-dim);">Von ${esc(annNotif.author)}${annNotif.updatedAt ? ` · ${esc(annNotif.updatedAt)}` : ''}</span>
        <div style="display:flex; gap:6px;">
          ${annNotif.isUnread ? `<button type="button" class="btn btn-gold btn-sm" onclick="markAnnouncementRead('${esc(annNotif.id)}'); openNotificationModal();">✓ Gelesen</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" onclick="closeModal(); switchView('home');">Auf Home</button>
        </div>
      </div>
    </div>
  ` : '';

  const appointmentBoxHtml = openApts.length > 0 ? `
    <div class="tourney-box" style="margin:0; border-color:var(--green-border);">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
        <strong style="font-size:0.88rem;">📆 Offene Termin-Rückmeldungen (${openApts.length})</strong>
        <span class="badge badge-gold">Offen</span>
      </div>
      <div style="display:grid; gap:6px; margin-bottom:8px;">
        ${openApts.slice(0, 4).map(apt => `
          <div style="font-size:0.78rem; color:var(--text-muted);">
            <strong>${esc(apt.title)}</strong> · ${fmtDate(apt.date)} (${esc(apt.time || '19:30')})
          </div>
        `).join('')}
      </div>
      <button type="button" class="btn btn-ghost btn-sm" onclick="closeModal(); switchView('home');">Zu den Terminen auf Home →</button>
    </div>
  ` : '';

  openModal(`
    <h3 style="margin:0 0 10px;">🔔 Benachrichtigungen &amp; Push</h3>
    <div style="display:grid; gap:10px;">
      ${announcementBoxHtml}
      ${appointmentBoxHtml}

      <div id="os-push-status-box" class="tourney-box" style="margin:0; border-color:var(--gold-border);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
          <strong style="font-size:0.88rem;">📲 Handy-Push (OneSignal)</strong>
          ${pushBadge}
        </div>
        <p style="margin:0 0 10px; font-size:0.78rem; color:var(--text-muted);">${esc(pushDesc)}</p>
        ${pushActionBtn}
      </div>

      <label class="drink-row" style="cursor:pointer;">
        <span><strong>In-App Hinweise aktivieren</strong></span>
        <input type="checkbox" ${cfg.enabled ? 'checked' : ''} onchange="updateNotifSetting('enabled', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <label class="drink-row" style="cursor:pointer;">
        <span>📢 Offizielle Vereins-Ankündigungen</span>
        <input type="checkbox" ${cfg.announcements !== false ? 'checked' : ''} onchange="updateNotifSetting('announcements', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <label class="drink-row" style="cursor:pointer;">
        <span>📆 Anstehende Termine &amp; Erinnerungen</span>
        <input type="checkbox" ${cfg.appointments !== false ? 'checked' : ''} onchange="updateNotifSetting('appointments', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <label class="drink-row" style="cursor:pointer;">
        <span>🎂 Geburtstags-Erinnerungen (Push)</span>
        <input type="checkbox" ${cfg.birthdays !== false ? 'checked' : ''} onchange="updateNotifSetting('birthdays', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <label class="drink-row" style="cursor:pointer;">
        <span>📌 Neue Pinnwand-Einträge</span>
        <input type="checkbox" ${cfg.pinboard ? 'checked' : ''} onchange="updateNotifSetting('pinboard', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <label class="drink-row" style="cursor:pointer;">
        <span>🎯 Neue Spiel-Abstimmungen</span>
        <input type="checkbox" ${cfg.votes ? 'checked' : ''} onchange="updateNotifSetting('votes', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>
      <div class="tourney-box" style="margin:0;">
        <label style="display:flex; justify-content:space-between; align-items:center; cursor:pointer; margin-bottom:8px;">
          <span><strong>⏰ Abstimmungs-Erinnerung</strong></span>
          <input type="checkbox" ${cfg.reminderEnabled ? 'checked' : ''} onchange="updateNotifSetting('reminderEnabled', this.checked)" style="width:20px; height:20px; accent-color:var(--gold);" />
        </label>
        <label class="field-label" for="notif-days">Erinnerung ab wie vielen Tagen vor dem Spiel?</label>
        <select id="notif-days" onchange="updateNotifSetting('reminderDays', parseInt(this.value, 10))">
          ${[1, 2, 3, 4, 5, 7, 10, 14, 21, 30].map(d => `<option value="${d}" ${Number(cfg.reminderDays) === d ? 'selected' : ''}>${d} ${d === 1 ? 'Tag' : 'Tage'} vorher</option>`).join('')}
        </select>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-top:4px;">
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkVotingReminders(true)">⏰ Spiele prüfen</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="checkBirthdayNotifications(true)">🎂 Geburtstage prüfen</button>
        </div>
        <button type="button" class="btn btn-gold" onclick="closeModal()">Fertig</button>
      </div>
    </div>
  `);
}

function updateNotifSetting(key, val) {
  appState.notifConfig[key] = val;
  persistState();
  updateHeaderNotifDot();
  renderHome();
}

/* ============================================================================
   USER LOGIN, PIN-SCHUTZ & KONTO-VERWALTUNG
   ============================================================================ */
function updateHeaderUserBadge() {
  const btn = document.getElementById('headerUserBtn');
  if (!btn) return;
  if (!ui.currentUser) {
    btn.textContent = '🔐 Anmelden';
  } else {
    const first = ui.currentUser.split(' ')[0];
    btn.textContent = (isCurrentUserAdmin() ? '🛡️ ' : '👤 ') + first;
  }
}

function openUserSwitcherModal() {
  if (ui.currentUser) {
    openAccountModal();
  } else {
    openUserSelectionModal();
  }
}

function openAccountModal() {
  const me = getCurrentPlayerObj();
  if (!me) {
    openUserSelectionModal();
    return;
  }
  const photoSrc = getPlayerPhotoSrc(me);

  openModal(`
    <div style="display:flex; align-items:center; gap:12px; margin-bottom:14px;">
      <div class="avatar home" style="width:52px; height:52px; font-size:1.1rem;">
        ${photoSrc ? `<img src="${photoSrc}" alt="" />` : initials(me.name)}
      </div>
      <div>
        <div style="font-size:0.74rem; color:var(--text-muted); font-weight:700;">EINGELOGGT ALS</div>
        <h3 style="margin:0; font-size:1.08rem;">${esc(me.name)}</h3>
        <div style="font-size:0.76rem; color:var(--gold);">${me.isAdmin ? '🛡️ Vereins-Admin' : 'Spieler · PIN-geschützt 🔒'}</div>
      </div>
    </div>

    <div style="display:grid; gap:8px;">
      <button type="button" class="btn btn-green" onclick="closeModal(); openPlayerEditModal('${me.id}');">
        🃏 Meine Ultimate Card &amp; Foto bearbeiten
      </button>
      <button type="button" class="btn btn-ghost" onclick="openChangeOwnPinModal()">
        🔑 Meine persönliche PIN ändern
      </button>
      <button type="button" class="btn btn-red" onclick="logoutCurrentUser()">
        🚪 Abmelden / Spieler wechseln
      </button>
      <div style="display:flex; justify-content:flex-end; margin-top:4px;">
        <button type="button" class="btn btn-gold btn-sm" onclick="closeModal()">Schließen</button>
      </div>
    </div>
  `);
}

function openUserSelectionModal() {
  openModal(`
    <h3 style="margin:0 0 6px;">🎯 Wer bist du?</h3>
    <p style="font-size:0.84rem; color:var(--text-muted); margin:0 0 12px;">
      Wähle deinen Namen aus dem Kader. Dein Konto ist mit deiner persönlichen <strong>4-stelligen PIN</strong> geschützt.
    </p>
    <div class="player-grid" style="margin-bottom:8px;">
      ${appState.players.map(p => {
        const photoSrc = getPlayerPhotoSrc(p);
        const hasPin = Boolean(p.pin);
        return `
          <button type="button" class="player-tile home-tile" onclick="selectPlayerForLogin('${p.id}')">
            <div style="display:flex; align-items:center; gap:8px;">
              <div class="avatar home">${photoSrc ? `<img src="${photoSrc}" alt="" />` : initials(p.name)}</div>
              <div style="min-width:0;">
                <div style="font-weight:800; font-size:0.86rem; word-break:break-word;">${esc(p.name)}</div>
                <div style="font-size:0.7rem; color:var(--text-muted);">
                  ${hasPin ? '🔒 PIN aktiv' : '✨ Neu einrichten'}
                </div>
              </div>
            </div>
          </button>
        `;
      }).join('')}
    </div>
  `);
}

function selectPlayerForLogin(playerId) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  if (p.pin) {
    openPinVerifyModal(p.id);
  } else {
    openPinSetupModal(p.id, false);
  }
}

function openPinSetupModal(playerId, isUpgradeNotice = false) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  const first = p.name.split(' ')[0];

  openModal(`
    <h3 style="margin:0 0 6px;">🔐 Persönliche PIN festlegen</h3>
    <p style="font-size:0.84rem; color:var(--text-muted); margin:0 0 12px;">
      ${isUpgradeNotice
        ? `Hallo <strong>${esc(first)}</strong>! Neu in der App: Schütze dein Profil einmalig mit einer persönlichen <strong>4-stelligen PIN</strong>, damit niemand sonst dein Foto ändern oder für dich abstimmen kann.`
        : `Hallo <strong>${esc(first)}</strong>! Lege jetzt deine persönliche <strong>4-stellige PIN</strong> fest. Auf diesem Handy bleibst du danach automatisch eingeloggt.`}
    </p>

    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="pin-setup-1">Neue 4-stellige PIN</label>
        <input type="password" id="pin-setup-1" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.3rem; letter-spacing:0.35em;" />
      </div>
      <div>
        <label class="field-label" for="pin-setup-2">PIN wiederholen</label>
        <input type="password" id="pin-setup-2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.3rem; letter-spacing:0.35em;" onkeydown="if(event.key==='Enter') confirmPinSetup('${p.id}')" />
      </div>

      <div style="display:flex; justify-content:space-between; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost btn-sm" onclick="openUserSelectionModal()">← Anderer Spieler</button>
        <button type="button" class="btn btn-gold" onclick="confirmPinSetup('${p.id}')">PIN speichern &amp; starten</button>
      </div>
    </div>
  `);
}

function confirmPinSetup(playerId) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;

  if (!cloudWriteAllowed) {
    showToast('Keine Cloud-Verbindung – bitte kurz warten oder Netz prüfen!');
    return;
  }

  const pin1 = (document.getElementById('pin-setup-1')?.value || '').trim();
  const pin2 = (document.getElementById('pin-setup-2')?.value || '').trim();

  if (!isValidFourDigitPin(pin1)) {
    showToast('Bitte genau 4 Ziffern eingeben (z. B. 2580)');
    return;
  }
  if (pin1 !== pin2) {
    showToast('Die beiden PINs stimmen nicht überein!');
    return;
  }

  p.pin = pin1;
  ui.currentUser = p.name;
  saveLocalAuth(p.name, pin1);
  persistState();
  updateHeaderUserBadge();
  closeModal(true);
  renderActiveView();
  checkVotingReminders();
  checkBirthdayNotifications();
  syncOneSignalPlayerTags();
  showToast(`PIN gespeichert – willkommen, ${p.name.split(' ')[0]}! 🎯`);
}

function openPinVerifyModal(playerId) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  const photoSrc = getPlayerPhotoSrc(p);

  openModal(`
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
      <div class="avatar home" style="width:46px; height:46px;">
        ${photoSrc ? `<img src="${photoSrc}" alt="" />` : initials(p.name)}
      </div>
      <div>
        <h3 style="margin:0; font-size:1.05rem;">🔒 ${esc(p.name)}</h3>
        <div style="font-size:0.78rem; color:var(--text-muted);">Bitte persönliche 4-stellige PIN eingeben</div>
      </div>
    </div>

    <div style="display:grid; gap:10px;">
      <input type="password" id="pin-verify-input" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.4rem; letter-spacing:0.35em;" onkeydown="if(event.key==='Enter') confirmPinVerify('${p.id}')" />
      <p style="margin:0; font-size:0.74rem; color:var(--text-dim);">
        PIN vergessen? Ein Admin kann deine PIN im Kader jederzeit zurücksetzen.
      </p>
      <div style="display:flex; justify-content:space-between; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost btn-sm" onclick="openUserSelectionModal()">← Zurück</button>
        <button type="button" class="btn btn-gold" onclick="confirmPinVerify('${p.id}')">Anmelden</button>
      </div>
    </div>
  `);

  setTimeout(() => {
    document.getElementById('pin-verify-input')?.focus();
  }, 60);
}

function confirmPinVerify(playerId) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  const entered = (document.getElementById('pin-verify-input')?.value || '').trim();

  if (entered !== p.pin) {
    showToast('Falsche PIN!');
    const inp = document.getElementById('pin-verify-input');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    return;
  }

  ui.currentUser = p.name;
  saveLocalAuth(p.name, p.pin);
  updateHeaderUserBadge();
  closeModal(true);
  renderActiveView();
  checkVotingReminders();
  checkBirthdayNotifications();
  syncOneSignalPlayerTags();
  showToast(`Willkommen zurück, ${p.name.split(' ')[0]}! 🎯`);
}

function openChangeOwnPinModal() {
  const me = getCurrentPlayerObj();
  if (!me) return;

  openModal(`
    <h3 style="margin:0 0 10px;">🔑 Persönliche PIN ändern</h3>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="pin-chg-old">Aktuelle PIN</label>
        <input type="password" id="pin-chg-old" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.2rem; letter-spacing:0.3em;" />
      </div>
      <div>
        <label class="field-label" for="pin-chg-new1">Neue 4-stellige PIN</label>
        <input type="password" id="pin-chg-new1" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.2rem; letter-spacing:0.3em;" />
      </div>
      <div>
        <label class="field-label" for="pin-chg-new2">Neue PIN wiederholen</label>
        <input type="password" id="pin-chg-new2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" style="text-align:center; font-size:1.2rem; letter-spacing:0.3em;" onkeydown="if(event.key==='Enter') confirmChangeOwnPin()" />
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost" onclick="openAccountModal()">Abbrechen</button>
        <button type="button" class="btn btn-gold" onclick="confirmChangeOwnPin()">Speichern</button>
      </div>
    </div>
  `);
}

function confirmChangeOwnPin() {
  const me = getCurrentPlayerObj();
  if (!me) return;
  if (!cloudWriteAllowed) {
    showToast('Keine Cloud-Verbindung – PIN kann gerade nicht geändert werden');
    return;
  }

  const oldPin = (document.getElementById('pin-chg-old')?.value || '').trim();
  const new1 = (document.getElementById('pin-chg-new1')?.value || '').trim();
  const new2 = (document.getElementById('pin-chg-new2')?.value || '').trim();

  if (me.pin && oldPin !== me.pin) {
    showToast('Aktuelle PIN ist falsch!');
    return;
  }
  if (!isValidFourDigitPin(new1)) {
    showToast('Neue PIN muss genau 4 Ziffern haben!');
    return;
  }
  if (new1 !== new2) {
    showToast('Neue PINs stimmen nicht überein!');
    return;
  }

  me.pin = new1;
  saveLocalAuth(me.name, new1);
  persistState();
  closeModal(true);
  showToast('Deine neue PIN wurde gespeichert! 🔑');
}

function resetPlayerPinByAdmin(playerId) {
  if (!isCurrentUserAdmin()) return;
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;

  p.pin = '';
  persistState();
  openPlayerEditModal(playerId);
  showToast(`PIN von ${p.name.split(' ')[0]} zurückgesetzt!`);
}

function logoutCurrentUser() {
  ui.currentUser = null;
  ui.kasseUnlocked = false;
  clearLocalAuth();
  updateHeaderUserBadge();
  renderActiveView();
  openUserSelectionModal();
  showToast('Abgemeldet');
}

/* ============================================================================
   LONG-PRESS DRAG & DROP REORDERING (HOME, KADER [ADMIN] & KASSE)
   ============================================================================ */
let dragContext = null;

function attachLongPressReorder(el, contextType, index) {
  let timer = null;
  let startX = 0;
  let startY = 0;

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, input, select, textarea, label, a')) {
      if (e.target.closest('button') !== el) return;
    }
    startX = e.clientX;
    startY = e.clientY;
    timer = setTimeout(() => {
      dragContext = { type: contextType, fromIndex: index, overIndex: index };
      el.classList.add('is-dragging');
      if (navigator.vibrate) navigator.vibrate(25);
      showToast('Kachel ziehen zum Verschieben...');
    }, 360);
  });

  el.addEventListener('pointermove', (e) => {
    if (!dragContext) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) clearTimer();
      return;
    }
    e.preventDefault();
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(`[data-reorder-type="${contextType}"]`);
    document.querySelectorAll('.drag-target').forEach(node => node.classList.remove('drag-target'));
    if (target) {
      const toIdx = parseInt(target.dataset.reorderIdx, 10);
      if (!isNaN(toIdx)) {
        dragContext.overIndex = toIdx;
        if (toIdx !== dragContext.fromIndex) target.classList.add('drag-target');
      }
    }
  });

  const finishDrag = () => {
    clearTimer();
    if (!dragContext) return;
    const { type, fromIndex, overIndex } = dragContext;
    dragContext = null;
    document.querySelectorAll('.is-dragging, .drag-target').forEach(node => {
      node.classList.remove('is-dragging', 'drag-target');
    });

    if (fromIndex !== overIndex && overIndex >= 0) {
      el.dataset.justDragged = '1';
      setTimeout(() => { delete el.dataset.justDragged; }, 250);

      if (type === 'home') {
        const arr = appState.homeCardOrder;
        const [moved] = arr.splice(fromIndex, 1);
        arr.splice(overIndex, 0, moved);
        persistState();
        renderHome();
      } else if (type === 'kader' && isCurrentUserAdmin()) {
        const arr = appState.players;
        const [moved] = arr.splice(fromIndex, 1);
        arr.splice(overIndex, 0, moved);
        persistState();
        renderKader();
      } else if (type === 'kasse') {
        const arr = appState.kasse.attendees;
        const [moved] = arr.splice(fromIndex, 1);
        arr.splice(overIndex, 0, moved);
        persistState();
        renderKasse();
      }
      showToast('Reihenfolge gespeichert');
    }
  };

  el.addEventListener('pointerup', finishDrag);
  el.addEventListener('pointercancel', finishDrag);
}

/* ============================================================================
   TURNIER-MODUL INITIALISIEREN
   ============================================================================ */
const turnierModule = createTurnierModule({
  getState: () => appState,
  ui,
  persistState,
  esc,
  fmtDate,
  offsetISO,
  showToast,
  openModal,
  closeModal
});

/* ============================================================================
   NAVIGATION & VIEW-STEUERUNG
   ============================================================================ */
function switchView(viewName) {
  ui.view = viewName;
  ['home', 'spielplan', 'kader', 'turnier', 'kasse'].forEach(v => {
    document.getElementById('view-' + v).classList.toggle('hidden', v !== viewName);
  });
  document.querySelectorAll('.bnav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.getElementById('appScrollRoot').scrollTop = 0;
  renderActiveView();
}

function renderActiveView() {
  updateHeaderUserBadge();
  if (ui.view === 'home') renderHome();
  else if (ui.view === 'spielplan') renderSpielplan();
  else if (ui.view === 'kader') renderKader();
  else if (ui.view === 'turnier') turnierModule.renderTurnier();
  else if (ui.view === 'kasse') renderKasse();
}

/* ============================================================================
   TERMINE (EINZELN & SERIEN-/MEHRFACH-GENERATOR + ABSTIMMUNG)
   ============================================================================ */
function getCategoryBadgeHtml(cat) {
  const c = String(cat || 'Termin').toLowerCase();
  if (c.includes('train')) return '<span class="badge badge-green">🎯 Training</span>';
  if (c.includes('turn')) return '<span class="badge badge-gold">🏆 Turnier</span>';
  if (c.includes('verein') || c.includes('feier') || c.includes('abend')) return '<span class="badge badge-gold">🍻 Vereinsabend</span>';
  return `<span class="badge badge-muted">📆 ${esc(cat || 'Termin')}</span>`;
}

function castAppointmentVote(aptId, status) {
  if (!ui.currentUser) {
    openUserSelectionModal();
    return;
  }
  const apt = (appState.appointments || []).find(a => a.id === aptId);
  if (!apt) return;
  if (!apt.votes) apt.votes = {};
  if (apt.votes[ui.currentUser] === status) {
    delete apt.votes[ui.currentUser];
  } else {
    apt.votes[ui.currentUser] = status;
  }
  persistState();
  renderHome();
  checkVotingReminders();
  showToast('Termin-Rückmeldung gespeichert');
}

function toggleAppointmentExpand(aptId) {
  ui.expandedAppointments[aptId] = !ui.expandedAppointments[aptId];
  renderHome();
}

function togglePastAppointmentsDrawer() {
  ui.pastAppointmentsExpanded = !ui.pastAppointmentsExpanded;
  renderHome();
}

function addAppointmentComment(aptId) {
  if (!ui.currentUser) {
    openUserSelectionModal();
    return;
  }
  const inp = document.getElementById('apt-comm-' + aptId);
  const text = (inp?.value || '').trim();
  if (!text) return;
  const apt = (appState.appointments || []).find(a => a.id === aptId);
  if (!apt) return;
  if (!Array.isArray(apt.comments)) apt.comments = [];
  apt.comments.push({ author: ui.currentUser, text });
  if (inp) inp.value = '';
  persistState();
  renderHome();
}

function renderAppointmentCardHtml(apt) {
  const votes = apt.votes || {};
  const yesList = Object.entries(votes).filter(([, v]) => v === 'yes').map(([k]) => k);
  const maybeList = Object.entries(votes).filter(([, v]) => v === 'maybe').map(([k]) => k);
  const noList = Object.entries(votes).filter(([, v]) => v === 'no').map(([k]) => k);
  const myVote = ui.currentUser ? (votes[ui.currentUser] || '') : '';
  const expanded = Boolean(ui.expandedAppointments[apt.id]);
  const admin = isCurrentUserAdmin();

  return `
    <div class="event-card">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            ${getCategoryBadgeHtml(apt.category)}
            <span style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">
              ${fmtDate(apt.date)} · ${esc(apt.time || '19:30')}
            </span>
            ${apt.location ? `<span class="badge badge-muted">📍 ${esc(apt.location)}</span>` : ''}
          </div>
          <div style="font-weight:900; font-size:0.96rem; margin-top:4px;">${esc(apt.title)}</div>
          ${apt.note ? `<div style="font-size:0.8rem; color:var(--text-muted); margin-top:2px;">${esc(apt.note)}</div>` : ''}
        </div>
        ${admin ? `
          <div style="display:flex; gap:4px;">
            <button type="button" class="btn btn-ghost btn-sm" onclick="openEditAppointmentModal('${apt.id}')">✏️</button>
            <button type="button" class="btn btn-red btn-sm" onclick="deleteAppointment('${apt.id}')">✕</button>
          </div>
        ` : ''}
      </div>

      <div class="vote-row">
        <button type="button" class="vote-btn ${myVote === 'yes' ? 'active-yes' : ''}" onclick="castAppointmentVote('${apt.id}', 'yes')">✓ Dabei (${yesList.length})</button>
        <button type="button" class="vote-btn ${myVote === 'maybe' ? 'active-maybe' : ''}" onclick="castAppointmentVote('${apt.id}', 'maybe')">? Unsicher (${maybeList.length})</button>
        <button type="button" class="vote-btn ${myVote === 'no' ? 'active-no' : ''}" onclick="castAppointmentVote('${apt.id}', 'no')">✕ Raus (${noList.length})</button>
      </div>

      <div style="margin-top:8px;">
        <button type="button" class="btn btn-ghost btn-sm" onclick="toggleAppointmentExpand('${apt.id}')">
          ${expanded ? '▲ Details ausblenden' : `▼ Teilnehmer & Kommentare (${(apt.comments || []).length})`}
        </button>
      </div>

      ${expanded ? `
        <div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--border); font-size:0.8rem;">
          <div style="margin-bottom:4px;"><strong style="color:#86efac;">Dabei:</strong> ${yesList.length ? esc(yesList.join(', ')) : '–'}</div>
          <div style="margin-bottom:4px;"><strong style="color:var(--gold);">Unsicher:</strong> ${maybeList.length ? esc(maybeList.join(', ')) : '–'}</div>
          <div style="margin-bottom:8px;"><strong style="color:#fca5a5;">Raus:</strong> ${noList.length ? esc(noList.join(', ')) : '–'}</div>
          ${(apt.comments || []).map(c => `<div style="margin-bottom:4px;"><strong>${esc(c.author)}:</strong> ${esc(c.text)}</div>`).join('')}
          <div style="display:flex; gap:6px; margin-top:6px;">
            <input type="text" id="apt-comm-${apt.id}" placeholder="Kommentar zum Termin..." onkeydown="if(event.key==='Enter') addAppointmentComment('${apt.id}')" />
            <button type="button" class="btn btn-green btn-sm" onclick="addAppointmentComment('${apt.id}')">+</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function openEditAppointmentModal(aptId = '') {
  if (!isCurrentUserAdmin()) return;
  const apt = aptId
    ? (appState.appointments || []).find(a => a.id === aptId)
    : {
        id: 'apt-' + Date.now(),
        title: '',
        date: offsetISO(3),
        time: '19:30',
        location: 'Clubheim Am Rosengarten',
        category: 'Training',
        note: '',
        votes: {},
        comments: []
      };

  openModal(`
    <h3 style="margin:0 0 10px;">${aptId ? '✏️ Termin bearbeiten' : '📆 Einzelnen Termin anlegen'}</h3>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="apt-ed-title">Titel</label>
        <input type="text" id="apt-ed-title" value="${esc(apt.title || '')}" placeholder="z. B. Mannschaftstraining / Vereinsabend / Feier" />
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="apt-ed-date">Datum</label>
          <input type="date" id="apt-ed-date" value="${esc(apt.date || offsetISO(3))}" />
        </div>
        <div>
          <label class="field-label" for="apt-ed-time">Uhrzeit</label>
          <input type="text" id="apt-ed-time" value="${esc(apt.time || '19:30')}" placeholder="19:30" />
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="apt-ed-cat">Kategorie</label>
          <select id="apt-ed-cat">
            ${['Training', 'Vereinsabend', 'Turnier', 'Feier', 'Sonstiges'].map(cat => `<option value="${cat}" ${apt.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="field-label" for="apt-ed-loc">Ort</label>
          <input type="text" id="apt-ed-loc" value="${esc(apt.location || '')}" placeholder="Clubheim..." />
        </div>
      </div>
      <div>
        <label class="field-label" for="apt-ed-note">Zusatzinfo (optional)</label>
        <input type="text" id="apt-ed-note" value="${esc(apt.note || '')}" placeholder="z. B. Kasse / Boards / Mitbringsel..." />
      </div>
      <div style="display:flex; justify-content:space-between; gap:8px; margin-top:6px;">
        ${aptId ? `<button type="button" class="btn btn-red" onclick="deleteAppointment('${apt.id}'); closeModal();">Löschen</button>` : '<span></span>'}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
          <button type="button" class="btn btn-gold" onclick="saveAppointmentModal('${apt.id}', ${Boolean(aptId)})">Speichern</button>
        </div>
      </div>
    </div>
  `);
}

function saveAppointmentModal(id, isExisting) {
  if (!isCurrentUserAdmin()) return;
  const title = (document.getElementById('apt-ed-title')?.value || '').trim();
  if (!title) {
    showToast('Bitte einen Titel eingeben');
    return;
  }
  const data = {
    title,
    date: document.getElementById('apt-ed-date')?.value || offsetISO(3),
    time: (document.getElementById('apt-ed-time')?.value || '').trim() || '19:30',
    category: document.getElementById('apt-ed-cat')?.value || 'Training',
    location: (document.getElementById('apt-ed-loc')?.value || '').trim(),
    note: (document.getElementById('apt-ed-note')?.value || '').trim()
  };

  if (isExisting) {
    const apt = (appState.appointments || []).find(a => a.id === id);
    if (apt) Object.assign(apt, data);
  } else {
    appState.appointments.unshift({
      id,
      ...data,
      votes: {},
      comments: [],
      createdBy: ui.currentUser || 'Admin',
      createdAt: nowTimeLabel()
    });
    if (appState.notifConfig?.enabled && appState.notifConfig?.appointments !== false) {
      triggerAppNotification('📆 Neuer Termin', `${title} (${fmtDate(data.date)})`, { sendRemotePush: true });
    }
  }

  persistState();
  closeModal();
  renderHome();
  updateHeaderNotifDot();
  showToast('Termin gespeichert');
}

function deleteAppointment(id) {
  if (!isCurrentUserAdmin()) return;
  appState.appointments = (appState.appointments || []).filter(a => a.id !== id);
  persistState();
  renderHome();
  updateHeaderNotifDot();
  showToast('Termin gelöscht');
}

function openGenerateAppointmentsModal() {
  if (!isCurrentUserAdmin()) return;
  openModal(`
    <h3 style="margin:0 0 8px;">⚡ Mehrere Termine anlegen</h3>
    <p style="font-size:0.8rem; color:var(--text-muted); margin:0 0 12px;">
      Erstelle eine Serie (z. B. wöchentliches Training) oder gib mehrere beliebige Einzeldaten auf einmal ein.
    </p>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="gen-apt-mode">Erstellungs-Modus</label>
        <select id="gen-apt-mode" onchange="toggleGenAptMode(this.value)">
          <option value="series" selected>🔁 Termin-Serie (wöchentlich / 14-tägig / monatlich)</option>
          <option value="custom">📝 Freie Datumsliste (mehrere Einzeldaten)</option>
        </select>
      </div>
      <div>
        <label class="field-label" for="gen-apt-title">Titel</label>
        <input type="text" id="gen-apt-title" value="Mannschaftstraining" placeholder="z. B. Mannschaftstraining / Vereinsabend" />
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label" for="gen-apt-cat">Kategorie</label>
          <select id="gen-apt-cat">
            <option value="Training">Training</option>
            <option value="Vereinsabend">Vereinsabend</option>
            <option value="Turnier">Turnier</option>
            <option value="Feier">Feier</option>
            <option value="Sonstiges">Sonstiges</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="gen-apt-time">Uhrzeit</label>
          <input type="text" id="gen-apt-time" value="19:30" placeholder="19:30" />
        </div>
      </div>
      <div>
        <label class="field-label" for="gen-apt-loc">Ort</label>
        <input type="text" id="gen-apt-loc" value="Clubheim Am Rosengarten" placeholder="Clubheim..." />
      </div>
      <div>
        <label class="field-label" for="gen-apt-note">Zusatzinfo (optional)</label>
        <input type="text" id="gen-apt-note" placeholder="z. B. Boards ab 19:00 Uhr offen" />
      </div>

      <div id="gen-apt-series-fields" style="display:grid; gap:10px;">
        <div class="grid-2">
          <div>
            <label class="field-label" for="gen-apt-start">Startdatum</label>
            <input type="date" id="gen-apt-start" value="${offsetISO(3)}" />
          </div>
          <div>
            <label class="field-label" for="gen-apt-count">Anzahl Termine</label>
            <input type="number" id="gen-apt-count" min="2" max="24" value="4" />
          </div>
        </div>
        <div>
          <label class="field-label" for="gen-apt-interval">Wiederholung</label>
          <select id="gen-apt-interval">
            <option value="weekly">Wöchentlich (+7 Tage)</option>
            <option value="biweekly">Alle 2 Wochen (+14 Tage)</option>
            <option value="monthly">Monatlich (gleicher Tag im Monat)</option>
          </select>
        </div>
      </div>

      <div id="gen-apt-custom-fields" class="hidden">
        <label class="field-label" for="gen-apt-dates">Daten (eine Zeile pro Datum, z. B. 22.01.2027 oder 2027-01-22)</label>
        <textarea id="gen-apt-dates" rows="4" placeholder="15.01.2027&#10;22.01.2027&#10;05.02.2027"></textarea>
      </div>

      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-gold" onclick="confirmGenerateAppointments()">Termine erstellen</button>
      </div>
    </div>
  `);
}

function toggleGenAptMode(mode) {
  const seriesBox = document.getElementById('gen-apt-series-fields');
  const customBox = document.getElementById('gen-apt-custom-fields');
  if (seriesBox) seriesBox.classList.toggle('hidden', mode !== 'series');
  if (customBox) customBox.classList.toggle('hidden', mode !== 'custom');
}

function parseFlexibleDateLine(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const de = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (de) {
    return `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
  }
  return '';
}

function confirmGenerateAppointments() {
  if (!isCurrentUserAdmin()) return;
  const mode = document.getElementById('gen-apt-mode')?.value || 'series';
  const title = (document.getElementById('gen-apt-title')?.value || '').trim();
  const category = document.getElementById('gen-apt-cat')?.value || 'Training';
  const time = (document.getElementById('gen-apt-time')?.value || '').trim() || '19:30';
  const location = (document.getElementById('gen-apt-loc')?.value || '').trim();
  const note = (document.getElementById('gen-apt-note')?.value || '').trim();

  if (!title) {
    showToast('Bitte einen Titel eingeben');
    return;
  }

  const targetDates = [];
  if (mode === 'series') {
    const start = document.getElementById('gen-apt-start')?.value || offsetISO(3);
    const count = Math.max(2, Math.min(24, parseInt(document.getElementById('gen-apt-count')?.value || '4', 10) || 4));
    const interval = document.getElementById('gen-apt-interval')?.value || 'weekly';

    for (let i = 0; i < count; i++) {
      let d = start;
      if (interval === 'weekly') d = addDaysISO(start, i * 7);
      else if (interval === 'biweekly') d = addDaysISO(start, i * 14);
      else if (interval === 'monthly') d = addMonthsISO(start, i);
      targetDates.push(d);
    }
  } else {
    const rawText = document.getElementById('gen-apt-dates')?.value || '';
    rawText.split(/[\n,;]+/).forEach(line => {
      const iso = parseFlexibleDateLine(line);
      if (iso) targetDates.push(iso);
    });
  }

  if (targetDates.length === 0) {
    showToast('Bitte gültige Daten eingeben (z. B. 22.01.2027)');
    return;
  }

  const nowTs = Date.now();
  let createdCount = 0;
  targetDates.forEach((isoDate, idx) => {
    const exists = (appState.appointments || []).some(a => a.date === isoDate && a.title === title);
    if (exists) return;
    appState.appointments.unshift({
      id: `apt-${nowTs}-${idx}`,
      title,
      date: isoDate,
      time,
      category,
      location,
      note,
      votes: {},
      comments: [],
      createdBy: ui.currentUser || 'Admin',
      createdAt: nowTimeLabel()
    });
    createdCount++;
  });

  if (createdCount === 0) {
    showToast('Diese Termine existieren bereits!');
    return;
  }

  persistState();
  closeModal();
  renderHome();
  updateHeaderNotifDot();
  if (appState.notifConfig?.enabled && appState.notifConfig?.appointments !== false) {
    triggerAppNotification('📆 Neue Termine erstellt', `${createdCount}x ${title} hinzugefügt`, { sendRemotePush: true });
  } else {
    showToast(`${createdCount} Termine erstellt! 📆`);
  }
}

/* ============================================================================
   TAB 1: HOME (ANKÜNDIGUNGSFENSTER, BEGRÜSSUNG, GEBURTSTAGE, 1 NÄCHSTES SPIEL, TERMINE, PINNWAND, ÜBER UNS)
   ============================================================================ */
function renderBirthdayBoxHtml() {
  const upcoming = getUpcomingBirthdays(14);
  if (!upcoming.length) return '';

  return `
    <div class="card" style="border-color:var(--gold-border); background:var(--gold-bg);">
      <h2 class="card-title" style="margin-bottom:6px;">
        <span>🎂 Geburtstage</span>
        <span class="badge badge-gold">${upcoming.length}</span>
      </h2>
      <div style="display:grid; gap:6px;">
        ${upcoming.map(item => {
          const isToday = item.daysUntil === 0;
          const whenLabel = isToday
            ? '🎉 HEUTE!'
            : (item.daysUntil === 1 ? 'Morgen' : `In ${item.daysUntil} Tagen`);
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.84rem;">
              <div>
                <strong>${esc(item.player.name)}</strong>
                <span style="color:var(--text-muted); font-size:0.76rem;"> · ${esc(formatBirthdayDisplay(item.player.birthday))}</span>
              </div>
              <span class="badge ${isToday ? 'badge-green' : 'badge-gold'}">${whenLabel}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderAnnouncementHtml(admin) {
  const ann = appState.announcement;
  if (!ann || !ann.active || (!ann.title && !ann.text)) {
    if (!admin) return '';
    return `
      <div class="ann-admin-empty">
        <div style="font-size:0.8rem; color:var(--text-muted);">
          <strong style="color:var(--gold);">📢 Offizielles Ankündigungsfenster</strong> · aktuell ausgeblendet
        </div>
        <button type="button" class="btn btn-gold btn-sm" onclick="openAnnouncementModal()">+ Ansage erstellen</button>
      </div>
    `;
  }

  const isImportant = ann.level === 'important';
  const isUnread = Boolean(ann.id) && getSeenAnnouncementId() !== ann.id;

  return `
    <div class="announcement-card ${isImportant ? 'is-important' : ''}">
      <div class="ann-header">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="badge ${isImportant ? 'badge-red' : 'badge-gold'}">
            ${isImportant ? '🚨 WICHTIGE ANSAGE' : '📢 OFFIZIELLE VEREINS-INFO'}
          </span>
          ${isUnread ? '<span class="ann-new-badge">NEU</span>' : ''}
        </div>
        ${admin ? `
          <div style="display:flex; gap:5px;">
            <button type="button" class="btn btn-ghost btn-sm" style="min-height:28px; padding:2px 8px;" onclick="openAnnouncementModal()">✏️</button>
            <button type="button" class="btn btn-red btn-sm" style="min-height:28px; padding:2px 8px;" onclick="hideAnnouncement()" title="Ankündigung ausblenden">✕</button>
          </div>
        ` : ''}
      </div>

      ${ann.title ? `<h3 class="ann-title">${esc(ann.title)}</h3>` : ''}
      ${ann.text ? `<p class="ann-body">${esc(ann.text)}</p>` : ''}

      <div class="ann-footer">
        <span>${ann.author ? `Von ${esc(ann.author)}` : 'Vereinsleitung'}${ann.updatedAt ? ` · ${esc(ann.updatedAt)}` : ''}</span>
        ${isUnread ? `<button type="button" class="btn btn-gold btn-sm" style="min-height:28px; padding:3px 10px;" onclick="markAnnouncementRead('${esc(ann.id)}')">✓ Gelesen</button>` : '<span>✓ Gelesen</span>'}
      </div>
    </div>
  `;
}

function openAnnouncementModal() {
  if (!isCurrentUserAdmin()) return;
  const ann = appState.announcement || { active: false, title: '', text: '', level: 'info' };

  openModal(`
    <h3 style="margin:0 0 10px;">📢 Offizielle Vereins-Ankündigung</h3>
    <p style="font-size:0.8rem; color:var(--text-muted); margin:0 0 12px;">
      Erscheint für alle Spieler prominent ganz oben auf der Startseite und im Benachrichtigungs-Center mit „NEU“-Markierung.
    </p>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="ann-ed-level">Dringlichkeit / Stil</label>
        <select id="ann-ed-level">
          <option value="info" ${ann.level !== 'important' ? 'selected' : ''}>📢 Offizielle Info (Gold)</option>
          <option value="important" ${ann.level === 'important' ? 'selected' : ''}>🚨 Wichtig / Eilmeldung (Rot-Gold)</option>
        </select>
      </div>
      <div>
        <label class="field-label" for="ann-ed-title">Überschrift</label>
        <input type="text" id="ann-ed-title" value="${esc(ann.title || '')}" placeholder="z. B. Trainingsausfall / Vereinsabend / Ligastart" />
      </div>
      <div>
        <label class="field-label" for="ann-ed-text">Nachricht</label>
        <textarea id="ann-ed-text" rows="4" placeholder="Offizielle Mitteilung an alle Los Dartos Spieler...">${esc(ann.text || '')}</textarea>
      </div>
      <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:4px;">
        ${ann.active ? `<button type="button" class="btn btn-red btn-sm" onclick="hideAnnouncement(); closeModal();">Ausblenden</button>` : '<span></span>'}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
          <button type="button" class="btn btn-gold" onclick="saveAnnouncement()">Veröffentlichen</button>
        </div>
      </div>
    </div>
  `);
}

function saveAnnouncement() {
  if (!isCurrentUserAdmin()) return;
  const title = (document.getElementById('ann-ed-title')?.value || '').trim();
  const text = (document.getElementById('ann-ed-text')?.value || '').trim();
  const level = document.getElementById('ann-ed-level')?.value || 'info';

  if (!title && !text) {
    showToast('Bitte Überschrift oder Text eingeben!');
    return;
  }

  const newId = 'ann-' + Date.now();
  appState.announcement = {
    active: true,
    id: newId,
    title,
    text,
    level,
    author: ui.currentUser || 'Admin',
    updatedAt: nowTimeLabel()
  };

  try {
    localStorage.setItem(SEEN_ANN_KEY, newId);
  } catch (e) {}

  persistState();
  closeModal();
  renderHome();
  updateHeaderNotifDot();

  if (appState.notifConfig?.enabled !== false && appState.notifConfig?.announcements !== false) {
    triggerAppNotification(
      level === 'important' ? '🚨 Wichtige Vereins-Ansage' : '📢 Neue Vereins-Ankündigung',
      title || text.slice(0, 80),
      { sendRemotePush: true }
    );
  } else {
    showToast('Offizielle Ankündigung veröffentlicht! 📢');
  }
}

function hideAnnouncement() {
  if (!isCurrentUserAdmin()) return;
  if (!appState.announcement) appState.announcement = {};
  appState.announcement.active = false;
  persistState();
  renderHome();
  updateHeaderNotifDot();
  showToast('Ankündigung ausgeblendet');
}

function renderHome() {
  const firstName = ui.currentUser ? ui.currentUser.split(' ')[0] : 'Dartfreund';
  document.getElementById('home-greeting').textContent = `Hallo ${firstName}! 🎯`;

  const hhedlRow = (appState.tableHhedl || []).find(r => (r.team || '').toLowerCase().includes('los dartos'));
  const edelRow = (appState.tableEdel || []).find(r => (r.team || '').toLowerCase().includes('los dartos'));
  const openPokalCount = appState.events.filter(e => e.league === 'pokal' && !isPastEvent(e)).length;

  document.getElementById('home-rank-badges').innerHTML = `
    <button type="button" class="rank-pill" onclick="switchView('spielplan'); setScheduleSubView('table');">
      <span class="rank-pill-label">🎯 HHEDL · 3A</span>
      <span class="rank-pill-val">${hhedlRow ? `Platz ${hhedlRow.rank} (${hhedlRow.points} Pkt)` : 'Tabelle öffnen'}</span>
    </button>
    <button type="button" class="rank-pill" onclick="switchView('spielplan'); setScheduleSubView('table');">
      <span class="rank-pill-label">🏆 EDEL</span>
      <span class="rank-pill-val">${edelRow ? `Platz ${edelRow.rank} (${edelRow.points} Pkt)` : 'Tabelle öffnen'}</span>
    </button>
    <button type="button" class="rank-pill" onclick="switchView('spielplan'); setScheduleSubView('schedule'); setLeagueFilter('pokal');">
      <span class="rank-pill-label">🏆 POKAL</span>
      <span class="rank-pill-val">${openPokalCount > 0 ? `${openPokalCount} ${openPokalCount === 1 ? 'Spiel' : 'Spiele'} offen` : 'Pokal öffnen'}</span>
    </button>
  `;

  const admin = isCurrentUserAdmin();
  const openReminders = getOpenReminderEvents();
  const remWrap = document.getElementById('home-reminder-banner');

  let topBannersHtml = renderAnnouncementHtml(admin) + renderBirthdayBoxHtml();

  if (openReminders.length > 0) {
    const ev = openReminders.sort((a, b) => a.date.localeCompare(b.date))[0];
    topBannersHtml += `
      <div class="card" style="border-color:var(--gold); background:var(--gold-bg); display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div>
          <div style="font-weight:900; color:var(--gold-bright); font-size:0.86rem;">⏰ Abstimmung offen (${openReminders.length})</div>
          <div style="font-size:0.82rem;">${fmtDate(ev.date)} vs. <strong>${esc(ev.opponent)}</strong> (${ev.league.toUpperCase()})</div>
        </div>
        <button type="button" class="btn btn-gold btn-sm" onclick="switchView('spielplan')">Jetzt abstimmen</button>
      </div>
    `;
  }
  remWrap.innerHTML = topBannersHtml;

  const container = document.getElementById('home-cards-container');
  container.innerHTML = '';
  const nextGame = appState.events
    .filter(e => !isPastEvent(e))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 1);

  const upcomingApts = (appState.appointments || [])
    .filter(a => !isPastAppointment(a))
    .sort((a, b) => a.date.localeCompare(b.date));
  const pastApts = (appState.appointments || [])
    .filter(a => isPastAppointment(a))
    .sort((a, b) => b.date.localeCompare(a.date));

  appState.homeCardOrder.forEach((cardKey, idx) => {
    const cardEl = document.createElement('div');
    cardEl.className = 'card';
    cardEl.dataset.reorderType = 'home';
    cardEl.dataset.reorderIdx = String(idx);

    if (cardKey === 'games') {
      cardEl.innerHTML = `
        <h2 class="card-title">
          <span>📅 Nächstes Spiel &amp; Abstimmung</span>
          <button type="button" class="btn btn-ghost btn-sm" onclick="switchView('spielplan')">Spielplan →</button>
        </h2>
        ${nextGame.length === 0
          ? '<div style="font-size:0.84rem; color:var(--text-muted);">Kein anstehendes Spiel eingetragen. Tippe oben auf 🔄 zum Aktualisieren.</div>'
          : nextGame.map(ev => renderEventCardHtml(ev, true, 'home')).join('')}
      `;
    } else if (cardKey === 'appointments') {
      cardEl.innerHTML = `
        <h2 class="card-title">
          <span>📆 Anstehende Termine (${upcomingApts.length})</span>
          ${admin ? `
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-ghost btn-sm" onclick="openEditAppointmentModal('')">+ Termin</button>
              <button type="button" class="btn btn-gold btn-sm" onclick="openGenerateAppointmentsModal()">⚡ Mehrere</button>
            </div>
          ` : ''}
        </h2>
        ${upcomingApts.length === 0
          ? `<div style="font-size:0.84rem; color:var(--text-muted);">Aktuell keine anstehenden Termine eingetragen.${admin ? ' Über „+ Termin“ oder „⚡ Mehrere“ kannst du Termine anlegen.' : ''}</div>`
          : upcomingApts.map(apt => renderAppointmentCardHtml(apt)).join('')}
        ${pastApts.length > 0 ? `
          <div style="margin-top:10px; padding-top:10px; border-top:1px solid var(--border);">
            <button type="button" class="btn btn-ghost btn-sm" onclick="togglePastAppointmentsDrawer()">
              ${ui.pastAppointmentsExpanded ? '▲ Vergangene Termine ausblenden' : `▼ Vergangene Termine (${pastApts.length})`}
            </button>
            ${ui.pastAppointmentsExpanded
              ? `<div style="margin-top:8px;">${pastApts.slice(0, 6).map(apt => renderAppointmentCardHtml(apt)).join('')}</div>`
              : ''}
          </div>
        ` : ''}
      `;
    } else if (cardKey === 'pinboard') {
      cardEl.innerHTML = `
        <h2 class="card-title">
          <span>📌 Mannschafts-Pinnwand</span>
          <span class="badge badge-muted">${appState.pinboard.length}</span>
        </h2>
        <div style="display:flex; gap:6px; margin-bottom:10px;">
          <input type="text" id="home-pin-input" placeholder="Nachricht an die Mannschaft..." onkeydown="if(event.key==='Enter') addPinboardPost()" />
          <button type="button" class="btn btn-green" onclick="addPinboardPost()">Senden</button>
        </div>
        ${appState.pinboard.length === 0
          ? '<div style="font-size:0.82rem; color:var(--text-muted);">Noch keine Pinnwand-Einträge vorhanden.</div>'
          : appState.pinboard.slice(0, 8).map(post => `
            <div class="pin-post">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
                <strong style="font-size:0.82rem; color:var(--gold);">${esc(post.author)}</strong>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span style="font-size:0.7rem; color:var(--text-dim);">${esc(post.timeLabel || '')}</span>
                  ${(admin || post.author === ui.currentUser)
                    ? `<button type="button" class="btn btn-red btn-sm" style="min-height:24px; padding:1px 6px;" onclick="deletePinboardPost('${post.id}')">✕</button>`
                    : ''}
                </div>
              </div>
              <div style="font-size:0.88rem; white-space:pre-line;">${esc(post.text)}</div>
            </div>
          `).join('')}
      `;
    } else if (cardKey === 'about') {
      const photos = (appState.aboutUs?.photos || [])
        .map((entry, pIdx) => ({ entry, pIdx, src: getAboutPhotoSrc(entry) }))
        .filter(item => item.src);
      cardEl.innerHTML = `
        <h2 class="card-title">
          <span>🎯 Über uns – Los Dartos</span>
          ${admin ? `
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" onclick="openEditAboutModal()">✏️ Text</button>
              <label class="btn btn-gold btn-sm" style="cursor:pointer;">
                📷 Foto
                <input type="file" accept="image/*" style="display:none;" onchange="uploadAboutPhoto(event)" />
              </label>
            </div>
          ` : ''}
        </h2>
        <p style="margin:0; font-size:0.86rem; color:var(--text-muted); white-space:pre-line;">${esc(appState.aboutUs?.text || '')}</p>
        ${photos.length > 0 ? `
          <div class="about-photo-grid">
            ${photos.map(item => `
              <div class="about-photo-item">
                <img src="${item.src}" alt="Los Dartos Foto" />
                ${admin ? `<button type="button" class="btn btn-red-solid btn-sm" style="position:absolute; top:4px; right:4px; min-height:26px; padding:2px 7px;" onclick="deleteAboutPhoto(${item.pIdx})">✕</button>` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    }

    attachLongPressReorder(cardEl, 'home', idx);
    container.appendChild(cardEl);
  });
}

function addPinboardPost() {
  if (!ui.currentUser) {
    openUserSelectionModal();
    return;
  }
  const inp = document.getElementById('home-pin-input');
  const text = (inp.value || '').trim();
  if (!text) return;

  const now = new Date();
  const timeLabel = `${fmtDate(offsetISO(0))} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  appState.pinboard.unshift({
    id: 'pin-' + Date.now(),
    author: ui.currentUser,
    text,
    timeLabel,
    userCreated: true
  });
  inp.value = '';
  persistState();
  renderHome();

  if (appState.notifConfig?.enabled !== false && appState.notifConfig?.pinboard !== false) {
    triggerAppNotification(
      '📌 Neue Pinnwand-Nachricht',
      `${ui.currentUser}: ${text.slice(0, 80)}`,
      { sendRemotePush: true }
    );
  } else {
    showToast('Auf der Pinnwand veröffentlicht!');
  }
}

function deletePinboardPost(id) {
  const post = appState.pinboard.find(p => p.id === id);
  if (!post) return;
  if (!isCurrentUserAdmin() && post.author !== ui.currentUser) return;
  appState.pinboard = appState.pinboard.filter(p => p.id !== id);
  persistState();
  renderHome();
}

function openEditAboutModal() {
  if (!isCurrentUserAdmin()) return;
  openModal(`
    <h3 style="margin:0 0 10px;">✏️ „Über uns“-Text bearbeiten</h3>
    <textarea id="about-edit-textarea" rows="5">${esc(appState.aboutUs?.text || '')}</textarea>
    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px;">
      <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
      <button type="button" class="btn btn-gold" onclick="saveAboutText()">Speichern</button>
    </div>
  `);
}

function saveAboutText() {
  if (!isCurrentUserAdmin()) return;
  appState.aboutUs.text = document.getElementById('about-edit-textarea').value.trim();
  persistState();
  closeModal();
  renderHome();
  showToast('Über-uns-Text gespeichert');
}

async function uploadAboutPhoto(event) {
  if (!isCurrentUserAdmin()) return;
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (!Array.isArray(appState.aboutUs.photos)) appState.aboutUs.photos = [];
    if (appState.aboutUs.photos.length >= 6) {
      showToast('Maximal 6 Fotos im „Über uns“-Bereich möglich');
      return;
    }
    const compressed = await compressImageFile(file, 480, 0.72);
    const mediaId = 'about_' + Date.now();
    await saveMediaDoc(mediaId, compressed);
    appState.aboutUs.photos.push(mediaId);
    persistState();
    renderHome();
    showToast('Foto sicher in der Cloud gespeichert!');
  } catch (e) {
    showToast('Foto konnte nicht verarbeitet werden');
  }
}

async function deleteAboutPhoto(idx) {
  if (!isCurrentUserAdmin()) return;
  const [removed] = appState.aboutUs.photos.splice(idx, 1);
  if (typeof removed === 'string' && !removed.startsWith('data:')) {
    await deleteMediaDoc(removed);
  }
  persistState();
  renderHome();
}

/* ============================================================================
   TAB 2: SPIELPLAN, POKAL, GEGNER-INFOS, ABSTIMMUNGEN & TABELLE
   ============================================================================ */
function setScheduleSubView(sub) {
  ui.scheduleSubView = sub;
  renderSpielplan();
}

function setLeagueFilter(lg) {
  ui.leagueFilter = lg;
  renderSpielplan();
}

function togglePastEventsDrawer() {
  ui.pastEventsExpanded = !ui.pastEventsExpanded;
  renderSpielplan();
}

function openOpponentInfoModal(opponentName, isHome = false) {
  if (!isCurrentUserAdmin()) return;
  const current = isHome
    ? { ...DEFAULT_HOME_VENUE, ...(appState.homeVenue || {}) }
    : { venue: '', address: '', captains: '', mapsUrl: '', hhedlUrl: '', ...(getTeamDirectoryEntry(opponentName) || {}) };

  const safeOpp = esc(opponentName).replace(/'/g, "\\'");
  openModal(`
    <h3 style="margin:0 0 6px;">📍 ${isHome ? 'Heimspiel-Ort (Los Dartos)' : `Gegner-Infos: ${esc(opponentName)}`}</h3>
    <p style="font-size:0.78rem; color:var(--text-muted); margin:0 0 12px;">
      ${isHome
        ? 'Wird automatisch bei allen Heimspielen angezeigt.'
        : 'Wird automatisch bei allen Auswärtsspielen gegen diesen Gegner angezeigt.'}
    </p>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="opp-info-venue">Spielstätte / Lokal</label>
        <input type="text" id="opp-info-venue" value="${esc(current.venue || '')}" placeholder="z. B. Casa Portugal (Freitag)..." />
      </div>
      <div>
        <label class="field-label" for="opp-info-maps">Google-Maps-Link (optional)</label>
        <input type="url" id="opp-info-maps" value="${esc(current.mapsUrl || '')}" placeholder="https://maps.google.com/?q=..." />
      </div>
      <div>
        <label class="field-label" for="opp-info-address">Zusatz-Adresse (optional)</label>
        <input type="text" id="opp-info-address" value="${esc(current.address || '')}" placeholder="Straße Nr., PLZ Ort" />
      </div>
      <div>
        <label class="field-label" for="opp-info-captains">Ansprechpartner / Kapitän(e)</label>
        <input type="text" id="opp-info-captains" value="${esc(current.captains || '')}" placeholder="Kapitän / Co-Kapitän..." />
      </div>
      <div>
        <label class="field-label" for="opp-info-url">HHEDL / Liga-Link (optional)</label>
        <input type="url" id="opp-info-url" value="${esc(current.hhedlUrl || '')}" placeholder="https://www.hhedl.de/team_stats.php?..." />
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-gold" onclick="saveOpponentInfoModal('${safeOpp}', ${Boolean(isHome)})">Speichern</button>
      </div>
    </div>
  `);
}

function saveOpponentInfoModal(opponentName, isHome = false) {
  if (!isCurrentUserAdmin()) return;
  const info = {
    venue: (document.getElementById('opp-info-venue')?.value || '').trim(),
    mapsUrl: (document.getElementById('opp-info-maps')?.value || '').trim(),
    address: (document.getElementById('opp-info-address')?.value || '').trim(),
    captains: (document.getElementById('opp-info-captains')?.value || '').trim(),
    hhedlUrl: (document.getElementById('opp-info-url')?.value || '').trim()
  };

  if (isHome) {
    appState.homeVenue = info;
  } else {
    if (!appState.teamDirectory) appState.teamDirectory = {};
    appState.teamDirectory[opponentName] = info;
  }

  persistState();
  closeModal();
  renderActiveView();
  showToast('Spielort- & Gegner-Infos gespeichert! 📍');
}

function openEditPokalMetaModal() {
  if (!isCurrentUserAdmin()) return;
  const meta = appState.pokalMeta || { competitionName: 'HHEDL Pokal', note: '' };
  openModal(`
    <h3 style="margin:0 0 10px;">🏆 Pokal-Infos bearbeiten</h3>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="pokal-meta-name">Wettbewerbsname</label>
        <input type="text" id="pokal-meta-name" value="${esc(meta.competitionName || 'HHEDL Pokal')}" />
      </div>
      <div>
        <label class="field-label" for="pokal-meta-note">Hinweis / Pokal-Regeln</label>
        <textarea id="pokal-meta-note" rows="3">${esc(meta.note || '')}</textarea>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-gold" onclick="savePokalMeta()">Speichern</button>
      </div>
    </div>
  `);
}

function savePokalMeta() {
  if (!isCurrentUserAdmin()) return;
  appState.pokalMeta = {
    competitionName: (document.getElementById('pokal-meta-name')?.value || '').trim() || 'HHEDL Pokal',
    note: (document.getElementById('pokal-meta-note')?.value || '').trim()
  };
  persistState();
  closeModal();
  renderSpielplan();
  showToast('Pokal-Infos gespeichert');
}

function renderPokalOverviewCardHtml() {
  const pokalEvents = appState.events
    .filter(e => e.league === 'pokal')
    .sort((a, b) => a.date.localeCompare(b.date));
  const openPokal = pokalEvents.filter(e => !isPastEvent(e));
  const playedPokal = pokalEvents.filter(e => isPastEvent(e));
  const wins = playedPokal.filter(e => evaluatePokalOutcome(e).status === 'win').length;
  const losses = playedPokal.filter(e => evaluatePokalOutcome(e).status === 'loss').length;
  const admin = isCurrentUserAdmin();
  const meta = appState.pokalMeta || { competitionName: 'HHEDL Pokal', note: '' };

  let statusBadge = '<span class="badge badge-muted">Noch kein Pokalspiel</span>';
  if (openPokal.length > 0) {
    statusBadge = `<span class="badge badge-gold">🔥 Aktiv · ${openPokal[0].roundLabel || 'Nächste Runde'}</span>`;
  } else if (losses > 0) {
    statusBadge = '<span class="badge badge-red">Ausgeschieden</span>';
  } else if (wins > 0) {
    statusBadge = `<span class="badge badge-green">✓ Weiter (${wins} ${wins === 1 ? 'Sieg' : 'Siege'})</span>`;
  }

  return `
    <div class="card" style="border-color:var(--gold-border);">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <div>
          <h2 class="card-title" style="margin:0;"><span>🏆 ${esc(meta.competitionName || 'HHEDL Pokal')}</span></h2>
          <div style="margin-top:4px; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${statusBadge}
            <span class="badge badge-muted">Gespielt: ${playedPokal.length} · Siege: ${wins} · Offen: ${openPokal.length}</span>
          </div>
        </div>
        ${admin ? `
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-sm" onclick="openEditPokalMetaModal()">✏️ Info</button>
            <button type="button" class="btn btn-gold btn-sm" onclick="openEditEventModal('', 'pokal')">+ Pokalspiel</button>
          </div>
        ` : ''}
      </div>
      ${meta.note ? `<p style="margin:0; font-size:0.8rem; color:var(--text-muted);">${esc(meta.note)}</p>` : ''}
    </div>
  `;
}

function renderPokalRoundsTableHtml() {
  const pokalEvents = appState.events
    .filter(e => e.league === 'pokal')
    .sort((a, b) => a.date.localeCompare(b.date));
  const admin = isCurrentUserAdmin();

  return `
    <div class="card" style="border-color:var(--gold-border);">
      <h2 class="card-title">
        <span>🏆 Pokal-Verlauf &amp; Rundenübersicht</span>
        ${admin ? `<button type="button" class="btn btn-gold btn-sm" onclick="openEditEventModal('', 'pokal')">+ Pokalspiel</button>` : ''}
      </h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Runde</th>
              <th>Datum</th>
              <th>Partie</th>
              <th class="num">Status</th>
            </tr>
          </thead>
          <tbody>
            ${pokalEvents.length === 0
              ? '<tr><td colspan="4">Noch keine Pokalspiele eingetragen.</td></tr>'
              : pokalEvents.map(ev => {
                  const outcome = evaluatePokalOutcome(ev);
                  const matchLabel = ev.isHome
                    ? `Los Dartos vs. ${ev.opponent}`
                    : `${ev.opponent} vs. Los Dartos`;
                  return `
                    <tr>
                      <td><strong>${esc(ev.roundLabel || 'Pokalrunde')}</strong></td>
                      <td>${esc(formatEventDateLabel(ev))}</td>
                      <td>${ev.isHome ? '🏠 ' : '🚌 '}${esc(matchLabel)}</td>
                      <td class="num"><span class="badge ${outcome.badgeClass}">${esc(outcome.label)}</span></td>
                    </tr>
                  `;
                }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function castVote(eventId, status) {
  if (!ui.currentUser) {
    openUserSelectionModal();
    return;
  }
  const ev = appState.events.find(e => e.id === eventId);
  if (!ev) return;
  if (!ev.votes) ev.votes = {};
  const removed = ev.votes[ui.currentUser] === status;
  if (removed) {
    delete ev.votes[ui.currentUser];
  } else {
    ev.votes[ui.currentUser] = status;
  }
  persistState();
  renderActiveView();
  checkVotingReminders();

  if (!removed && appState.notifConfig?.enabled !== false && appState.notifConfig?.votes !== false) {
    const statusLabel = status === 'yes' ? '✓ Dabei' : (status === 'maybe' ? '? Unsicher' : '✕ Raus');
    sendRemotePushNotification(
      '🎯 Spiel-Abstimmung',
      `${ui.currentUser}: ${statusLabel} für ${fmtDate(ev.date)} vs. ${ev.opponent}`
    );
  }
  showToast('Abstimmung gespeichert');
}

function toggleEventExpand(eventId) {
  ui.expandedEvents[eventId] = !ui.expandedEvents[eventId];
  renderActiveView();
}

function addEventComment(eventId) {
  if (!ui.currentUser) {
    openUserSelectionModal();
    return;
  }
  const activeEl = document.activeElement;
  const activeId = activeEl && activeEl.id ? activeEl.id : '';
  const inp = activeId.startsWith('ev-comm-') ? activeEl : document.getElementById('ev-comm-' + eventId);
  const text = (inp?.value || '').trim();
  if (!text) return;
  const ev = appState.events.find(e => e.id === eventId);
  if (!ev) return;
  if (!Array.isArray(ev.comments)) ev.comments = [];
  ev.comments.push({ author: ui.currentUser, text });
  if (inp) inp.value = '';
  persistState();
  renderActiveView();
}

function getLeagueBadgeHtml(league) {
  if (league === 'pokal') return '<span class="badge badge-gold">🏆 POKAL</span>';
  if (league === 'edel') return '<span class="badge badge-gold">EDEL</span>';
  return '<span class="badge badge-green">HHEDL</span>';
}

function renderEventCardHtml(ev, allowExpand = true, prefix = 'ev') {
  const votes = ev.votes || {};
  const yesList = Object.entries(votes).filter(([, v]) => v === 'yes').map(([k]) => k);
  const maybeList = Object.entries(votes).filter(([, v]) => v === 'maybe').map(([k]) => k);
  const noList = Object.entries(votes).filter(([, v]) => v === 'no').map(([k]) => k);
  const myVote = ui.currentUser ? (votes[ui.currentUser] || '') : '';
  const expanded = Boolean(ui.expandedEvents[ev.id]);
  const admin = isCurrentUserAdmin();
  const commInputId = `ev-comm-${prefix}-${ev.id}`;
  const pokalOutcome = ev.league === 'pokal' && ev.score ? evaluatePokalOutcome(ev) : null;
  const loc = getMatchLocationInfo(ev);
  const hasLocInfo = Boolean(loc.venue || loc.address || loc.captains || loc.hhedlUrl || loc.mapsUrl);
  const safeOpp = esc(ev.opponent).replace(/'/g, "\\'");

  return `
    <div class="event-card" ${ev.league === 'pokal' ? 'style="border-color:var(--gold-border);"' : ''}>
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
        <div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            ${getLeagueBadgeHtml(ev.league)}
            ${ev.roundLabel ? `<span class="badge badge-muted">${esc(ev.roundLabel)}</span>` : ''}
            <span class="badge badge-muted">${ev.isHome ? '🏠 Heim' : '🚌 Auswärts'}</span>
            <span style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">${esc(formatEventDateLabel(ev))}</span>
          </div>
          <div style="font-weight:900; font-size:0.98rem; margin-top:4px;">
            ${ev.isHome ? `Los Dartos vs. ${esc(ev.opponent)}` : `${esc(ev.opponent)} vs. Los Dartos`}
          </div>
          ${ev.pokalDeadline ? `<div style="font-size:0.74rem; color:var(--gold); margin-top:2px;">⏳ Spielfrist: ${esc(ev.pokalDeadline)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          ${pokalOutcome
            ? `<span class="badge ${pokalOutcome.badgeClass}" style="font-size:0.82rem;">${esc(pokalOutcome.label)}</span>`
            : (ev.score ? `<span class="badge badge-gold" style="font-size:0.84rem;">${esc(ev.score)}</span>` : '')}
          ${admin ? `<button type="button" class="btn btn-ghost btn-sm" style="margin-top:4px;" onclick="openEditEventModal('${ev.id}')">⚙️</button>` : ''}
        </div>
      </div>

      <div class="tourney-box" style="margin:8px 0 0; padding:8px 10px; border-color:var(--border-light); font-size:0.78rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div style="min-width:0;">
            ${hasLocInfo ? `
              <div><strong>📍 ${esc(loc.venue || loc.address || 'Spielstätte')}</strong></div>
              ${loc.address ? `<div style="color:var(--text-muted); font-size:0.74rem;">${esc(loc.address)}</div>` : ''}
              ${loc.captains ? `<div style="color:var(--text-muted); font-size:0.74rem; margin-top:2px;">👑 Ansprechpartner: ${esc(loc.captains)}</div>` : ''}
            ` : `
              <span style="color:var(--text-dim);">📍 Spielstätte &amp; Infos noch nicht hinterlegt</span>
            `}
          </div>
          <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
            ${loc.mapsUrl ? `<a href="${esc(loc.mapsUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-green btn-sm" style="min-height:28px; padding:2px 8px; text-decoration:none;">🗺️ Maps</a>` : ''}
            ${loc.hhedlUrl ? `<a href="${esc(loc.hhedlUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-gold btn-sm" style="min-height:28px; padding:2px 8px; text-decoration:none;">🔗 HHEDL</a>` : ''}
            ${admin ? `<button type="button" class="btn btn-ghost btn-sm" style="min-height:28px; padding:2px 8px;" onclick="openOpponentInfoModal('${safeOpp}', ${Boolean(ev.isHome)})">✏️ Ort/Infos</button>` : ''}
          </div>
        </div>
      </div>

      <div class="vote-row">
        <button type="button" class="vote-btn ${myVote === 'yes' ? 'active-yes' : ''}" onclick="castVote('${ev.id}', 'yes')">✓ Dabei (${yesList.length})</button>
        <button type="button" class="vote-btn ${myVote === 'maybe' ? 'active-maybe' : ''}" onclick="castVote('${ev.id}', 'maybe')">? Unsicher (${maybeList.length})</button>
        <button type="button" class="vote-btn ${myVote === 'no' ? 'active-no' : ''}" onclick="castVote('${ev.id}', 'no')">✕ Raus (${noList.length})</button>
      </div>

      ${allowExpand ? `
        <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="toggleEventExpand('${ev.id}')">
            ${expanded ? '▲ Details ausblenden' : `▼ Teilnehmer & Kommentare (${(ev.comments || []).length})`}
          </button>
        </div>
        ${expanded ? `
          <div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--border); font-size:0.8rem;">
            <div style="margin-bottom:4px;"><strong style="color:#86efac;">Dabei:</strong> ${yesList.length ? esc(yesList.join(', ')) : '–'}</div>
            <div style="margin-bottom:4px;"><strong style="color:var(--gold);">Unsicher:</strong> ${maybeList.length ? esc(maybeList.join(', ')) : '–'}</div>
            <div style="margin-bottom:8px;"><strong style="color:#fca5a5;">Raus:</strong> ${noList.length ? esc(noList.join(', ')) : '–'}</div>
            ${(ev.comments || []).map(c => `<div style="margin-bottom:4px;"><strong>${esc(c.author)}:</strong> ${esc(c.text)}</div>`).join('')}
            <div style="display:flex; gap:6px; margin-top:6px;">
              <input type="text" id="${commInputId}" placeholder="Kommentar (z. B. Fahrgemeinschaft)..." onkeydown="if(event.key==='Enter') addEventComment('${ev.id}')" />
              <button type="button" class="btn btn-green btn-sm" onclick="addEventComment('${ev.id}')">+</button>
            </div>
          </div>
        ` : ''}
      ` : ''}
    </div>
  `;
}

function renderSpielplan() {
  document.getElementById('sp-sub-schedule').className = 'seg-btn ' + (ui.scheduleSubView === 'schedule' ? 'active' : '');
  document.getElementById('sp-sub-table').className = 'seg-btn ' + (ui.scheduleSubView === 'table' ? 'active' : '');

  ['all', 'hhedl', 'pokal', 'edel'].forEach(lg => {
    const el = document.getElementById('lg-filter-' + lg);
    if (el) el.className = 'chip ' + (ui.leagueFilter === lg ? 'selected' : '');
  });

  const adminControls = document.getElementById('sp-admin-controls');
  adminControls.innerHTML = isCurrentUserAdmin()
    ? `<div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-ghost btn-sm" onclick="openEditEventModal('', 'pokal')">+ Pokal</button>
        <button type="button" class="btn btn-gold btn-sm" onclick="openEditEventModal('')">+ Spiel</button>
      </div>`
    : '';

  const body = document.getElementById('spielplan-body');

  if (ui.scheduleSubView === 'schedule') {
    const filtered = appState.events.filter(e => ui.leagueFilter === 'all' || e.league === ui.leagueFilter);
    const upcoming = filtered.filter(e => !isPastEvent(e)).sort((a, b) => a.date.localeCompare(b.date));
    const past = filtered.filter(e => isPastEvent(e)).sort((a, b) => b.date.localeCompare(a.date));

    let html = '';
    if (ui.leagueFilter === 'pokal') {
      html += renderPokalOverviewCardHtml();
    }
    html += `
      <div class="card">
        <h2 class="card-title"><span>${ui.leagueFilter === 'pokal' ? '🏆 Anstehende Pokalspiele' : '🎯 Anstehende Spiele &amp; Abstimmung'} (${upcoming.length})</span></h2>
        ${upcoming.length === 0
          ? '<div style="font-size:0.84rem; color:var(--text-muted);">Aktuell keine anstehenden Spiele in dieser Auswahl.</div>'
          : upcoming.map(ev => renderEventCardHtml(ev, true, 'sp-up')).join('')}
      </div>
    `;

    if (past.length > 0) {
      html += `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
              <h2 class="card-title" style="margin:0;"><span>📜 Vergangene Spiele (${past.length})</span></h2>
              <div style="font-size:0.74rem; color:var(--text-muted);">Abgeschlossene Partien &amp; Ergebnisse zum Nachschlagen</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" onclick="togglePastEventsDrawer()">
              ${ui.pastEventsExpanded ? '▲ Einklappen' : `▼ Ausklappen (${past.length})`}
            </button>
          </div>
          ${ui.pastEventsExpanded
            ? `<div style="margin-top:12px;">${past.map(ev => renderEventCardHtml(ev, true, 'sp-past')).join('')}</div>`
            : ''}
        </div>
      `;
    }

    body.innerHTML = html;
  } else {
    let html = '';

    if (ui.leagueFilter === 'pokal') {
      html += renderPokalOverviewCardHtml();
      html += renderPokalRoundsTableHtml();
    }

    if (ui.leagueFilter === 'all' || ui.leagueFilter === 'hhedl') {
      html += `
        <div class="card">
          <h2 class="card-title"><span>🎯 Tabelle – HHEDL Staffel 3A</span></h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>#</th><th>Mannschaft</th><th class="num">Sp</th><th class="num">S/U/N</th><th class="num">Pkt</th></tr></thead>
              <tbody>
                ${(appState.tableHhedl || []).length === 0
                  ? '<tr><td colspan="5">Noch keine Tabellendaten geladen.</td></tr>'
                  : appState.tableHhedl.map(r => {
                      const isUs = (r.team || '').toLowerCase().includes('los dartos');
                      return `<tr style="${isUs ? 'background:var(--green-bg); font-weight:800;' : ''}">
                        <td>${r.rank}.</td>
                        <td>${isUs ? '🎯 ' : ''}${esc(r.team)}</td>
                        <td class="num">${r.games}</td>
                        <td class="num">${r.wins}/${r.draws}/${r.losses}</td>
                        <td class="num" style="color:var(--gold); font-weight:900;">${r.points}</td>
                      </tr>`;
                    }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (ui.leagueFilter === 'all') {
      html += renderPokalRoundsTableHtml();
    }

    if (ui.leagueFilter === 'all' || ui.leagueFilter === 'edel') {
      html += `
        <div class="card">
          <h2 class="card-title"><span>🏆 Tabelle – EDEL</span></h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>#</th><th>Mannschaft</th><th class="num">Sp</th><th class="num">Punkte</th></tr></thead>
              <tbody>
                ${(appState.tableEdel || []).length === 0
                  ? '<tr><td colspan="4">Noch keine EDEL-Tabellendaten geladen.</td></tr>'
                  : appState.tableEdel.map(r => {
                      const isUs = (r.team || '').toLowerCase().includes('los dartos');
                      return `<tr style="${isUs ? 'background:var(--gold-bg); font-weight:800;' : ''}">
                        <td>${r.rank}.</td>
                        <td>${isUs ? '🏆 ' : ''}${esc(r.team)}</td>
                        <td class="num">${r.games}</td>
                        <td class="num" style="color:var(--gold); font-weight:900;">${r.points}</td>
                      </tr>`;
                    }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (isCurrentUserAdmin()) {
      html += `
        <div class="card">
          <h2 class="card-title"><span>⚙️ Admin: Sync-Quelle</span></h2>
          <label class="field-label" for="admin-sync-url">GitHub data.json URL</label>
          <div style="display:flex; gap:8px;">
            <input type="text" id="admin-sync-url" value="${esc(appState.syncConfig?.url || DEFAULT_SYNC_URL)}" />
            <button type="button" class="btn btn-green" onclick="saveSyncUrl()">Speichern</button>
          </div>
        </div>
      `;
    }

    body.innerHTML = html;
  }
}

function saveSyncUrl() {
  if (!isCurrentUserAdmin()) return;
  const val = document.getElementById('admin-sync-url').value.trim();
  if (!val) return;
  appState.syncConfig.url = val;
  persistState();
  runExternalSync(false);
}

function openEditEventModal(eventId = '', forcedLeague = '') {
  if (!isCurrentUserAdmin()) return;
  const defaultLeague = forcedLeague || (ui.leagueFilter === 'pokal' ? 'pokal' : 'hhedl');
  const ev = eventId ? appState.events.find(e => e.id === eventId) : {
    id: 'ev-' + Date.now(),
    league: defaultLeague,
    date: offsetISO(7),
    dateEnd: '',
    roundLabel: defaultLeague === 'pokal' ? 'Pokalrunde' : '',
    pokalDeadline: '',
    time: '19:30',
    opponent: '',
    isHome: true,
    score: '',
    votes: {},
    comments: []
  };
  openModal(`
    <h3 style="margin:0 0 10px;">${eventId ? 'Spiel / Pokalspiel bearbeiten' : 'Neues Spiel / Pokalspiel anlegen'}</h3>
    <div style="display:grid; gap:10px;">
      <div class="grid-2">
        <div>
          <label class="field-label">Wettbewerb</label>
          <select id="ev-ed-league">
            <option value="hhedl" ${ev.league === 'hhedl' ? 'selected' : ''}>HHEDL (3A)</option>
            <option value="pokal" ${ev.league === 'pokal' ? 'selected' : ''}>🏆 HHEDL Pokal</option>
            <option value="edel" ${ev.league === 'edel' ? 'selected' : ''}>EDEL</option>
          </select>
        </div>
        <div>
          <label class="field-label">Ort</label>
          <select id="ev-ed-home">
            <option value="true" ${ev.isHome ? 'selected' : ''}>Heimspiel</option>
            <option value="false" ${!ev.isHome ? 'selected' : ''}>Auswärtsspiel</option>
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label">Datum / Wochenstart</label>
          <input type="date" id="ev-ed-date" value="${esc(ev.date)}" />
        </div>
        <div>
          <label class="field-label">Wochenende (optional bei Pokal)</label>
          <input type="date" id="ev-ed-date-end" value="${esc(ev.dateEnd || '')}" />
        </div>
      </div>
      <div class="grid-2">
        <div>
          <label class="field-label">Uhrzeit / Hinweis</label>
          <input type="text" id="ev-ed-time" value="${esc(ev.time || '19:30')}" placeholder="z. B. 19:30 oder Pokalwoche" />
        </div>
        <div>
          <label class="field-label">Runde (optional)</label>
          <input type="text" id="ev-ed-round" value="${esc(ev.roundLabel || '')}" placeholder="z. B. Runde 4 · Last 64" />
        </div>
      </div>
      <div>
        <label class="field-label">Spielfrist / Pokal-Hinweis (optional)</label>
        <input type="text" id="ev-ed-deadline" value="${esc(ev.pokalDeadline || '')}" placeholder="z. B. Spielen bis 25.01." />
      </div>
      <div>
        <label class="field-label">Gegner</label>
        <input type="text" id="ev-ed-opp" value="${esc(ev.opponent)}" placeholder="Mannschaftsname..." />
      </div>
      <div>
        <label class="field-label">Ergebnis (leer lassen falls noch offen)</label>
        <input type="text" id="ev-ed-score" value="${esc(ev.score || '')}" placeholder="z. B. 7:5" />
      </div>
      <div style="display:flex; justify-content:space-between; gap:8px; margin-top:6px;">
        ${eventId ? `<button type="button" class="btn btn-red" onclick="deleteEvent('${ev.id}')">Löschen</button>` : '<span></span>'}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
          <button type="button" class="btn btn-gold" onclick="saveEventModal('${ev.id}', ${Boolean(eventId)})">Speichern</button>
        </div>
      </div>
    </div>
  `);
}

function saveEventModal(id, isExisting) {
  if (!isCurrentUserAdmin()) return;
  const opp = document.getElementById('ev-ed-opp').value.trim();
  if (!opp) {
    showToast('Bitte Gegner eingeben');
    return;
  }
  const leagueVal = document.getElementById('ev-ed-league').value;
  const data = {
    league: leagueVal,
    isHome: document.getElementById('ev-ed-home').value === 'true',
    date: document.getElementById('ev-ed-date').value || offsetISO(0),
    dateEnd: (document.getElementById('ev-ed-date-end')?.value || '').trim(),
    roundLabel: (document.getElementById('ev-ed-round')?.value || '').trim(),
    pokalDeadline: (document.getElementById('ev-ed-deadline')?.value || '').trim(),
    time: (document.getElementById('ev-ed-time').value || '').trim() || (leagueVal === 'pokal' ? 'Pokalwoche' : '19:30'),
    opponent: opp,
    score: document.getElementById('ev-ed-score').value.trim()
  };
  if (isExisting) {
    const ev = appState.events.find(e => e.id === id);
    if (ev) Object.assign(ev, data);
  } else {
    appState.events.push({ id, ...data, votes: {}, comments: [] });
    if (appState.notifConfig?.enabled !== false && appState.notifConfig?.votes !== false) {
      triggerAppNotification(
        `🎯 Neues Spiel (${leagueVal.toUpperCase()})`,
        `${fmtDate(data.date)} vs. ${opp} – bitte abstimmen!`,
        { sendRemotePush: true }
      );
    }
  }
  persistState();
  closeModal();
  renderSpielplan();
  showToast('Spiel gespeichert');
}

function deleteEvent(id) {
  if (!isCurrentUserAdmin()) return;
  appState.events = appState.events.filter(e => e.id !== id);
  persistState();
  closeModal();
  renderSpielplan();
  showToast('Spiel gelöscht');
}

/* ============================================================================
   TAB 3: KADER – PRO ULTIMATE DARTS CARDS (SCHILD-DESIGN + 6 EDITIONEN)
   ============================================================================ */
function buildUltimateShieldInnerHtml(p, isHero = false) {
  const photoSrc = getPlayerPhotoSrc(p);
  const isMe = ui.currentUser === p.name;

  let topVal = 'LD';
  let topLbl = 'PRO';
  if (p.highFinish) {
    topVal = p.highFinish;
    topLbl = 'HIGH FIN';
  } else if (p.favCheckout) {
    topVal = p.favCheckout;
    topLbl = 'CHECK';
  } else if (p.favDouble) {
    topVal = p.favDouble;
    topLbl = 'DOPPEL';
  }

  const ligaLabel = p.isEdel ? 'EDEL' : 'HHEDL';
  const nickLine = p.nickname
    ? `„${esc(p.nickname)}“`
    : (p.role && p.role !== 'Spieler' ? esc(p.role) : 'TSV Sparrieshoop');

  const crestSvg = `
    <svg width="${isHero ? '19' : '12'}" height="${isHero ? '19' : '12'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="color:var(--uc-accent);">
      <circle cx="12" cy="12" r="9"></circle>
      <circle cx="12" cy="12" r="5"></circle>
      <circle cx="12" cy="12" r="1.6" fill="currentColor"></circle>
      <path d="M18.5 5.5L13.5 10.5" stroke-linecap="round"></path>
    </svg>
  `;

  return `
    <div class="ult-shield-border">
      <div class="ult-shield-inner">
        <div class="ult-top-stage">
          <div class="ult-left-rail">
            <div class="ult-rating-val">${esc(topVal)}</div>
            <div class="ult-rating-lbl">${esc(topLbl)}</div>
            <div class="ult-rail-line"></div>
            <div class="ult-liga-chip">${ligaLabel}</div>
            <div class="ult-crest-mini" aria-hidden="true">${crestSvg}</div>
            ${isMe ? '<span class="ult-me-star">⭐ DU</span>' : (p.isAdmin ? '<span class="ult-me-star">🛡️ ADM</span>' : '')}
          </div>

          <div class="ult-portrait-box">
            ${photoSrc
              ? `<img src="${photoSrc}" alt="${esc(p.name)}" />`
              : `<div class="ult-portrait-fallback">${initials(p.name)}</div>`}
          </div>
        </div>

        <div class="ult-nameplate">
          <div class="ult-player-name">${esc(p.name)}</div>
          <div class="ult-player-nick">${nickLine}</div>
        </div>

        <div class="ult-stats-split">
          <div class="ult-stats-col">
            <div class="ult-stat-line">
              <span class="ult-stat-num">${esc(p.favDouble || '–')}</span>
              <span class="ult-stat-key">DBL</span>
            </div>
            <div class="ult-stat-line">
              <span class="ult-stat-num">${esc(p.favCheckout || '–')}</span>
              <span class="ult-stat-key">CHK</span>
            </div>
            ${isHero ? `
              <div class="ult-stat-line">
                <span class="ult-stat-num">${esc(p.darts || '–')}</span>
                <span class="ult-stat-key">DARTS</span>
              </div>
            ` : ''}
          </div>

          <div class="ult-stats-divider"></div>

          <div class="ult-stats-col">
            <div class="ult-stat-line">
              <span class="ult-stat-num">${esc(p.highFinish || '–')}</span>
              <span class="ult-stat-key">HF</span>
            </div>
            <div class="ult-stat-line">
              <span class="ult-stat-num">${esc(p.count180 || '0')}</span>
              <span class="ult-stat-key">180</span>
            </div>
            ${isHero ? `
              <div class="ult-stat-line">
                <span class="ult-stat-num">${esc(p.since || '–')}</span>
                <span class="ult-stat-key">SEIT</span>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="ult-bottom-tip">
          ${isHero ? '🎯 TSV SPARRIESHOOP · LOS DARTOS' : 'LOS DARTOS'}
        </div>
      </div>
    </div>
  `;
}

function getCardThemeClass(p) {
  const key = p && p.cardTheme ? p.cardTheme : 'club';
  if (key === 'club') return '';
  return 'theme-' + key;
}

function renderKader() {
  document.getElementById('kader-count').textContent = appState.players.length;
  const admin = isCurrentUserAdmin();
  const addBtn = document.getElementById('btn-add-player-admin');
  if (addBtn) addBtn.classList.toggle('hidden', !admin);

  const grid = document.getElementById('kader-grid');
  grid.className = 'ultimate-grid';
  grid.innerHTML = '';

  appState.players.forEach((p, idx) => {
    const isMe = ui.currentUser === p.name;
    const card = document.createElement('div');
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.className = `ult-shield-wrap ${getCardThemeClass(p)} ${isMe ? 'is-me' : ''}`.trim();
    card.dataset.reorderType = 'kader';
    card.dataset.reorderIdx = String(idx);
    card.onclick = () => {
      if (card.dataset.justDragged === '1') return;
      openPlayerProfileModal(p.id);
    };
    card.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPlayerProfileModal(p.id);
      }
    };
    card.innerHTML = buildUltimateShieldInnerHtml(p, false);

    if (admin) {
      attachLongPressReorder(card, 'kader', idx);
    }
    grid.appendChild(card);
  });
}

function openPlayerProfileModal(playerId) {
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  const isMe = ui.currentUser === p.name;
  const canEdit = canEditPlayer(playerId);

  openModal(`
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <span class="badge badge-gold">🃏 ULTIMATE PLAYER CARD</span>
      <button type="button" class="btn btn-ghost btn-sm" style="min-height:30px; padding:2px 9px;" onclick="closeModal()">✕</button>
    </div>

    <div class="ult-hero-stage">
      <div class="ult-shield-wrap is-hero ${getCardThemeClass(p)}">
        ${buildUltimateShieldInnerHtml(p, true)}
      </div>
    </div>

    <div class="ult-bio-grid">
      <div class="ult-bio-row">
        <span class="ult-bio-ico">🎂</span>
        <div style="min-width:0;">
          <div class="ult-bio-lbl">Geburtstag</div>
          <div class="ult-bio-val">${esc(formatBirthdayDisplay(p.birthday) || 'Noch nicht eingetragen')}</div>
        </div>
      </div>
      <div class="ult-bio-row">
        <span class="ult-bio-ico">🎯</span>
        <div style="min-width:0;">
          <div class="ult-bio-lbl">Darts &amp; Rolle</div>
          <div class="ult-bio-val">
            ${esc(p.darts || 'Noch keine Darts eingetragen')} · ${esc(p.role || 'Spieler')}${p.isEdel ? ' (HHEDL & EDEL)' : ' (HHEDL)'}
          </div>
        </div>
      </div>
      <div class="ult-bio-row">
        <span class="ult-bio-ico">🎵</span>
        <div style="min-width:0;">
          <div class="ult-bio-lbl">Walk-On-Song</div>
          <div class="ult-bio-val">${esc(p.walkOn || 'Noch nicht eingetragen')}</div>
        </div>
      </div>
      <div class="ult-bio-row">
        <span class="ult-bio-ico">💬</span>
        <div style="min-width:0;">
          <div class="ult-bio-lbl">Spieler-Motto</div>
          <div class="ult-bio-val">${esc(p.motto || 'Noch nicht eingetragen')}</div>
        </div>
      </div>
      <div class="ult-bio-row">
        <span class="ult-bio-ico">🍻</span>
        <div style="min-width:0;">
          <div class="ult-bio-lbl">Lieblingsgetränk am Tresen</div>
          <div class="ult-bio-val">${esc(p.favDrink || 'Noch nicht eingetragen')}</div>
        </div>
      </div>
    </div>

    ${!canEdit ? `
      <div style="font-size:0.75rem; color:var(--text-dim); margin-bottom:10px; text-align:center;">
        🔒 Nur ${esc(p.name.split(' ')[0])} selbst oder ein Admin kann diese Karte bearbeiten.
      </div>
    ` : ''}

    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
      ${canEdit
        ? `<button type="button" class="btn btn-gold" onclick="openPlayerEditModal('${p.id}')">✏️ ${isMe ? 'Meine Karte bearbeiten' : 'Karte bearbeiten (Admin)'}</button>`
        : '<span></span>'}
      <button type="button" class="btn btn-ghost" onclick="closeModal()">Schließen</button>
    </div>
  `);
}

function selectEditCardTheme(themeKey) {
  const hiddenInput = document.getElementById('prof-theme');
  if (hiddenInput) hiddenInput.value = themeKey;
  document.querySelectorAll('.theme-swatch-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === themeKey);
  });
}

function openPlayerEditModal(playerId) {
  if (!canEditPlayer(playerId)) {
    showToast('Du kannst nur deine eigene Karte bearbeiten!');
    return;
  }
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  const admin = isCurrentUserAdmin();
  const isMe = ui.currentUser === p.name;
  const isTino = p.name === 'Tino Schierstedt';
  const photoSrc = getPlayerPhotoSrc(p);
  const currentTheme = p.cardTheme || 'club';

  openModal(`
    <div style="display:flex; align-items:center; gap:12px; margin-bottom:12px;">
      <div class="avatar home" style="width:54px; height:54px; font-size:1.1rem;">
        ${photoSrc ? `<img src="${photoSrc}" alt="" />` : initials(p.name)}
      </div>
      <div>
        <h3 style="margin:0; font-size:1.06rem;">✏️ ${esc(p.name)}</h3>
        <div style="font-size:0.76rem; color:var(--gold);">Ultimate Card &amp; Profil bearbeiten</div>
      </div>
    </div>

    <div style="display:grid; gap:10px;">
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <label class="btn btn-gold btn-sm" style="cursor:pointer;">
          📷 Portrait-Foto hochladen
          <input type="file" accept="image/*" style="display:none;" onchange="uploadPlayerPhoto(event, '${p.id}')" />
        </label>
        ${photoSrc ? `<button type="button" class="btn btn-red btn-sm" onclick="removePlayerPhoto('${p.id}')">Foto entfernen</button>` : ''}
      </div>

      <div>
        <label class="field-label">🎨 Karten-Edition wählen</label>
        <input type="hidden" id="prof-theme" value="${esc(currentTheme)}" />
        <div class="theme-picker-grid">
          ${CARD_THEMES.map(th => `
            <button type="button" class="theme-swatch-btn ${currentTheme === th.key ? 'active' : ''}" data-theme="${th.key}" onclick="selectEditCardTheme('${th.key}')">
              <span class="theme-dot" style="background:${th.dot};"></span>
              <span>${th.label}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label class="field-label" for="prof-nick">Spitzname</label>
          <input type="text" id="prof-nick" value="${esc(p.nickname || '')}" placeholder="z. B. The Machine" />
        </div>
        <div>
          <label class="field-label" for="prof-role">Rolle im Team</label>
          <input type="text" id="prof-role" value="${esc(p.role || '')}" placeholder="z. B. Kapitän, Tresenwart, Spieler" />
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label class="field-label" for="prof-birthday">🎂 Geburtstag</label>
          <input type="text" id="prof-birthday" value="${esc(p.birthday || '')}" placeholder="z. B. 24.12. oder 15.05.1992" />
        </div>
        <div>
          <label class="field-label" for="prof-since">📅 Dabei seit</label>
          <input type="text" id="prof-since" value="${esc(p.since || '')}" placeholder="z. B. 2021" />
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label class="field-label" for="prof-darts">🎯 Darts (Gewicht / Modell)</label>
          <input type="text" id="prof-darts" value="${esc(p.darts || '')}" placeholder="z. B. 20g Soft / 23g Steel" />
        </div>
        <div>
          <label class="field-label" for="prof-favdouble">🔥 Lieblingsdoppel</label>
          <input type="text" id="prof-favdouble" value="${esc(p.favDouble || '')}" placeholder="z. B. D16 oder D20" />
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label class="field-label" for="prof-favcheckout">✅ Lieblings-Checkout</label>
          <input type="text" id="prof-favcheckout" value="${esc(p.favCheckout || '')}" placeholder="z. B. 40, 81 oder 120" />
        </div>
        <div>
          <label class="field-label" for="prof-highfinish">🏆 High Finish</label>
          <input type="text" id="prof-highfinish" value="${esc(p.highFinish || '')}" placeholder="z. B. 124" />
        </div>
      </div>

      <div class="grid-2">
        <div>
          <label class="field-label" for="prof-180">⚡ Anzahl 180er</label>
          <input type="text" id="prof-180" value="${esc(p.count180 || '')}" placeholder="z. B. 5" />
        </div>
        <div>
          <label class="field-label" for="prof-favdrink">🍻 Lieblingsgetränk</label>
          <input type="text" id="prof-favdrink" value="${esc(p.favDrink || '')}" placeholder="z. B. Krombacher, Astra..." />
        </div>
      </div>

      <div>
        <label class="field-label" for="prof-walkon">🎵 Walk-On-Song</label>
        <input type="text" id="prof-walkon" value="${esc(p.walkOn || '')}" placeholder="Interpret – Songtitel" />
      </div>

      <div>
        <label class="field-label" for="prof-motto">💬 Spieler-Motto</label>
        <input type="text" id="prof-motto" value="${esc(p.motto || '')}" placeholder="z. B. Doppel gewinnt Spiele!" />
      </div>

      <label class="drink-row" style="cursor:pointer;">
        <span>🏆 Spielt auch in der <strong>EDEL</strong>-Mannschaft</span>
        <input type="checkbox" id="prof-edel" ${p.isEdel ? 'checked' : ''} style="width:20px; height:20px; accent-color:var(--gold);" />
      </label>

      ${admin && !isTino ? `
        <label class="drink-row" style="cursor:pointer; border-color:var(--gold-border);">
          <span>🛡️ <strong>Admin-Rechte vergeben</strong></span>
          <input type="checkbox" id="prof-admin" ${p.isAdmin ? 'checked' : ''} style="width:20px; height:20px; accent-color:var(--gold);" />
        </label>
      ` : ''}

      ${admin ? `
        <div class="drink-row" style="border-color:var(--border-light);">
          <div>
            <div style="font-weight:800; font-size:0.84rem;">🔐 Login-PIN Status</div>
            <div style="font-size:0.74rem; color:var(--text-muted);">
              ${p.pin ? 'Persönliche PIN ist eingerichtet' : 'Noch keine PIN vergeben'}
            </div>
          </div>
          ${p.pin && !isMe
            ? `<button type="button" class="btn btn-red btn-sm" onclick="resetPlayerPinByAdmin('${p.id}')">🔓 Zurücksetzen</button>`
            : (isMe ? `<button type="button" class="btn btn-ghost btn-sm" onclick="openChangeOwnPinModal()">🔑 Ändern</button>` : '')}
        </div>
      ` : `
        <div class="drink-row">
          <span style="font-size:0.82rem;">🔑 Persönliche Login-PIN</span>
          <button type="button" class="btn btn-ghost btn-sm" onclick="openChangeOwnPinModal()">PIN ändern</button>
        </div>
      `}

      <div style="display:flex; justify-content:space-between; gap:8px; margin-top:6px;">
        ${admin && !isTino ? `<button type="button" class="btn btn-red btn-sm" onclick="deletePlayerFromKader('${p.id}')">Spieler löschen</button>` : '<span></span>'}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" onclick="openPlayerProfileModal('${p.id}')">Zurück</button>
          <button type="button" class="btn btn-green" onclick="savePlayerProfile('${p.id}')">Speichern</button>
        </div>
      </div>
    </div>
  `);
}

async function uploadPlayerPhoto(event, playerId) {
  if (!canEditPlayer(playerId)) {
    showToast('Du kannst nur dein eigenes Profilbild ändern!');
    return;
  }
  const file = event.target.files?.[0];
  if (!file) return;
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  try {
    const compressed = await compressImageFile(file, 360, 0.78);
    const savedOk = await saveMediaDoc('player_' + p.id, compressed);
    p.photo = '';
    openPlayerEditModal(playerId);
    renderKader();
    if (savedOk) showToast('Spielerbild sicher gespeichert!');
  } catch (e) {
    showToast('Bild konnte nicht geladen werden');
  }
}

async function removePlayerPhoto(playerId) {
  if (!canEditPlayer(playerId)) {
    showToast('Keine Berechtigung!');
    return;
  }
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;
  p.photo = '';
  await deleteMediaDoc('player_' + p.id);
  persistState();
  openPlayerEditModal(playerId);
  renderKader();
  showToast('Foto entfernt');
}

function savePlayerProfile(playerId) {
  if (!canEditPlayer(playerId)) {
    showToast('Keine Berechtigung!');
    return;
  }
  const p = appState.players.find(item => item.id === playerId);
  if (!p) return;

  p.cardTheme = document.getElementById('prof-theme')?.value || 'club';
  p.nickname = (document.getElementById('prof-nick')?.value || '').trim();
  p.role = (document.getElementById('prof-role')?.value || '').trim() || (p.isAdmin ? 'Admin' : 'Spieler');
  p.birthday = (document.getElementById('prof-birthday')?.value || '').trim();
  p.darts = (document.getElementById('prof-darts')?.value || '').trim();
  p.since = (document.getElementById('prof-since')?.value || '').trim();
  p.favDouble = (document.getElementById('prof-favdouble')?.value || '').trim();
  p.favCheckout = (document.getElementById('prof-favcheckout')?.value || '').trim();
  p.highFinish = (document.getElementById('prof-highfinish')?.value || '').trim();
  p.count180 = (document.getElementById('prof-180')?.value || '').trim();
  p.walkOn = (document.getElementById('prof-walkon')?.value || '').trim();
  p.motto = (document.getElementById('prof-motto')?.value || '').trim();
  p.favDrink = (document.getElementById('prof-favdrink')?.value || '').trim();
  p.isEdel = Boolean(document.getElementById('prof-edel')?.checked);

  const adminBox = document.getElementById('prof-admin');
  if (adminBox && isCurrentUserAdmin() && p.name !== 'Tino Schierstedt') {
    p.isAdmin = adminBox.checked;
  }

  persistState();
  if (p.name === ui.currentUser) {
    syncOneSignalPlayerTags();
  }
  renderKader();
  renderHome();
  openPlayerProfileModal(playerId);
  showToast('Ultimate Card gespeichert! 🃏');
}

function openAddPlayerModal() {
  if (!isCurrentUserAdmin()) return;
  openModal(`
    <h3 style="margin:0 0 10px;">+ Neuen Spieler in Kader aufnehmen</h3>
    <input type="text" id="new-kader-player-name" placeholder="Vor- und Nachname..." />
    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:10px;">
      <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
      <button type="button" class="btn btn-gold" onclick="confirmAddKaderPlayer()">Hinzufügen</button>
    </div>
  `);
}

function confirmAddKaderPlayer() {
  if (!isCurrentUserAdmin()) return;
  const name = document.getElementById('new-kader-player-name').value.trim();
  if (!name) return;
  appState.players.push(makeDefaultPlayer('p-' + Date.now(), name));
  persistState();
  closeModal();
  renderKader();
  showToast(name + ' aufgenommen');
}

async function deletePlayerFromKader(playerId) {
  if (!isCurrentUserAdmin()) return;
  const target = appState.players.find(p => p.id === playerId);
  if (target && target.name === 'Tino Schierstedt') return;
  appState.players = appState.players.filter(p => p.id !== playerId);
  await deleteMediaDoc('player_' + playerId);
  persistState();
  closeModal();
  renderKader();
  showToast('Spieler entfernt');
}

/* ============================================================================
   TAB 5: KASSE (GETRÄNKE + TRINKGELD + ANSCHREIBEN + GÄSTE + TSV/TEAM + GELDKASSE + STECKGELD + TESTMONAT + LÖSCHEN)
   ============================================================================ */
function calcKasseDrinksOnly(att) {
  let sum = 0;
  for (const [dId, qty] of Object.entries(att?.drinks || {})) {
    const d = appState.kasse.drinks.find(x => x.id === dId);
    if (d && qty > 0) sum += d.price * qty;
  }
  return sum;
}

function calcKasseAttendeeTotal(att) {
  const drinksSum = calcKasseDrinksOnly(att);
  const tipSum = Math.max(0, Number(att?.tip || 0));
  return drinksSum + tipSum;
}

function getGuestPayMode() {
  return appState.kasse?.guestPayMode === 'together' ? 'together' : 'separate';
}

function setGuestPayMode(mode) {
  appState.kasse.guestPayMode = mode === 'together' ? 'together' : 'separate';
  persistState();
  renderKasse();
  showToast(mode === 'together' ? 'Gäste zahlen jetzt zusammen' : 'Gäste zahlen jetzt einzeln');
}

function getKasseDisplayTiles() {
  const attendees = appState.kasse.attendees || [];
  if (getGuestPayMode() !== 'together') {
    return attendees.map(att => ({
      kind: 'single',
      att,
      id: att.id,
      name: att.name,
      teamName: att.teamName || (att.isGuest ? appState.kasse.guestTeam : 'Los Dartos'),
      isGuest: Boolean(att.isGuest),
      total: calcKasseAttendeeTotal(att),
      tip: Math.max(0, Number(att.tip || 0)),
      paid: Boolean(att.paid),
      tabbed: Boolean(att.tabbed)
    }));
  }

  const tiles = [];
  const guests = attendees.filter(a => a.isGuest);

  attendees.forEach(att => {
    if (!att.isGuest) {
      tiles.push({
        kind: 'single',
        att,
        id: att.id,
        name: att.name,
        teamName: att.teamName || 'Los Dartos',
        isGuest: false,
        total: calcKasseAttendeeTotal(att),
        tip: Math.max(0, Number(att.tip || 0)),
        paid: Boolean(att.paid),
        tabbed: Boolean(att.tabbed)
      });
    }
  });

  if (guests.length > 0) {
    const total = guests.reduce((acc, g) => acc + calcKasseAttendeeTotal(g), 0);
    const tip = guests.reduce((acc, g) => acc + Math.max(0, Number(g.tip || 0)), 0);
    const allPaid = guests.every(g => Boolean(g.paid));
    const anyTabbed = guests.some(g => Boolean(g.tabbed));
    const firstGuest = guests[0];

    tiles.push({
      kind: 'guest-group',
      guests,
      primaryId: firstGuest.id,
      id: 'guest-group',
      name: guests.length === 1 ? `${guests[0].name} (Gast)` : `Gäste gesamt (${guests.length})`,
      teamName: appState.kasse.guestTeam || 'Gäste',
      isGuest: true,
      total,
      tip,
      paid: allPaid,
      tabbed: anyTabbed
    });
  }

  return tiles;
}

function toggleAttendeeTabbed(attId, event) {
  if (event) event.stopPropagation();
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  att.tabbed = !att.tabbed;
  if (att.tabbed) att.paid = false;
  persistState();
  renderKasse();
  showToast(att.tabbed ? `${att.name} als angeschrieben markiert 📝` : `Angeschrieben bei ${att.name} entfernt`);
}

function toggleGuestGroupTabbed(event) {
  if (event) event.stopPropagation();
  const guests = appState.kasse.attendees.filter(a => a.isGuest);
  if (!guests.length) return;
  const nextState = !guests.some(g => Boolean(g.tabbed));
  guests.forEach(g => {
    g.tabbed = nextState;
    if (nextState) g.paid = false;
  });
  persistState();
  renderKasse();
  showToast(nextState ? 'Gäste als angeschrieben markiert 📝' : 'Angeschrieben bei Gästen entfernt');
}

function toggleGuestGroupPaid() {
  const guests = appState.kasse.attendees.filter(a => a.isGuest);
  if (!guests.length) return;
  const nextPaid = !guests.every(g => Boolean(g.paid));
  guests.forEach(g => {
    g.paid = nextPaid;
    if (nextPaid) g.tabbed = false;
  });
  persistState();
  openGuestGroupModal();
  renderKasse();
}

function remindOpenKassePayers() {
  const openItems = getKasseDisplayTiles().filter(t => !t.paid && t.total > 0);
  if (openItems.length === 0) {
    showToast('Alles offen abgerechnet – niemand mehr offen! 🎉');
    return;
  }

  const names = openItems.map(t => `${t.name} (${formatEuro(t.total)}${t.tabbed ? ', angeschrieben' : ''})`);
  const summary = names.slice(0, 4).join(' · ') + (names.length > 4 ? ` (+${names.length - 4})` : '');
  const dateLabel = fmtDate(appState.kasse.date || offsetISO(0));
  const typeLabel = appState.kasse.type || 'Kassenabend';

  triggerAppNotification(
    `⏰ Kassen-Erinnerung (${typeLabel} · ${dateLabel})`,
    `Offen bei: ${summary}`,
    { sendRemotePush: true }
  );
}

function calcCashBoxTotals() {
  const box = appState.kasse?.cashBox || { coins: {}, bills: {} };
  let coinsSum = 0;
  let coinsCount = 0;
  COIN_DENOMINATIONS.forEach(c => {
    const cnt = Math.max(0, parseInt(box.coins?.[c.key] || 0, 10) || 0);
    coinsCount += cnt;
    coinsSum += cnt * c.value;
  });

  let billsSum = 0;
  let billsCount = 0;
  BILL_DENOMINATIONS.forEach(b => {
    const cnt = Math.max(0, parseInt(box.bills?.[b.key] || 0, 10) || 0);
    billsCount += cnt;
    billsSum += cnt * b.value;
  });

  coinsSum = Math.round(coinsSum * 100) / 100;
  billsSum = Math.round(billsSum * 100) / 100;
  return {
    coinsSum,
    coinsCount,
    billsSum,
    billsCount,
    totalCash: Math.round((coinsSum + billsSum) * 100) / 100
  };
}

function stepCashBoxDenom(kind, key, delta) {
  if (!appState.kasse.cashBox) appState.kasse.cashBox = { coins: {}, bills: {} };
  const bucket = kind === 'bills' ? appState.kasse.cashBox.bills : appState.kasse.cashBox.coins;
  const cur = Math.max(0, parseInt(bucket[key] || 0, 10) || 0);
  bucket[key] = Math.max(0, cur + delta);
  persistState();
  renderKasse();
}

function setCashBoxDenomExact(kind, key, rawVal) {
  if (!appState.kasse.cashBox) appState.kasse.cashBox = { coins: {}, bills: {} };
  const bucket = kind === 'bills' ? appState.kasse.cashBox.bills : appState.kasse.cashBox.coins;
  const n = parseInt(rawVal || '0', 10);
  bucket[key] = (!isNaN(n) && n > 0) ? n : 0;
  persistState();
  renderKasse();
}

function resetCashBoxCounts() {
  appState.kasse.cashBox = { coins: {}, bills: {} };
  persistState();
  renderKasse();
  showToast('Geldkasse auf 0,00 € zurückgesetzt');
}

function calcSteckgeldTotal() {
  const sg = appState.kasse?.steckgeld || {};
  let paidTeams = 0;
  Object.values(sg).forEach(entry => {
    if (entry && entry.paid) paidTeams++;
  });
  return {
    paidTeams,
    totalAmount: Math.round(paidTeams * STECK_GELD_FEE * 100) / 100
  };
}

function toggleSteckgeldTeam(teamName) {
  const clean = String(teamName || '').trim();
  if (!clean) return;
  if (!appState.kasse.steckgeld) appState.kasse.steckgeld = {};
  const prev = appState.kasse.steckgeld[clean] || { paid: false, paidDate: '' };
  const nextPaid = !prev.paid;
  appState.kasse.steckgeld[clean] = {
    paid: nextPaid,
    paidDate: nextPaid ? (appState.kasse.date || offsetISO(0)) : ''
  };
  persistState();
  renderKasse();
  showToast(nextPaid ? `${clean}: 15,00 € Steckgeld als bezahlt markiert ✓` : `${clean}: Steckgeld auf offen gesetzt`);
}

function addCustomSteckgeldTeam() {
  const inp = document.getElementById('custom-steckgeld-team');
  const name = (inp?.value || '').trim();
  if (!name) {
    showToast('Bitte Gegnernamen eingeben');
    return;
  }
  if (!appState.kasse.steckgeld) appState.kasse.steckgeld = {};
  appState.kasse.steckgeld[name] = {
    paid: true,
    paidDate: appState.kasse.date || offsetISO(0)
  };
  if (inp) inp.value = '';
  persistState();
  renderKasse();
  showToast(`${name} (+15,00 € Steckgeld) eingetragen ✓`);
}

function removeSteckgeldTeam(teamName) {
  if (!appState.kasse.steckgeld || !appState.kasse.steckgeld[teamName]) return;
  delete appState.kasse.steckgeld[teamName];
  persistState();
  renderKasse();
  showToast(`${teamName} aus Steckgeld-Liste entfernt`);
}

function getTsvAdjKey(ym, drinkId) {
  return `${ym}::${drinkId}`;
}

function openTsvAdjustModal(ym, drinkId, drinkName, autoQty, autoTsvAmount) {
  const key = getTsvAdjKey(ym, drinkId);
  const adj = appState.kasse.tsvAdjustments?.[key] || null;
  const curQty = adj && typeof adj.qty === 'number' ? adj.qty : autoQty;
  const curAmt = adj && typeof adj.amount === 'number' ? adj.amount : autoTsvAmount;
  const safeName = esc(drinkName).replace(/'/g, "\\'");

  openModal(`
    <h3 style="margin:0 0 6px;">✏️ TSV-Abrechnung korrigieren</h3>
    <p style="font-size:0.78rem; color:var(--text-muted); margin:0 0 12px;">
      <strong>${esc(drinkName)}</strong> (${esc(fmtMonthLabel(ym))}) · Automatisch berechnet: <strong>${autoQty} Stk. / ${formatEuro(autoTsvAmount)}</strong>
    </p>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="tsv-adj-qty">Menge (Stück / Flaschen)</label>
        <input type="number" id="tsv-adj-qty" min="0" step="1" value="${curQty}" />
      </div>
      <div>
        <label class="field-label" for="tsv-adj-amt">TSV-Betrag (€)</label>
        <input type="number" id="tsv-adj-amt" min="0" step="0.50" value="${Number(curAmt).toFixed(2)}" />
      </div>
      <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-top:4px;">
        ${adj ? `<button type="button" class="btn btn-red btn-sm" onclick="resetTsvAdjustment('${esc(ym)}', '${esc(drinkId)}', '${safeName}')">Auto-Wert wiederherstellen</button>` : '<span></span>'}
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
          <button type="button" class="btn btn-gold" onclick="saveTsvAdjustment('${esc(ym)}', '${esc(drinkId)}', '${safeName}')">Speichern</button>
        </div>
      </div>
    </div>
  `);
}

function saveTsvAdjustment(ym, drinkId, drinkName) {
  const qtyVal = parseInt(document.getElementById('tsv-adj-qty')?.value || '0', 10);
  const amtVal = parseFloat(String(document.getElementById('tsv-adj-amt')?.value || '0').replace(',', '.'));

  if (isNaN(qtyVal) || qtyVal < 0 || isNaN(amtVal) || amtVal < 0) {
    showToast('Bitte gültige Werte eingeben');
    return;
  }

  if (!appState.kasse.tsvAdjustments) appState.kasse.tsvAdjustments = {};
  appState.kasse.tsvAdjustments[getTsvAdjKey(ym, drinkId)] = {
    qty: qtyVal,
    amount: Math.round(amtVal * 100) / 100
  };
  persistState();
  closeModal();
  renderKasse();
  showToast(`TSV-Wert für ${drinkName} angepasst ✓`);
}

function resetTsvAdjustment(ym, drinkId, drinkName) {
  if (!appState.kasse.tsvAdjustments) return;
  delete appState.kasse.tsvAdjustments[getTsvAdjKey(ym, drinkId)];
  persistState();
  closeModal();
  renderKasse();
  showToast(`${drinkName} auf Automatik zurückgesetzt`);
}

function openCreateTestMonthModal() {
  const currentYm = ui.kasseReportMonth || (appState.kasse.date || offsetISO(0)).slice(0, 7);
  const suggestedTestYm = currentYm === '2099-12' ? '2099-11' : '2099-12';

  openModal(`
    <h3 style="margin:0 0 6px;">🧪 Testmonat erstellen</h3>
    <p style="font-size:0.78rem; color:var(--text-muted); margin:0 0 12px;">
      Legt realistische Test-Kassenabende an (inkl. 24er-Bierkisten, Restflaschen, weiteren Getränken &amp; Trinkgeld), damit du TSV-Abrechnung, Team-Kasse und Löschen testen kannst.
    </p>
    <div style="display:grid; gap:10px;">
      <div>
        <label class="field-label" for="test-month-ym">Ziel-Monat (JJJJ-MM)</label>
        <input type="month" id="test-month-ym" value="${esc(suggestedTestYm)}" />
      </div>
      <div>
        <label class="field-label" for="test-month-evenings">Anzahl Test-Abende im Monat</label>
        <select id="test-month-evenings">
          <option value="2">2 Abende (z. B. 1x Ligaspiel + 1x Training)</option>
          <option value="3" selected>3 Abende (2x Ligaspiel + 1x Training)</option>
          <option value="4">4 Abende (volle Monats-Simulation)</option>
        </select>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-green" onclick="confirmCreateTestMonth()">Testmonat anlegen</button>
      </div>
    </div>
  `);
}

function confirmCreateTestMonth() {
  const ym = (document.getElementById('test-month-ym')?.value || '').trim();
  if (!/^\d{4}-\d{2}$/.test(ym)) {
    showToast('Bitte einen gültigen Monat wählen');
    return;
  }

  const count = Math.max(1, Math.min(6, parseInt(document.getElementById('test-month-evenings')?.value || '3', 10) || 3));
  const drinks = appState.kasse.drinks || DEFAULT_DRINKS;
  const pickDrink = (id) => drinks.find(d => d.id === id) || drinks[0];

  const dKromb = pickDrink('d-krombacher')?.id || drinks[0]?.id;
  const dAstra = pickDrink('d-astra-urtyp')?.id || drinks[0]?.id;
  const dWeizen = pickDrink('d-weizen')?.id || drinks[0]?.id;
  const dColaKorn = pickDrink('d-colakorn')?.id || drinks[0]?.id;
  const dSoft = pickDrink('d-softdrinks')?.id || drinks[0]?.id;

  const samplePlayers = (appState.players || []).slice(0, 6);
  const createdEntries = [];

  for (let i = 0; i < count; i++) {
    const dayNum = String(Math.min(28, 3 + i * 7)).padStart(2, '0');
    const dateStr = `${ym}-${dayNum}`;
    const occasion = i === 1 ? 'Training' : 'Ligaspiel';
    const guestTeam = GUEST_TEAMS_3A[i % GUEST_TEAMS_3A.length];

    const attendees = samplePlayers.map((p, idx) => {
      const dr = {};
      if (dKromb) dr[dKromb] = 4 + (i * 2) + (idx % 3);
      if (dAstra && idx % 2 === 0) dr[dAstra] = 3 + i;
      if (dWeizen && idx === 1) dr[dWeizen] = 2;
      if (dColaKorn && idx === 2) dr[dColaKorn] = 2;
      if (dSoft && idx === 3) dr[dSoft] = 2;

      return {
        id: `test-${ym}-${i}-${p.id}`,
        name: p.name,
        isGuest: false,
        teamName: 'Los Dartos',
        drinks: dr,
        tip: (idx % 2 === 0) ? 1.50 : 0.50,
        tabbed: false,
        paid: true
      };
    });

    createdEntries.push({
      date: dateStr,
      type: occasion,
      guestTeam,
      attendees
    });
  }

  appState.kasse.history = [
    ...createdEntries.reverse(),
    ...(appState.kasse.history || [])
  ];
  ui.kasseReportMonth = ym;
  persistState();
  closeModal();
  renderKasse();
  showToast(`Testmonat ${fmtMonthLabel(ym)} (${count} Abende) erstellt 🧪`);
}

function openDeleteKasseMonthModal(ym) {
  const targetYm = ym || ui.kasseReportMonth || (appState.kasse.date || offsetISO(0)).slice(0, 7);
  const label = fmtMonthLabel(targetYm);
  const historyCount = (appState.kasse.history || []).filter(d => String(d.date || '').startsWith(targetYm)).length;
  const liveInMonth = (appState.kasse.attendees || []).length > 0 && String(appState.kasse.date || offsetISO(0)).startsWith(targetYm);

  openModal(`
    <h3 style="margin:0 0 6px; color:#fca5a5;">🗑️ Monat löschen: ${esc(label)}</h3>
    <p style="font-size:0.82rem; color:var(--text-muted); margin:0 0 12px;">
      Es werden <strong>${historyCount}</strong> gespeicherte ${historyCount === 1 ? 'Kassenabend' : 'Kassenabende'} sowie alle manuellen TSV-Korrekturen für <strong>${esc(label)}</strong> dauerhaft gelöscht.
      ${liveInMonth ? '<br/><span style="color:var(--gold);">Hinweis: Der aktuell offene Abend liegt ebenfalls in diesem Monat.</span>' : ''}
    </p>

    <div style="display:grid; gap:10px;">
      ${liveInMonth ? `
        <label class="drink-row" style="margin:0; cursor:pointer; border-color:var(--gold-border);">
          <span style="font-size:0.82rem;">Aktuell offenen Abend (${fmtDate(appState.kasse.date)}) ebenfalls leeren</span>
          <input type="checkbox" id="del-month-include-live" style="width:18px; height:18px; accent-color:var(--gold);" />
        </label>
      ` : ''}

      <label class="drink-row" style="margin:0; cursor:pointer; border-color:var(--red);">
        <span style="font-size:0.82rem;"><strong>Ja, ich will ${esc(label)} wirklich unwiderruflich löschen</strong></span>
        <input type="checkbox" id="del-month-confirm-check" style="width:18px; height:18px; accent-color:#ef4444;" />
      </label>

      <div>
        <label class="field-label" for="del-month-pin">Kassen-PIN zur Bestätigung</label>
        <input type="password" id="del-month-pin" inputmode="numeric" placeholder="Kassen-PIN eingeben..." style="text-align:center; font-size:1.2rem; letter-spacing:0.2em;" onkeydown="if(event.key==='Enter') confirmDeleteKasseMonth('${esc(targetYm)}')" />
      </div>

      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-red-solid" onclick="confirmDeleteKasseMonth('${esc(targetYm)}')">Dauerhaft löschen</button>
      </div>
    </div>
  `);

  setTimeout(() => {
    document.getElementById('del-month-pin')?.focus();
  }, 60);
}

function confirmDeleteKasseMonth(ym) {
  const checked = Boolean(document.getElementById('del-month-confirm-check')?.checked);
  const enteredPin = (document.getElementById('del-month-pin')?.value || '').trim();
  const includeLive = Boolean(document.getElementById('del-month-include-live')?.checked);

  if (!checked) {
    showToast('Bitte zuerst das Bestätigungs-Häkchen setzen!');
    return;
  }
  if (enteredPin !== String(appState.kasse.pin || '1896')) {
    showToast('Falsche Kassen-PIN!');
    const inp = document.getElementById('del-month-pin');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    return;
  }

  appState.kasse.history = (appState.kasse.history || []).filter(d => !String(d.date || '').startsWith(ym));

  if (appState.kasse.tsvAdjustments && typeof appState.kasse.tsvAdjustments === 'object') {
    const prefix = `${ym}::`;
    Object.keys(appState.kasse.tsvAdjustments).forEach(k => {
      if (k.startsWith(prefix)) delete appState.kasse.tsvAdjustments[k];
    });
  }

  if (includeLive && String(appState.kasse.date || offsetISO(0)).startsWith(ym)) {
    appState.kasse.attendees = [];
  }

  persistState();
  closeModal();
  renderKasse();
  showToast(`Monat ${fmtMonthLabel(ym)} wurde gelöscht 🗑️`);
}

function buildMonthlyDrinkSummary(ym) {
  const allDays = [
    ...(appState.kasse.attendees.length > 0
      ? [{ date: appState.kasse.date || offsetISO(0), attendees: appState.kasse.attendees, live: true }]
      : []),
    ...(appState.kasse.history || [])
  ];

  const monthDays = allDays.filter(d => String(d.date || '').startsWith(ym));
  const byDrinkId = {};

  appState.kasse.drinks.forEach((d, idx) => {
    byDrinkId[d.id] = {
      id: d.id,
      name: d.name,
      category: d.category || 'Sonstiges',
      price: Number(d.price || 0),
      crateSize: getDrinkCrateSize(d),
      qty: 0,
      teamRevenue: 0,
      order: idx
    };
  });

  let activeEvenings = 0;
  let totalTeamRevenue = 0;
  let totalTip = 0;
  let totalItems = 0;

  monthDays.forEach(day => {
    let dayHasDrinks = false;
    (day.attendees || []).forEach(att => {
      totalTip += Math.max(0, Number(att.tip || 0));
      for (const [dId, rawQty] of Object.entries(att.drinks || {})) {
        const qty = Number(rawQty || 0);
        if (qty <= 0) continue;
        dayHasDrinks = true;

        if (!byDrinkId[dId]) {
          byDrinkId[dId] = {
            id: dId,
            name: dId,
            category: 'Archiv / Gelöscht',
            price: 0,
            crateSize: 0,
            qty: 0,
            teamRevenue: 0,
            order: 999
          };
        }
        const entry = byDrinkId[dId];
        entry.qty += qty;
        const rev = entry.price * qty;
        entry.teamRevenue += rev;
        totalTeamRevenue += rev;
        totalItems += qty;
      }
    });
    if (dayHasDrinks) activeEvenings++;
  });

  const allItems = Object.values(byDrinkId).sort((a, b) => a.order - b.order);
  const crateBeers = allItems.filter(item => item.crateSize === 24);
  const otherDrinks = allItems.filter(item => item.crateSize !== 24);
  const adjustments = appState.kasse.tsvAdjustments || {};

  let totalFullCrates = 0;
  let totalLooseBeerBottles = 0;
  let totalCrateBeerBottles = 0;
  let tsvBeerAmount = 0;
  let tsvTotalQty = 0;

  crateBeers.forEach(b => {
    const autoCrates = Math.floor(b.qty / 24);
    const autoRest = b.qty % 24;
    const autoTsvAmount = autoCrates * TSV_CRATE_PRICE + autoRest * TSV_LOOSE_BOTTLE_PRICE;
    const adj = adjustments[getTsvAdjKey(ym, b.id)];
    const isAdjusted = Boolean(adj);

    const effQty = isAdjusted && typeof adj.qty === 'number' ? adj.qty : b.qty;
    const effAmount = isAdjusted && typeof adj.amount === 'number' ? adj.amount : autoTsvAmount;
    const effCrates = Math.floor(effQty / 24);
    const effRest = effQty % 24;

    b.autoQty = b.qty;
    b.autoTsvAmount = autoTsvAmount;
    b.effQty = effQty;
    b.fullCrates = effCrates;
    b.restBottles = effRest;
    b.tsvAmount = effAmount;
    b.isAdjusted = isAdjusted;

    totalCrateBeerBottles += effQty;
    totalFullCrates += effCrates;
    totalLooseBeerBottles += effRest;
    tsvBeerAmount += effAmount;
    tsvTotalQty += effQty;
  });

  let tsvOtherAmount = 0;
  otherDrinks.forEach(d => {
    const adj = adjustments[getTsvAdjKey(ym, d.id)];
    const isAdjusted = Boolean(adj);
    const effQty = isAdjusted && typeof adj.qty === 'number' ? adj.qty : d.qty;
    const effAmount = isAdjusted && typeof adj.amount === 'number' ? adj.amount : d.teamRevenue;

    d.autoQty = d.qty;
    d.autoTsvAmount = d.teamRevenue;
    d.effQty = effQty;
    d.tsvAmount = effAmount;
    d.isAdjusted = isAdjusted;

    tsvOtherAmount += effAmount;
    tsvTotalQty += effQty;
  });

  const consumedCrateBeers = crateBeers.filter(item => item.qty > 0 || item.isAdjusted);
  const consumedOtherDrinks = otherDrinks.filter(item => item.qty > 0 || item.isAdjusted);

  const totalTsvAmount = tsvBeerAmount + tsvOtherAmount;
  const drinksSurplus = totalTeamRevenue - totalTsvAmount;
  const totalClubSurplus = drinksSurplus + totalTip;
  const grandTotalWithTip = totalTeamRevenue + totalTip;

  const consumedItems = allItems
    .filter(item => item.qty > 0 || item.isAdjusted)
    .map(item => ({
      ...item
    }));

  const steckgeldInfo = calcSteckgeldTotal();
  const cashBoxInfo = calcCashBoxTotals();

  return {
    ym,
    monthLabel: fmtMonthLabel(ym),
    activeEvenings,
    totalItems,
    tsvTotalQty,
    consumedItems,
    crateBeers,
    consumedCrateBeers,
    consumedOtherDrinks,
    totalFullCrates,
    totalLooseBeerBottles,
    totalCrateBeerBottles,
    tsvBeerAmount,
    tsvOtherAmount,
    totalTsvAmount,
    totalTeamRevenue,
    totalTip,
    drinksSurplus,
    totalClubSurplus,
    grandTotalWithTip,
    steckgeldTeams: steckgeldInfo.paidTeams,
    steckgeldAmount: steckgeldInfo.totalAmount,
    cashBoxInfo
  };
}

function setKasseReportMonth(ym) {
  if (!ym) return;
  ui.kasseReportMonth = ym;
  renderKasse();
}

function setKasseReportMode(mode) {
  if (mode === 'team' || mode === 'steckgeld') {
    ui.kasseReportMode = mode;
  } else {
    ui.kasseReportMode = 'tsv';
  }
  renderKasse();
}

async function copyKasseMonthlyList() {
  const summary = buildMonthlyDrinkSummary(ui.kasseReportMonth);
  const mode = ui.kasseReportMode;
  const lines = [];

  if (mode === 'tsv') {
    lines.push(`📋 TSV SPARRIESHOOP – GETRÄNKEABRECHNUNG (${summary.monthLabel})`);
    lines.push(`Abende: ${summary.activeEvenings} · TSV-Abrechnungssumme: ${formatEuro(summary.totalTsvAmount)}`);
    lines.push('(Bier: 25,00 € je 24er-Kiste · 2,00 € je Restflasche · ohne Trinkgeld)');
    lines.push('');

    if (summary.consumedCrateBeers.length > 0) {
      lines.push('📦 KISTENBIER (25,00 € / 24er-Kiste · 2,00 € / Restflasche):');
      summary.consumedCrateBeers.forEach(b => {
        lines.push(`• ${b.name}: ${formatCrateBreakdown(b.effQty, 24)} (${b.effQty} Fl.) → ${formatEuro(b.tsvAmount)}${b.isAdjusted ? ' [manuell]' : ''}`);
      });
      lines.push('');
    }

    if (summary.consumedOtherDrinks.length > 0) {
      lines.push('🥤 WEITERE GETRÄNKE:');
      summary.consumedOtherDrinks.forEach(d => {
        lines.push(`• ${d.name}: ${d.effQty} Stk. → ${formatEuro(d.tsvAmount)}${d.isAdjusted ? ' [manuell]' : ''}`);
      });
      lines.push('');
    }

    if (summary.consumedItems.length === 0) {
      lines.push('Keine Getränke in diesem Monat gebucht.');
    }
  } else if (mode === 'steckgeld') {
    const sg = appState.kasse.steckgeld || {};
    const paidList = Object.entries(sg).filter(([, v]) => v && v.paid).map(([k]) => k);
    lines.push(`🎯 STECKGELLD-ÜBERSICHT (15,00 € PAUSCHALE)`);
    lines.push(`Bezahlt: ${paidList.length} Gegner (${formatEuro(summary.steckgeldAmount)})`);
    lines.push(paidList.length ? paidList.map(n => `• ${n}: 15,00 € ✓`).join('\n') : 'Noch keine Zahlungen markiert.');
  } else {
    const diffCash = summary.cashBoxInfo.totalCash - summary.totalClubSurplus;
    lines.push(`🍻 LOS DARTOS – INTERNE TEAM-KASSE (${summary.monthLabel})`);
    lines.push(`Getränke-Gesamtumsatz: ${formatEuro(summary.totalTeamRevenue)}`);
    lines.push(`Trinkgeld gesamt: ${formatEuro(summary.totalTip)}`);
    lines.push(`Gesamteinnahmen inkl. Trinkgeld: ${formatEuro(summary.grandTotalWithTip)}`);
    lines.push(`Abzug TSV-Abrechnung (25 € / Kiste · 2 € / Restfl.): -${formatEuro(summary.totalTsvAmount)}`);
    lines.push(`➡️ Soll für Mannschaftskasse (Überschuss): ${formatEuro(summary.totalClubSurplus)}`);
    lines.push(`🪙 Geldkasse Ist (Münzen ${formatEuro(summary.cashBoxInfo.coinsSum)} + Scheine ${formatEuro(summary.cashBoxInfo.billsSum)}): ${formatEuro(summary.cashBoxInfo.totalCash)}`);
    lines.push(`⚖️ Gegenrechnung (Ist − Soll): ${diffCash >= 0 ? '+' : ''}${formatEuro(diffCash)}`);
    lines.push('');

    if (summary.consumedItems.length > 0) {
      lines.push('🥤 GETRÄNKE-UMSATZ (KARTENPREISE):');
      summary.consumedItems.forEach(item => {
        lines.push(`• ${item.name}: ${item.qty} Stk. (${formatEuro(item.teamRevenue)})`);
      });
    }
  }

  const text = lines.join('\n');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      showToast('Übersicht kopiert! 📋');
      return;
    }
  } catch (e) {}

  openModal(`
    <h3 style="margin:0 0 8px;">📋 Übersicht kopieren</h3>
    <textarea rows="11" readonly onclick="this.select()">${esc(text)}</textarea>
    <div style="display:flex; justify-content:flex-end; margin-top:10px;">
      <button type="button" class="btn btn-gold" onclick="closeModal()">Schließen</button>
    </div>
  `);
}

function unlockKasse() {
  const inp = document.getElementById('kasse-pin-input');
  const entered = (inp?.value || '').trim();
  if (entered === String(appState.kasse.pin || '1896')) {
    ui.kasseUnlocked = true;
    renderKasse();
    showToast('Tresen-Kasse entsperrt');
  } else {
    showToast('Falsche PIN!');
  }
}

function lockKasse() {
  ui.kasseUnlocked = false;
  renderKasse();
}

function setKasseSubTab(sub) {
  ui.kasseSubTab = sub;
  if (sub === 'druck' && !ui.kasseReportMonth) {
    ui.kasseReportMonth = (appState.kasse.date || offsetISO(0)).slice(0, 7);
  }
  renderKasse();
}

function updateKasseDate(val) {
  appState.kasse.date = val;
  if (val && val.length >= 7) {
    ui.kasseReportMonth = val.slice(0, 7);
  }
  persistState();
}

function updateKasseType(val) {
  appState.kasse.type = val || 'Ligaspiel';
  persistState();
}

function updateKasseGuestTeam(val) {
  appState.kasse.guestTeam = val;
  persistState();
}

function toggleKasseAttendee(name, isGuest = false, guestTeamName = '') {
  const idx = appState.kasse.attendees.findIndex(a => a.name === name && a.isGuest === isGuest);
  if (idx >= 0) {
    const tot = calcKasseAttendeeTotal(appState.kasse.attendees[idx]);
    if (tot > 0) {
      showToast('Spieler hat bereits Getränke oder Trinkgeld gebucht!');
      return;
    }
    appState.kasse.attendees.splice(idx, 1);
  } else {
    appState.kasse.attendees.push({
      id: 'ka-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5),
      name,
      isGuest,
      teamName: isGuest ? (guestTeamName || appState.kasse.guestTeam) : 'Los Dartos',
      drinks: {},
      tip: 0,
      tabbed: false,
      paid: false
    });
  }
  persistState();
  renderKasse();
}

function addKasseGuestPlayer() {
  const inp = document.getElementById('kasse-guest-name');
  const name = (inp?.value || '').trim();
  if (!name) return;
  toggleKasseAttendee(name, true, appState.kasse.guestTeam);
  inp.value = '';
}

function addKasseDrink() {
  const name = (document.getElementById('new-drink-name')?.value || '').trim();
  const category = document.getElementById('new-drink-cat')?.value || 'Biere';
  const price = parseFloat(document.getElementById('new-drink-price')?.value || '2');
  const isCrate = Boolean(document.getElementById('new-drink-crate')?.checked);

  if (!name) {
    showToast('Bitte Getränkenamen eingeben');
    return;
  }
  if (isNaN(price) || price < 0) {
    showToast('Bitte gültigen Preis eingeben');
    return;
  }

  appState.kasse.drinks.push({
    id: 'd-' + Date.now(),
    name,
    category,
    price,
    crateSize: isCrate ? 24 : 0
  });
  persistState();
  renderKasse();
  showToast(`${name} hinzugefügt!`);
}

function toggleKasseDrinkCrate(drinkId) {
  const d = appState.kasse.drinks.find(x => x.id === drinkId);
  if (!d) return;
  d.crateSize = getDrinkCrateSize(d) === 24 ? 0 : 24;
  persistState();
  renderKasse();
  showToast(d.crateSize === 24 ? '24er-Kisten-Umrechnung aktiviert' : 'Auf Stückzahl umgestellt');
}

function deleteKasseDrink(drinkId) {
  const d = appState.kasse.drinks.find(x => x.id === drinkId);
  if (!d) return;
  appState.kasse.drinks = appState.kasse.drinks.filter(x => x.id !== drinkId);
  persistState();
  renderKasse();
  showToast(`${d.name} entfernt`);
}

function renderKasse() {
  const wrap = document.getElementById('kasse-body');
  const admin = isCurrentUserAdmin();

  if (!ui.kasseUnlocked) {
    wrap.innerHTML = `
      <div class="card" style="max-width:420px; margin:20px auto; text-align:center;">
        <div style="font-size:2rem; margin-bottom:6px;">🔐</div>
        <h2 style="margin:0 0 6px; font-size:1.1rem;">Tresen- &amp; Getränkekasse</h2>
        <p style="font-size:0.84rem; color:var(--text-muted); margin:0 0 14px;">
          Bitte Tresen-PIN eingeben, um Getränke zu buchen und abzurechnen.
        </p>
        <input type="password" id="kasse-pin-input" inputmode="numeric" placeholder="PIN eingeben..." style="text-align:center; font-size:1.2rem; letter-spacing:0.2em; margin-bottom:10px;" onkeydown="if(event.key==='Enter') unlockKasse()" />
        <button type="button" class="btn btn-gold" style="width:100%;" onclick="unlockKasse()">Kasse öffnen</button>
      </div>
    `;
    return;
  }

  let navHtml = `
    <div class="card no-print">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong>🍻 Tresen-Kasse</strong>
        <button type="button" class="btn btn-ghost btn-sm" onclick="lockKasse()">🔒 Sperren</button>
      </div>
      <div class="segmented cols-3">
        <button type="button" class="seg-btn ${ui.kasseSubTab === 'buchen' ? 'active' : ''}" onclick="setKasseSubTab('buchen')">🍻 Buchen</button>
        <button type="button" class="seg-btn ${ui.kasseSubTab === 'druck' ? 'active-gold' : ''}" onclick="setKasseSubTab('druck')">📊 Monat &amp; Druck</button>
        <button type="button" class="seg-btn ${ui.kasseSubTab === 'backup' ? 'active' : ''}" onclick="setKasseSubTab('backup')">💾 Karte &amp; PIN</button>
      </div>
    </div>
  `;

  if (ui.kasseSubTab === 'buchen') {
    const displayTiles = getKasseDisplayTiles();
    const guestPayMode = getGuestPayMode();
    const hasAnyGuests = appState.kasse.attendees.some(a => a.isGuest);

    let totalSum = 0;
    let paidSum = 0;
    let openCount = 0;
    displayTiles.forEach(t => {
      totalSum += t.total;
      if (t.paid) paidSum += t.total;
      else if (t.total > 0) openCount++;
    });

    const occasionOptions = Array.from(new Set([
      ...(appState.kasse.type ? [appState.kasse.type] : []),
      ...KASSE_OCCASION_OPTIONS
    ]));

    let bodyHtml = `
      <div class="card">
        <div class="grid-2" style="margin-bottom:10px;">
          <div>
            <label class="field-label">Datum</label>
            <input type="date" value="${esc(appState.kasse.date || offsetISO(0))}" onchange="updateKasseDate(this.value)" />
          </div>
          <div>
            <label class="field-label">Anlass / Spielart</label>
            <select onchange="updateKasseType(this.value)">
              ${occasionOptions.map(opt => `<option value="${esc(opt)}" ${appState.kasse.type === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div style="margin-bottom:10px;">
          <label class="field-label">Gastmannschaft</label>
          <select onchange="updateKasseGuestTeam(this.value)">
            ${GUEST_TEAMS_3A.map(gt => `<option value="${esc(gt)}" ${appState.kasse.guestTeam === gt ? 'selected' : ''}>${esc(gt)}</option>`).join('')}
          </select>
        </div>

        <label class="field-label">Los Dartos Spieler an-/abwählen</label>
        <div class="chips-wrap" style="margin-bottom:10px;">
          ${appState.players.map(p => {
            const active = appState.kasse.attendees.some(a => a.name === p.name && !a.isGuest);
            return `<button type="button" class="chip ${active ? 'selected' : ''}" onclick="toggleKasseAttendee('${esc(p.name).replace(/'/g, "\\'")}', false)">${active ? '✓' : '+'} ${esc(p.name)}</button>`;
          }).join('')}
        </div>

        <label class="field-label">Gastspieler hinzufügen</label>
        <div style="display:flex; gap:6px; margin-bottom:10px;">
          <input type="text" id="kasse-guest-name" placeholder="Name Gastspieler..." onkeydown="if(event.key==='Enter') addKasseGuestPlayer()" />
          <button type="button" class="btn btn-gold btn-sm" onclick="addKasseGuestPlayer()">+ Gast</button>
        </div>

        <div class="tourney-box" style="margin:0; padding:8px 10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <span style="font-size:0.78rem; font-weight:800; color:var(--text-muted);">👥 Gäste-Abrechnung (${hasAnyGuests ? appState.kasse.attendees.filter(a => a.isGuest).length : 0})</span>
            <div class="segmented cols-2" style="max-width:240px;">
              <button type="button" class="seg-btn ${guestPayMode === 'separate' ? 'active' : ''}" style="min-height:30px; padding:4px 8px; font-size:0.75rem;" onclick="setGuestPayMode('separate')">Einzeln</button>
              <button type="button" class="seg-btn ${guestPayMode === 'together' ? 'active-gold' : ''}" style="min-height:30px; padding:4px 8px; font-size:0.75rem;" onclick="setGuestPayMode('together')">Zusammen</button>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">
          <span>Spieler-Kacheln (${displayTiles.length})</span>
          <span class="badge badge-gold">Gesamt: ${formatEuro(totalSum)}</span>
        </h2>
        <p style="font-size:0.75rem; color:var(--text-muted); margin:0 0 10px;">
          Antippen zum Buchen / Trinkgeld · Gedrückt halten zum Verschieben
        </p>
        <div id="kasse-tiles-grid" class="player-grid"></div>

        <div style="margin-top:14px; padding-top:12px; border-top:1px solid var(--border); display:grid; gap:8px;">
          <div style="font-size:0.84rem; font-weight:700; color:var(--text-muted);">
            Offen: <strong style="color:#fca5a5;">${formatEuro(totalSum - paidSum)}</strong> · Bezahlt: <strong style="color:#86efac;">${formatEuro(paidSum)}</strong>
          </div>
          ${openCount > 0 ? `<button type="button" class="btn btn-gold" onclick="remindOpenKassePayers()">⏰ Erinnerung an offene Zahler (${openCount})</button>` : ''}
          <button type="button" class="btn btn-green" onclick="settleKasseEvening()">✓ Abend komplett abrechnen &amp; speichern</button>
          <button type="button" class="btn btn-red" onclick="clearKasseEvening()">✕ Abend verwerfen</button>
        </div>
      </div>
    `;

    wrap.innerHTML = navHtml + bodyHtml;

    const grid = document.getElementById('kasse-tiles-grid');
    displayTiles.forEach((tileData, idx) => {
      const pObj = !tileData.isGuest ? appState.players.find(p => p.name === tileData.name) : null;
      const photoSrc = pObj ? getPlayerPhotoSrc(pObj) : '';
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `player-tile ${tileData.isGuest ? 'guest-tile' : 'home-tile'} ${tileData.paid ? 'paid-tile' : ''}`;
      if (tileData.kind === 'single') {
        tile.dataset.reorderType = 'kasse';
        tile.dataset.reorderIdx = String(idx);
      }
      tile.onclick = () => {
        if (tile.dataset.justDragged === '1') return;
        if (tileData.kind === 'guest-group') {
          openGuestGroupModal();
        } else {
          openKasseBookingModal(tileData.id);
        }
      };

      const statusBadgeHtml = tileData.paid
        ? '<span class="badge badge-green">Bezahlt</span>'
        : (tileData.tabbed
          ? '<span class="badge badge-gold">📝 Angeschrieben</span>'
          : '<span class="badge badge-red">Offen</span>');

      const tabbedActionHtml = !tileData.paid ? `
        <button
          type="button"
          class="btn btn-sm ${tileData.tabbed ? 'btn-gold' : 'btn-ghost'}"
          style="min-height:26px; padding:2px 7px; font-size:0.7rem;"
          onclick="${tileData.kind === 'guest-group' ? 'toggleGuestGroupTabbed(event)' : `toggleAttendeeTabbed('${tileData.id}', event)`}"
          title="Als angeschrieben markieren"
        >
          ${tileData.tabbed ? '📝 Angeschrieben ✓' : '📝 Anschreiben'}
        </button>
      ` : '';

      tile.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px;">
          <div class="avatar ${tileData.isGuest ? 'guest' : 'home'}">
            ${photoSrc ? `<img src="${photoSrc}" alt="" />` : (tileData.kind === 'guest-group' ? '👥' : initials(tileData.name))}
          </div>
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:0.86rem; word-break:break-word;">${esc(tileData.name)}</div>
            <div style="font-size:0.68rem; color:var(--text-muted);">
              ${esc(tileData.teamName)}${tileData.tip > 0 ? ` · +${formatEuro(tileData.tip)} Trinkgeld` : ''}
            </div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:4px; padding-top:6px; border-top:1px solid var(--border); flex-wrap:wrap;">
          <strong style="font-size:0.96rem;">${formatEuro(tileData.total)}</strong>
          ${statusBadgeHtml}
        </div>
        ${tabbedActionHtml ? `<div style="display:flex; justify-content:flex-end;">${tabbedActionHtml}</div>` : ''}
      `;
      if (tileData.kind === 'single') {
        attachLongPressReorder(tile, 'kasse', idx);
      }
      grid.appendChild(tile);
    });
  } else if (ui.kasseSubTab === 'druck') {
    const ym = ui.kasseReportMonth || (appState.kasse.date || offsetISO(0)).slice(0, 7);
    const summary = buildMonthlyDrinkSummary(ym);
    const mode = ui.kasseReportMode;

    const reportHeaderCardHtml = `
      <div class="card no-print">
        <div style="display:flex; justify-content:space-between; align-items:flex-end; gap:10px; flex-wrap:wrap; margin-bottom:10px;">
          <div style="flex:1; min-width:170px;">
            <label class="field-label" for="kasse-report-month">Monat wählen</label>
            <input type="month" id="kasse-report-month" value="${esc(ym)}" onchange="setKasseReportMonth(this.value)" />
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-green btn-sm" onclick="copyKasseMonthlyList()">📋 Liste kopieren</button>
            <button type="button" class="btn btn-gold btn-sm" onclick="window.print()">🖨️ Drucken / PDF</button>
            <button type="button" class="btn btn-ghost btn-sm" onclick="openCreateTestMonthModal()">🧪 Testmonat</button>
            <button type="button" class="btn btn-red btn-sm" onclick="openDeleteKasseMonthModal('${esc(ym)}')">🗑️ Monat löschen</button>
          </div>
        </div>
        <div class="segmented cols-3">
          <button type="button" class="seg-btn ${mode === 'tsv' ? 'active' : ''}" onclick="setKasseReportMode('tsv')">🏛️ TSV (25 € / Kiste)</button>
          <button type="button" class="seg-btn ${mode === 'team' ? 'active-gold' : ''}" onclick="setKasseReportMode('team')">🍻 Team-Kasse</button>
          <button type="button" class="seg-btn ${mode === 'steckgeld' ? 'active' : ''}" onclick="setKasseReportMode('steckgeld')">🎯 Steckgeld (15 €)</button>
        </div>
      </div>
    `;

    if (mode === 'tsv') {
      wrap.innerHTML = navHtml + reportHeaderCardHtml + `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <div>
              <span class="badge badge-green">🏛️ OFFIZIELLE TSV-ABRECHNUNG</span>
              <h2 class="card-title" style="margin:6px 0 0;"><span>TSV Sparrieshoop · ${esc(summary.monthLabel)}</span></h2>
            </div>
            <span class="badge badge-gold" style="font-size:0.86rem;">TSV-Summe: ${formatEuro(summary.totalTsvAmount)}</span>
          </div>
          <p style="margin:0; font-size:0.78rem; color:var(--text-muted);">
            Abrechnungsgrundlage: <strong>${formatEuro(TSV_CRATE_PRICE)} je 24er-Kiste Bier</strong>, <strong>${formatEuro(TSV_LOOSE_BOTTLE_PRICE)} je Restflasche</strong> sowie weitere Getränke. Bei Unstimmigkeiten kannst du jede Zeile über <strong>✏️</strong> manuell korrigieren.
          </p>
        </div>

        <div class="card">
          <h2 class="card-title">
            <span>📦 Bier-Kisten für TSV (${esc(summary.monthLabel)})</span>
            <span class="badge badge-gold">25,00 € / Kiste · 2,00 € / Restfl.</span>
          </h2>
          <div class="grid-2" style="margin-bottom:10px;">
            ${summary.crateBeers.map(b => {
              const hasSales = b.effQty > 0 || b.isAdjusted;
              const safeName = esc(b.name).replace(/'/g, "\\'");
              return `
                <div class="tourney-box" style="margin:0; border-color:${hasSales ? 'var(--gold-border)' : 'var(--border)'}; opacity:${hasSales ? '1' : '0.68'};">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
                    <strong style="font-size:0.88rem;">🍺 ${esc(b.name)}</strong>
                    <div style="display:flex; align-items:center; gap:4px;">
                      <span class="badge ${hasSales ? 'badge-gold' : 'badge-muted'}">${b.effQty} Fl.</span>
                      <button type="button" class="btn btn-ghost btn-sm" style="min-height:24px; padding:1px 6px;" onclick="openTsvAdjustModal('${esc(ym)}', '${esc(b.id)}', '${safeName}', ${b.autoQty}, ${b.autoTsvAmount})">✏️</button>
                    </div>
                  </div>
                  <div style="font-size:1.02rem; font-weight:900; color:${hasSales ? 'var(--gold-bright)' : 'var(--text-main)'};">
                    ${formatCrateBreakdown(b.effQty, 24)}
                  </div>
                  <div style="font-size:0.76rem; color:var(--text-muted); margin-top:2px;">
                    TSV-Betrag: <strong style="color:var(--text-main);">${formatEuro(b.tsvAmount)}</strong>
                    ${b.isAdjusted ? ' · <span style="color:var(--gold);">manuell</span>' : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
          <div class="drink-row" style="margin:0; border-color:var(--green-border); background:var(--green-bg);">
            <span style="font-size:0.82rem; font-weight:800;">🍺 Kistenbier TSV gesamt (${formatCrateBreakdown(summary.totalCrateBeerBottles, 24)})</span>
            <strong style="color:var(--gold-bright);">${formatEuro(summary.tsvBeerAmount)}</strong>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title">
            <span>📄 TSV-Abrechnungsliste – ${esc(summary.monthLabel)}</span>
            <span class="badge badge-gold">${formatEuro(summary.totalTsvAmount)}</span>
          </h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Getränk</th>
                  <th>Menge / Kisten</th>
                  <th class="num">Stk.</th>
                  <th class="num">TSV-Betrag</th>
                  <th class="num no-print">Korrektur</th>
                </tr>
              </thead>
              <tbody>
                ${summary.consumedItems.length === 0
                  ? '<tr><td colspan="5">Keine Getränke in diesem Monat gebucht.</td></tr>'
                  : summary.consumedItems.map(item => {
                      const safeName = esc(item.name).replace(/'/g, "\\'");
                      return `
                        <tr>
                          <td><strong>${esc(item.name)}</strong>${item.isAdjusted ? ' <span class="badge badge-gold">manuell</span>' : ''}</td>
                          <td>${item.crateSize === 24 ? formatCrateBreakdown(item.effQty, 24) : `${item.effQty} Stk.`}</td>
                          <td class="num">${item.effQty}</td>
                          <td class="num"><strong>${formatEuro(item.tsvAmount)}</strong></td>
                          <td class="num no-print">
                            <button type="button" class="btn btn-ghost btn-sm" style="min-height:26px; padding:2px 7px;" onclick="openTsvAdjustModal('${esc(ym)}', '${esc(item.id)}', '${safeName}', ${item.autoQty}, ${item.autoTsvAmount})">✏️</button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
              </tbody>
              <tfoot>
                <tr>
                  <th colspan="2">Gesamt TSV (${summary.activeEvenings} ${summary.activeEvenings === 1 ? 'Abend' : 'Abende'})</th>
                  <th class="num">${summary.tsvTotalQty}</th>
                  <th class="num" style="color:var(--gold-bright);">${formatEuro(summary.totalTsvAmount)}</th>
                  <th class="no-print"></th>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `;
    } else if (mode === 'team') {
      const cash = summary.cashBoxInfo;
      const diffCash = Math.round((cash.totalCash - summary.totalClubSurplus) * 100) / 100;
      const diffBadge = Math.abs(diffCash) < 0.005
        ? '<span class="badge badge-green">✓ Passt genau (0,00 €)</span>'
        : (diffCash > 0
          ? `<span class="badge badge-gold">+${formatEuro(diffCash)} Überschuss in Kasse</span>`
          : `<span class="badge badge-red">−${formatEuro(Math.abs(diffCash))} Differenz</span>`);

      wrap.innerHTML = navHtml + reportHeaderCardHtml + `
        <div class="card" style="border-color:var(--gold-border);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
            <div>
              <span class="badge badge-gold">🍻 INTERNE MANNSCHAFTSKASSE</span>
              <h2 class="card-title" style="margin:6px 0 0;"><span>Los Dartos Team-Kasse · ${esc(summary.monthLabel)}</span></h2>
            </div>
            <span class="badge badge-green" style="font-size:0.86rem;">Soll Team-Kasse: ${formatEuro(summary.totalClubSurplus)}</span>
          </div>

          <div style="display:grid; gap:6px;">
            <div class="drink-row" style="margin:0;">
              <span>Getränke-Gesamtumsatz (Kartenpreise)</span>
              <strong>${formatEuro(summary.totalTeamRevenue)}</strong>
            </div>
            <div class="drink-row" style="margin:0;">
              <span>🪙 Trinkgeld gesamt (nicht im Getränkeumsatz)</span>
              <strong style="color:var(--gold-bright);">${formatEuro(summary.totalTip)}</strong>
            </div>
            <div class="drink-row" style="margin:0;">
              <span>Gesamteinnahmen inkl. Trinkgeld</span>
              <strong>${formatEuro(summary.grandTotalWithTip)}</strong>
            </div>
            <div class="drink-row" style="margin:0;">
              <span>Abzug TSV-Abrechnung (25 € / Kiste · 2 € / Restfl.)</span>
              <strong style="color:#fca5a5;">− ${formatEuro(summary.totalTsvAmount)}</strong>
            </div>
            <div class="drink-row" style="margin:0; border-color:var(--green-border); background:var(--green-bg);">
              <span style="font-weight:900;">➡️ Soll für Mannschaftskasse (Überschuss)</span>
              <strong style="font-size:1.05rem; color:#86efac;">${formatEuro(summary.totalClubSurplus)}</strong>
            </div>
          </div>
        </div>

        <div class="card" style="border-color:var(--green-border);">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <h2 class="card-title" style="margin:0;"><span>💼 Digitale Geldkasse &amp; Gegenrechnung</span></h2>
            ${diffBadge}
          </div>
          <p style="margin:0 0 10px; font-size:0.78rem; color:var(--text-muted);">
            Zähle Münzen und Scheine aus der Kasse ein – unten wird direkt gegen das Soll der Mannschaftskasse gegengerechnet.
          </p>

          <div class="grid-2" style="margin-bottom:10px;">
            <div class="tourney-box" style="margin:0;">
              <div style="font-weight:800; font-size:0.84rem; color:var(--gold); margin-bottom:8px;">🪙 Münzen (${cash.coinsCount} Stk. · ${formatEuro(cash.coinsSum)})</div>
              <div style="display:grid; gap:6px;">
                ${COIN_DENOMINATIONS.map(c => {
                  const cnt = Math.max(0, parseInt(appState.kasse.cashBox?.coins?.[c.key] || 0, 10) || 0);
                  return `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:0.8rem;">
                      <span style="min-width:44px; font-weight:700;">${c.label}</span>
                      <div style="display:flex; align-items:center; gap:4px;">
                        <button type="button" class="step-btn" style="width:28px; height:28px; font-size:0.95rem;" onclick="stepCashBoxDenom('coins', '${c.key}', -1)">−</button>
                        <input type="number" min="0" value="${cnt}" style="width:52px; min-height:28px; padding:2px 4px; text-align:center; font-size:0.8rem;" onchange="setCashBoxDenomExact('coins', '${c.key}', this.value)" />
                        <button type="button" class="step-btn plus" style="width:28px; height:28px; font-size:0.95rem;" onclick="stepCashBoxDenom('coins', '${c.key}', 1)">+</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>

            <div class="tourney-box" style="margin:0;">
              <div style="font-weight:800; font-size:0.84rem; color:var(--gold); margin-bottom:8px;">💶 Scheine (${cash.billsCount} Stk. · ${formatEuro(cash.billsSum)})</div>
              <div style="display:grid; gap:6px;">
                ${BILL_DENOMINATIONS.map(b => {
                  const cnt = Math.max(0, parseInt(appState.kasse.cashBox?.bills?.[b.key] || 0, 10) || 0);
                  return `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:0.8rem;">
                      <span style="min-width:48px; font-weight:700;">${b.label}</span>
                      <div style="display:flex; align-items:center; gap:4px;">
                        <button type="button" class="step-btn" style="width:28px; height:28px; font-size:0.95rem;" onclick="stepCashBoxDenom('bills', '${b.key}', -1)">−</button>
                        <input type="number" min="0" value="${cnt}" style="width:52px; min-height:28px; padding:2px 4px; text-align:center; font-size:0.8rem;" onchange="setCashBoxDenomExact('bills', '${b.key}', this.value)" />
                        <button type="button" class="step-btn plus" style="width:28px; height:28px; font-size:0.95rem;" onclick="stepCashBoxDenom('bills', '${b.key}', 1)">+</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <div style="display:grid; gap:6px;">
            <div class="drink-row" style="margin:0;">
              <span>Ist-Bestand in Geldkasse (Münzen + Scheine)</span>
              <strong style="color:var(--gold-bright);">${formatEuro(cash.totalCash)}</strong>
            </div>
            <div class="drink-row" style="margin:0;">
              <span>Gegenrechnung (Ist ${formatEuro(cash.totalCash)} − Soll ${formatEuro(summary.totalClubSurplus)})</span>
              <strong style="color:${diffCash >= 0 ? '#86efac' : '#fca5a5'};">${diffCash >= 0 ? '+' : ''}${formatEuro(diffCash)}</strong>
            </div>
          </div>

          <div class="no-print" style="display:flex; justify-content:flex-end; margin-top:8px;">
            <button type="button" class="btn btn-red btn-sm" onclick="resetCashBoxCounts()">Zählung auf 0,00 € setzen</button>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title">
            <span>📊 Getränke-Umsatz im Detail – ${esc(summary.monthLabel)}</span>
            <span class="badge badge-gold">${formatEuro(summary.totalTeamRevenue)}</span>
          </h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Getränk</th>
                  <th>Kategorie</th>
                  <th class="num">Stk.</th>
                  <th class="num">Umsatz</th>
                </tr>
              </thead>
              <tbody>
                ${summary.consumedItems.length === 0
                  ? '<tr><td colspan="4">Keine Getränke in diesem Monat gebucht.</td></tr>'
                  : summary.consumedItems.map(item => `
                    <tr>
                      <td><strong>${esc(item.name)}</strong></td>
                      <td style="color:var(--text-muted);">${esc(item.category)}</td>
                      <td class="num">${item.qty}</td>
                      <td class="num"><strong>${formatEuro(item.teamRevenue)}</strong></td>
                    </tr>
                  `).join('')}
              </tbody>
              <tfoot>
                <tr>
                  <th colspan="2">Getränke gesamt (${summary.activeEvenings} ${summary.activeEvenings === 1 ? 'Abend' : 'Abende'})</th>
                  <th class="num">${summary.totalItems}</th>
                  <th class="num" style="color:var(--gold-bright);">${formatEuro(summary.totalTeamRevenue)}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      `;
    } else {
      const sgMap = appState.kasse.steckgeld || {};
      const knownTeams = Array.from(new Set([
        ...GUEST_TEAMS_3A,
        ...Object.keys(sgMap)
      ]));
      const sgTotals = calcSteckgeldTotal();

      wrap.innerHTML = navHtml + reportHeaderCardHtml + `
        <div class="card" style="border-color:var(--gold-border);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <div>
              <span class="badge badge-gold">🎯 STECKGELLD-PAUSCHALE (15,00 €)</span>
              <h2 class="card-title" style="margin:6px 0 0;"><span>Gegner-Steckgeld Übersicht</span></h2>
            </div>
            <span class="badge badge-green" style="font-size:0.86rem;">Bezahlt: ${sgTotals.paidTeams} · ${formatEuro(sgTotals.totalAmount)}</span>
          </div>
          <p style="margin:0 0 10px; font-size:0.78rem; color:var(--text-muted);">
            Hier kannst du für jeden Gegner eintragen, ob die <strong>15,00 € Steckgeldpauschale</strong> bezahlt wurde.
          </p>

          <div style="display:flex; gap:6px; margin-bottom:10px;">
            <input type="text" id="custom-steckgeld-team" placeholder="Weiteren Gegner / Team eintragen..." onkeydown="if(event.key==='Enter') addCustomSteckgeldTeam()" />
            <button type="button" class="btn btn-gold btn-sm" onclick="addCustomSteckgeldTeam()">+ Team (15 €)</button>
          </div>

          <div style="display:grid; gap:6px;">
            ${knownTeams.map(team => {
              const entry = sgMap[team] || { paid: false, paidDate: '' };
              const isPaid = Boolean(entry.paid);
              const safeTeam = esc(team).replace(/'/g, "\\'");
              const isCustom = !GUEST_TEAMS_3A.includes(team);
              return `
                <div class="drink-row" style="margin:0; border-color:${isPaid ? 'var(--green-border)' : 'var(--border)'}; background:${isPaid ? 'var(--green-bg)' : 'var(--bg-elevated)'};">
                  <div style="min-width:0; flex:1;">
                    <strong>${esc(team)}</strong>
                    <div style="font-size:0.72rem; color:var(--text-muted);">
                      Pauschale: <strong>${formatEuro(STECK_GELD_FEE)}</strong>${isPaid && entry.paidDate ? ` · bezahlt am ${fmtDate(entry.paidDate)}` : ''}
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <button type="button" class="btn btn-sm ${isPaid ? 'btn-green' : 'btn-ghost'}" onclick="toggleSteckgeldTeam('${safeTeam}')">
                      ${isPaid ? '✓ 15,00 € Bezahlt' : 'Offen (15 €)'}
                    </button>
                    ${isCustom ? `<button type="button" class="btn btn-red btn-sm" style="min-height:28px; padding:2px 7px;" onclick="removeSteckgeldTeam('${safeTeam}')">✕</button>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
  } else if (ui.kasseSubTab === 'backup') {
    wrap.innerHTML = navHtml + `
      ${admin ? `
        <div class="card" style="border-color:var(--gold-border);">
          <h2 class="card-title"><span>🔐 Tresen-PIN verwalten (Nur Admins)</span></h2>
          <div style="display:flex; gap:8px; align-items:center;">
            <input type="text" id="admin-kasse-pin" value="${esc(appState.kasse.pin || '1896')}" inputmode="numeric" />
            <button type="button" class="btn btn-gold" onclick="saveKassePin()">PIN speichern</button>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <h2 class="card-title"><span>🍹 Getränkekarte &amp; 24er-Kisten-Zuordnung</span></h2>
        ${appState.kasse.drinks.map(d => {
          const isCrate = getDrinkCrateSize(d) === 24;
          return `
            <div class="drink-row" style="flex-wrap:wrap;">
              <div style="min-width:140px; flex:1;">
                <strong>${esc(d.name)}</strong>
                <div style="font-size:0.72rem; color:var(--text-muted);">${esc(d.category)} ${isCrate ? '· 📦 24 Fl. = 1 Kiste (TSV 25,00 € · Restfl. 2,00 €)' : ''}</div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <button type="button" class="btn btn-sm ${isCrate ? 'btn-gold' : 'btn-ghost'}" onclick="toggleKasseDrinkCrate('${d.id}')" title="24er-Kiste an/aus">
                  ${isCrate ? '📦 24er' : 'Stk.'}
                </button>
                <input type="number" step="0.50" value="${Number(d.price).toFixed(2)}" style="width:76px; min-height:34px;" onchange="updateKasseDrinkPrice('${d.id}', this.value)" />
                ${admin ? `<button type="button" class="btn btn-red btn-sm" style="min-height:34px; padding:4px 8px;" onclick="deleteKasseDrink('${d.id}')" title="Getränk entfernen">✕</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}

        <div class="tourney-box" style="margin-top:12px; margin-bottom:0;">
          <div style="font-weight:800; font-size:0.84rem; color:var(--gold); margin-bottom:8px;">+ Neues Getränk zur Karte hinzufügen</div>
          <div class="grid-2" style="margin-bottom:8px;">
            <div>
              <label class="field-label" for="new-drink-name">Name</label>
              <input type="text" id="new-drink-name" placeholder="z. B. Jever Fun 0,33l" />
            </div>
            <div>
              <label class="field-label" for="new-drink-cat">Kategorie</label>
              <select id="new-drink-cat">
                <option value="Biere">Biere</option>
                <option value="Longdrinks">Longdrinks</option>
                <option value="Shots">Shots</option>
                <option value="Alkoholfrei">Alkoholfrei</option>
              </select>
            </div>
          </div>
          <div class="grid-2" style="align-items:end;">
            <div>
              <label class="field-label" for="new-drink-price">Preis (€)</label>
              <input type="number" id="new-drink-price" step="0.50" value="2.00" />
            </div>
            <label class="drink-row" style="margin:0; cursor:pointer; min-height:42px;">
              <span style="font-size:0.8rem;">📦 24 Fl. = 1 Kiste</span>
              <input type="checkbox" id="new-drink-crate" style="width:18px; height:18px; accent-color:var(--gold);" />
            </label>
          </div>
          <button type="button" class="btn btn-green" style="width:100%; margin-top:8px;" onclick="addKasseDrink()">+ Getränk speichern</button>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title"><span>💾 Datensicherung</span></h2>
        <button type="button" class="btn btn-ghost" onclick="exportFullBackup()">JSON-Backup herunterladen</button>
      </div>
    `;
  }
}

function saveKassePin() {
  if (!isCurrentUserAdmin()) return;
  const val = document.getElementById('admin-kasse-pin').value.trim();
  if (!val) return;
  appState.kasse.pin = val;
  persistState();
  showToast('Neue Tresen-PIN gespeichert!');
}

function updateKasseDrinkPrice(drinkId, val) {
  const d = appState.kasse.drinks.find(x => x.id === drinkId);
  const num = parseFloat(val);
  if (d && !isNaN(num) && num >= 0) {
    d.price = num;
    persistState();
    showToast('Preis aktualisiert');
  }
}

function setKasseModalTab(tab, attId) {
  ui.kasseModalTab = tab === 'tip' ? 'tip' : 'drinks';
  openKasseBookingModal(attId);
}

function addKasseTip(attId, delta) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  const current = Math.max(0, Number(att.tip || 0));
  const next = Math.max(0, Math.round((current + delta) * 100) / 100);
  att.tip = next;
  persistState();
  openKasseBookingModal(attId);
  renderKasse();
}

function setKasseTipExact(attId, rawVal) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  const parsed = parseFloat(String(rawVal || '0').replace(',', '.'));
  att.tip = (!isNaN(parsed) && parsed >= 0) ? Math.round(parsed * 100) / 100 : 0;
  persistState();
  openKasseBookingModal(attId);
  renderKasse();
}

function toggleModalTabbed(attId) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  att.tabbed = !att.tabbed;
  if (att.tabbed) att.paid = false;
  persistState();
  openKasseBookingModal(attId);
  renderKasse();
}

function openKasseBookingModal(attId) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  const tot = calcKasseAttendeeTotal(att);
  const drinksSum = calcKasseDrinksOnly(att);
  const tipSum = Math.max(0, Number(att.tip || 0));
  const activeTab = ui.kasseModalTab === 'tip' ? 'tip' : 'drinks';

  openModal(`
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div>
        <h3 style="margin:0; font-size:1.05rem;">${esc(att.name)}</h3>
        <div style="font-size:0.76rem; color:var(--text-muted);">${esc(att.teamName)}</div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" onclick="closeModal()">✕</button>
    </div>

    <div class="drink-row" style="margin-bottom:10px; gap:8px; flex-wrap:wrap;">
      <div>
        <span style="font-size:0.72rem; color:var(--text-muted); display:block;">GESAMT (GETRÄNKE ${formatEuro(drinksSum)} + TRINKGELD ${formatEuro(tipSum)})</span>
        <strong style="font-size:1.25rem; color:var(--gold);">${formatEuro(tot)}</strong>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm ${att.tabbed ? 'btn-gold' : 'btn-ghost'}" onclick="toggleModalTabbed('${att.id}')">
          ${att.tabbed ? '📝 Angeschrieben ✓' : '📝 Anschreiben'}
        </button>
        <button type="button" class="btn ${att.paid ? 'btn-green' : 'btn-gold'} btn-sm" onclick="toggleKassePaid('${att.id}')">
          ${att.paid ? '✓ Bezahlt' : '💶 Bezahlt'}
        </button>
      </div>
    </div>

    <div class="segmented cols-2" style="margin-bottom:10px;">
      <button type="button" class="seg-btn ${activeTab === 'drinks' ? 'active' : ''}" onclick="setKasseModalTab('drinks', '${att.id}')">🍻 Getränke</button>
      <button type="button" class="seg-btn ${activeTab === 'tip' ? 'active-gold' : ''}" onclick="setKasseModalTab('tip', '${att.id}')">🪙 Trinkgeld</button>
    </div>

    ${activeTab === 'drinks' ? `
      ${appState.kasse.drinks.map(d => {
        const q = (att.drinks && att.drinks[d.id]) || 0;
        return `
          <div class="drink-row">
            <div>
              <div style="font-weight:700; font-size:0.88rem;">${esc(d.name)}</div>
              <div style="font-size:0.74rem; color:var(--text-muted);">${formatEuro(d.price)}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <button type="button" class="step-btn" onclick="changeKasseDrink('${att.id}', '${d.id}', -1)">−</button>
              <strong style="min-width:22px; text-align:center;">${q}</strong>
              <button type="button" class="step-btn plus" onclick="changeKasseDrink('${att.id}', '${d.id}', 1)">+</button>
            </div>
          </div>
        `;
      }).join('')}
    ` : `
      <div class="tourney-box" style="margin:0;">
        <div style="font-weight:800; font-size:0.9rem; color:var(--gold); margin-bottom:4px;">🪙 Trinkgeld erfassen</div>
        <p style="font-size:0.76rem; color:var(--text-muted); margin:0 0 10px;">
          Zählt zur heutigen Abend-Summe des Spielers und fließt in die Team-Kasse, taucht aber <strong>nicht</strong> in der TSV-Getränkeabrechnung auf.
        </p>
        <div style="display:flex; justify-content:center; align-items:center; gap:12px; margin-bottom:12px;">
          <button type="button" class="step-btn" onclick="addKasseTip('${att.id}', -0.5)">−</button>
          <strong style="font-size:1.35rem; color:var(--gold-bright); min-width:84px; text-align:center;">${formatEuro(tipSum)}</strong>
          <button type="button" class="step-btn plus" onclick="addKasseTip('${att.id}', 0.5)">+</button>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:center; margin-bottom:10px;">
          <button type="button" class="btn btn-ghost btn-sm" onclick="addKasseTip('${att.id}', 0.5)">+0,50 €</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="addKasseTip('${att.id}', 1)">+1,00 €</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="addKasseTip('${att.id}', 2)">+2,00 €</button>
          <button type="button" class="btn btn-red btn-sm" onclick="setKasseTipExact('${att.id}', 0)">0 €</button>
        </div>
        <label class="field-label" for="kasse-tip-exact-input">Genauer Trinkgeld-Betrag (€)</label>
        <input type="number" id="kasse-tip-exact-input" step="0.50" min="0" value="${tipSum.toFixed(2)}" onchange="setKasseTipExact('${att.id}', this.value)" />
      </div>
    `}

    <div style="display:flex; justify-content:flex-end; margin-top:10px;">
      <button type="button" class="btn btn-green" onclick="closeModal()">Fertig</button>
    </div>
  `);
}

function openGuestGroupModal() {
  const guests = appState.kasse.attendees.filter(a => a.isGuest);
  if (!guests.length) return;
  const total = guests.reduce((acc, g) => acc + calcKasseAttendeeTotal(g), 0);
  const allPaid = guests.every(g => Boolean(g.paid));
  const anyTabbed = guests.some(g => Boolean(g.tabbed));

  openModal(`
    <h3 style="margin:0 0 6px;">👥 Gäste zahlen zusammen (${esc(appState.kasse.guestTeam || 'Gäste')})</h3>
    <p style="font-size:0.78rem; color:var(--text-muted); margin:0 0 12px;">
      Alle ${guests.length} ${guests.length === 1 ? 'Gast wird' : 'Gäste werden'} hier gemeinsam abgerechnet.
    </p>

    <div class="drink-row" style="margin-bottom:12px;">
      <div>
        <span style="font-size:0.72rem; color:var(--text-muted); display:block;">GAST-GESAMTSUMME</span>
        <strong style="font-size:1.25rem; color:var(--gold);">${formatEuro(total)}</strong>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm ${anyTabbed ? 'btn-gold' : 'btn-ghost'}" onclick="toggleGuestGroupTabbed(); openGuestGroupModal();">
          ${anyTabbed ? '📝 Angeschrieben ✓' : '📝 Anschreiben'}
        </button>
        <button type="button" class="btn ${allPaid ? 'btn-green' : 'btn-gold'} btn-sm" onclick="toggleGuestGroupPaid()">
          ${allPaid ? '✓ Gemeinsam bezahlt' : '💶 Gemeinsam bezahlen'}
        </button>
      </div>
    </div>

    <div style="display:grid; gap:6px; margin-bottom:12px;">
      ${guests.map(g => `
        <div class="drink-row" style="margin:0;">
          <div>
            <strong>${esc(g.name)}</strong>
            ${Math.max(0, Number(g.tip || 0)) > 0 ? `<div style="font-size:0.72rem; color:var(--text-muted);">inkl. ${formatEuro(g.tip)} Trinkgeld</div>` : ''}
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <strong>${formatEuro(calcKasseAttendeeTotal(g))}</strong>
            <button type="button" class="btn btn-ghost btn-sm" onclick="closeModal(); openKasseBookingModal('${g.id}');">Buchen</button>
          </div>
        </div>
      `).join('')}
    </div>

    <div style="display:flex; justify-content:space-between; gap:8px;">
      <button type="button" class="btn btn-ghost btn-sm" onclick="setGuestPayMode('separate'); openGuestGroupModal();">Auf Einzel-Kacheln wechseln</button>
      <button type="button" class="btn btn-green" onclick="closeModal()">Fertig</button>
    </div>
  `);
}

function changeKasseDrink(attId, drinkId, delta) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  if (!att.drinks) att.drinks = {};
  const next = Math.max(0, (att.drinks[drinkId] || 0) + delta);
  if (next === 0) delete att.drinks[drinkId];
  else att.drinks[drinkId] = next;
  persistState();
  openKasseBookingModal(attId);
  renderKasse();
}

function toggleKassePaid(attId) {
  const att = appState.kasse.attendees.find(a => a.id === attId);
  if (!att) return;
  att.paid = !att.paid;
  if (att.paid) att.tabbed = false;
  persistState();
  openKasseBookingModal(attId);
  renderKasse();
}

function settleKasseEvening() {
  appState.kasse.attendees.forEach(a => {
    a.paid = true;
    a.tabbed = false;
  });
  appState.kasse.history.unshift({
    date: appState.kasse.date || offsetISO(0),
    type: appState.kasse.type || 'Ligaspiel',
    guestTeam: appState.kasse.guestTeam || '',
    attendees: JSON.parse(JSON.stringify(appState.kasse.attendees))
  });
  appState.kasse.attendees = [];
  persistState();
  renderKasse();
  showToast('Kassenabend gespeichert!');
}

function clearKasseEvening() {
  appState.kasse.attendees = [];
  persistState();
  renderKasse();
  showToast('Kassenliste geleert');
}

function exportFullBackup() {
  const backupObj = { state: appState, media: mediaCache };
  const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `los-dartos-vereinsapp-${offsetISO(0)}.json`;
  a.click();
}

/* ============================================================================
   GLOBALE EXPORT-BINDINGS FÜR INLINE-EVENTS & START
   ============================================================================ */
Object.assign(window, turnierModule, {
  switchView, closeModal, manualSyncNow,
  openNotificationModal, updateNotifSetting, checkVotingReminders, checkBirthdayNotifications, updateHeaderNotifDot,
  enableOneSignalPush, disableOneSignalPush, sendRemotePushNotification,
  openUserSwitcherModal, openAccountModal, openUserSelectionModal, selectPlayerForLogin,
  openPinSetupModal, confirmPinSetup, openPinVerifyModal, confirmPinVerify,
  openChangeOwnPinModal, confirmChangeOwnPin, resetPlayerPinByAdmin, logoutCurrentUser,
  openAnnouncementModal, saveAnnouncement, hideAnnouncement, markAnnouncementRead,
  castAppointmentVote, toggleAppointmentExpand, togglePastAppointmentsDrawer, addAppointmentComment,
  openEditAppointmentModal, saveAppointmentModal, deleteAppointment,
  openGenerateAppointmentsModal, toggleGenAptMode, confirmGenerateAppointments,
  openOpponentInfoModal, saveOpponentInfoModal,
  openEditPokalMetaModal, savePokalMeta,
  addPinboardPost, deletePinboardPost, openEditAboutModal, saveAboutText, uploadAboutPhoto, deleteAboutPhoto,
  setScheduleSubView, setLeagueFilter, togglePastEventsDrawer, castVote, toggleEventExpand, addEventComment,
  saveSyncUrl, openEditEventModal, saveEventModal, deleteEvent,
  openPlayerProfileModal, openPlayerEditModal, selectEditCardTheme, uploadPlayerPhoto, removePlayerPhoto, savePlayerProfile,
  openAddPlayerModal, confirmAddKaderPlayer, deletePlayerFromKader,
  unlockKasse, lockKasse, setKasseSubTab, setKasseReportMonth, setKasseReportMode, copyKasseMonthlyList,
  openTsvAdjustModal, saveTsvAdjustment, resetTsvAdjustment,
  openCreateTestMonthModal, confirmCreateTestMonth,
  openDeleteKasseMonthModal, confirmDeleteKasseMonth,
  stepCashBoxDenom, setCashBoxDenomExact, resetCashBoxCounts,
  toggleSteckgeldTeam, addCustomSteckgeldTeam, removeSteckgeldTeam,
  updateKasseDate, updateKasseType, updateKasseGuestTeam, setGuestPayMode,
  toggleAttendeeTabbed, toggleGuestGroupTabbed, toggleGuestGroupPaid, remindOpenKassePayers,
  toggleKasseAttendee, addKasseGuestPlayer,
  addKasseDrink, toggleKasseDrinkCrate, deleteKasseDrink,
  setKasseModalTab, addKasseTip, setKasseTipExact, toggleModalTabbed,
  openKasseBookingModal, openGuestGroupModal, changeKasseDrink, toggleKassePaid,
  settleKasseEvening, clearKasseEvening, saveKassePin, updateKasseDrinkPrice, exportFullBackup
});

window.addEventListener('DOMContentLoaded', () => {
  renderActiveView();
  initFirebaseLiveSync();
  initOneSignalPush();
});
