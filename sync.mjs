import fs from 'node:fs';
import { chromium } from 'playwright';

const HHEDL_TABLE_URL = 'https://www.hhedl.de/tabellen.php?liga=4';
const HHEDL_MATCHDAY_BASE = 'https://www.hhedl.de/spieltage.php?liga=4&spieltag=';
const HHEDL_POKAL_URL = 'https://www.hhedl.de/pokal.php';
const EDEL_TABLE_URL = 'https://portal.3k-darts.com/frontend/events/11/event/8561/table';
const TEAM_NAME = 'Los Dartos';

function loadExistingData() {
  try {
    if (fs.existsSync('data.json')) {
      return JSON.parse(fs.readFileSync('data.json', 'utf8'));
    }
  } catch (err) {
    console.warn('Vorhandene data.json konnte nicht gelesen werden:', err.message);
  }
  return {
    updatedAt: null,
    teams: {},
    hhedl: { table: [], matches: [] },
    pokal: { matches: [] },
    edel: { table: [], matches: [] }
  };
}

async function scrapeHHEDLTable(page) {
  console.log('Lade HHEDL Tabelle:', HHEDL_TABLE_URL);
  await page.goto(HHEDL_TABLE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1000);

  const { rows, teamLinks } = await page.evaluate(() => {
    const result = [];
    const links = [];
    const seenLinks = new Set();
    const tables = Array.from(document.querySelectorAll('table'));

    for (const table of tables) {
      const trs = Array.from(table.querySelectorAll('tr'));
      for (const tr of trs) {
        const tds = Array.from(tr.querySelectorAll('td'));
        const cells = tds.map(td => (td.innerText || '').replace(/\s+/g, ' ').trim());
        if (cells.length >= 7) {
          const rankMatch = cells[0].match(/^(\d+)\.?$/);
          if (rankMatch) {
            const teamName = cells[1];
            const linkEl = tds[1]?.querySelector('a[href]');
            if (linkEl && linkEl.href && !seenLinks.has(linkEl.href)) {
              seenLinks.add(linkEl.href);
              links.push({ team: teamName, url: linkEl.href });
            }

            result.push({
              rank: parseInt(rankMatch[1], 10),
              team: teamName,
              games: parseInt(cells[2], 10) || 0,
              wins: parseInt(cells[3], 10) || 0,
              draws: parseInt(cells[4], 10) || 0,
              losses: parseInt(cells[5], 10) || 0,
              points: parseInt(cells[6], 10) || 0,
              sets: cells[7] || '',
              diff: cells[8] || '',
              legs: cells[9] || ''
            });
          }
        }
      }
      if (result.length >= 5) break;
    }
    return { rows: result, teamLinks: links };
  });

  console.log(`HHEDL Tabelle: ${rows.length} Teams gefunden (${teamLinks.length} Team-Links).`);
  return { rows, teamLinks };
}

/**
 * Liest auf team_stats.php Ansprechpartner (Kapitän / Co-Kapitän),
 * Spielstätte (HEIMSPIELE + HEIMSPIELTAG) und den direkten Google-Maps-Link aus.
 */
async function scrapeHHEDLTeams(page, teamLinks = [], existingTeams = {}) {
  const teams = { ...existingTeams };
  if (!teamLinks || teamLinks.length === 0) {
    console.log('Keine HHEDL Team-Links zum Auslesen gefunden.');
    return teams;
  }

  console.log(`Lade Team-Infos für ${teamLinks.length} Mannschaften...`);

  for (const item of teamLinks) {
    try {
      await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(400);

      const info = await page.evaluate(() => {
        const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
        const ignoreValues = new Set(['öffnen', 'öffnet', 'details', 'info', 'mehr', 'ansicht', '-']);

        const isMapsHref = (href) => {
          if (!href) return false;
          return /maps\.google\.|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(href);
        };

        const boxes = Array.from(document.querySelectorAll('div, section, article, li, td'));
        const leafBoxes = boxes.filter(el => {
          const txt = clean(el.innerText);
          if (!txt || txt.length > 220) return false;
          const childMatchCount = Array.from(el.children).filter(ch => clean(ch.innerText).length > 0).length;
          return childMatchCount >= 1 && childMatchCount <= 4;
        });

        let captain = '';
        let coCaptain = '';
        let homeVenue = '';
        let homeDay = '';
        let mapsUrl = '';
        let lokalaushangUrl = '';

        for (const box of leafBoxes) {
          const lines = (box.innerText || '')
            .split('\n')
            .map(l => clean(l))
            .filter(l => l && !ignoreValues.has(l.toLowerCase()));

          if (lines.length < 2) continue;
          const label = lines[0].toLowerCase();
          const val = lines.slice(1).join(' · ');

          if (/^kapitän$/i.test(label) && !captain) {
            captain = val;
          } else if (/^(co-kapitän|cokapitän|stellv\.?\s*kapitän)$/i.test(label) && !coCaptain) {
            coCaptain = val;
          } else if (/^heimspiele?$/i.test(label) && !homeVenue) {
            homeVenue = val;
            const anchors = Array.from(box.querySelectorAll('a[href]'));
            const mapAnchor = anchors.find(a => isMapsHref(a.href));
            if (mapAnchor) {
              mapsUrl = mapAnchor.href;
            } else if (anchors[0] && anchors[0].href && !anchors[0].href.startsWith('javascript:')) {
              mapsUrl = anchors[0].href;
            }
          } else if (/^heimspieltag$/i.test(label) && !homeDay) {
            homeDay = val;
          } else if (/lokalaushang/i.test(label) && !lokalaushangUrl) {
            const a = box.querySelector('a[href]');
            if (a && a.href && !a.href.startsWith('javascript:')) {
              lokalaushangUrl = a.href;
            }
          }
        }

        // Sicherheitshalber nach jedem Google-Maps-Link auf der Seite suchen, falls noch leer
        if (!mapsUrl) {
          const anyMapLink = Array.from(document.querySelectorAll('a[href]')).find(a => isMapsHref(a.href));
          if (anyMapLink) mapsUrl = anyMapLink.href;
        }

        const captainParts = [
          captain ? `${captain} (Kapitän)` : '',
          coCaptain ? `${coCaptain} (Co-Kapitän)` : ''
        ].filter(Boolean);

        const venueFull = homeVenue
          ? (homeDay ? `${homeVenue} (${homeDay})` : homeVenue)
          : '';

        return {
          venue: venueFull,
          address: '',
          captains: captainParts.join(' · '),
          mapsUrl,
          lokalaushangUrl
        };
      });

      const prev = teams[item.team] || {};
      teams[item.team] = {
        venue: info.venue || prev.venue || '',
        address: info.address || prev.address || '',
        captains: info.captains || prev.captains || '',
        mapsUrl: info.mapsUrl || prev.mapsUrl || '',
        lokalaushangUrl: info.lokalaushangUrl || prev.lokalaushangUrl || '',
        hhedlUrl: item.url
      };
    } catch (err) {
      console.warn(`Team-Infos übersprungen (${item.team}):`, err.message);
    }
  }

  console.log(`HHEDL Team-Infos: ${Object.keys(teams).length} Teams gespeichert.`);
  return teams;
}

async function scrapeHHEDLSchedule(page) {
  console.log('Lade HHEDL Spieltage 1 bis 30...');
  const matches = [];
  const seenIds = new Set();

  for (let day = 1; day <= 30; day++) {
    try {
      const url = `${HHEDL_MATCHDAY_BASE}${day}`;
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });

      const foundOnDay = await page.evaluate(({ teamName, matchday }) => {
        const results = [];
        const teamLower = teamName.toLowerCase();
        const bodyText = document.body ? (document.body.innerText || '') : '';
        if (!bodyText.toLowerCase().includes(teamLower)) return results;

        const candidates = Array.from(document.querySelectorAll('tr, .card, .match, .game, .row, div'));
        const matchedBlocks = [];

        for (const el of candidates) {
          const txt = (el.innerText || '').trim();
          if (!txt || txt.length > 420 || txt.length < 18) continue;
          if (!txt.toLowerCase().includes(teamLower)) continue;
          if (!/\d{2}\.\d{2}\.\d{4}/.test(txt)) continue;

          const hasSmallerChild = Array.from(el.children).some(ch => {
            const ct = (ch.innerText || '').trim();
            return ct.toLowerCase().includes(teamLower) && /\d{2}\.\d{2}\.\d{4}/.test(ct);
          });
          if (!hasSmallerChild) matchedBlocks.push(txt);
        }

        const uniqueBlocks = Array.from(new Set(matchedBlocks));

        for (const block of uniqueBlocks) {
          const dateMatch = block.match(/(\d{2})\.(\d{2})\.(\d{4})/);
          if (!dateMatch) continue;
          const isoDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
          const dateLabel = `${dateMatch[1]}.${dateMatch[2]}.${dateMatch[3]}`;

          const lines = block
            .split('\n')
            .map(l => l.replace(/\s+/g, ' ').trim())
            .filter(Boolean);

          let score = '';
          for (const line of lines) {
            if (/hinspiel/i.test(line)) continue;
            const sc = line.match(/^(\d+\s*[:\-]\s*\d+)$/);
            if (sc) {
              score = sc[1].replace(/\s+/g, '');
              break;
            }
          }

          const teamIdx = lines.findIndex(l => l.toLowerCase().includes(teamLower));
          if (teamIdx === -1) continue;

          const isMetaLine = (l) =>
            /^(Mo|Di|Mi|Do|Fr|Sa|So)/i.test(l) ||
            /\d{2}\.\d{2}\.\d{4}/.test(l) ||
            /hinspiel/i.test(l) ||
            /^\d+\s*[:\-]\s*\d+$/.test(l) ||
            /^spielbericht/i.test(l) ||
            /^vs\.?$/i.test(l) ||
            l === '-';

          let home = '';
          let away = '';

          const sameLineSplit = lines[teamIdx].split(/\s+(?:-|–|vs\.?|\d+\s*[:\-]\s*\d+)\s+/i);
          if (sameLineSplit.length >= 2) {
            home = sameLineSplit[0].trim();
            away = sameLineSplit[1].trim();
          } else {
            let prevTeam = '';
            for (let i = teamIdx - 1; i >= 0; i--) {
              if (!isMetaLine(lines[i])) {
                prevTeam = lines[i];
                break;
              }
            }
            let nextTeam = '';
            for (let i = teamIdx + 1; i < lines.length; i++) {
              if (!isMetaLine(lines[i])) {
                nextTeam = lines[i];
                break;
              }
            }

            if (!prevTeam && nextTeam) {
              home = lines[teamIdx];
              away = nextTeam;
            } else if (prevTeam) {
              home = prevTeam;
              away = lines[teamIdx];
            }
          }

          if (home && away) {
            const isHome = home.toLowerCase().includes(teamLower);
            const opponent = isHome ? away : home;
            results.push({
              id: `hhedl-st${matchday}-${isoDate}`,
              league: 'hhedl',
              matchday,
              date: isoDate,
              dateLabel,
              time: '19:30',
              home,
              away,
              opponent,
              isHome,
              score
            });
          }
        }
        return results;
      }, { teamName: TEAM_NAME, matchday: day });

      for (const m of foundOnDay) {
        if (!seenIds.has(m.id)) {
          seenIds.add(m.id);
          matches.push(m);
        }
      }
    } catch (err) {
      console.warn(`Spieltag ${day} übersprungen:`, err.message);
    }
  }

  console.log(`HHEDL Spielplan: ${matches.length} Spiele für ${TEAM_NAME} gefunden.`);
  return matches;
}

async function extractPokalMatchesFromCurrentPage(page, fallbackRound = '') {
  return page.evaluate(({ teamName, fallbackRoundLabel }) => {
    const results = [];
    const seen = new Set();
    const teamLower = teamName.toLowerCase();
    const bodyText = document.body ? (document.body.innerText || '') : '';
    if (!bodyText.toLowerCase().includes(teamLower)) return results;

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const inferYear = (mm) => {
      const m = parseInt(mm, 10);
      if (currentMonth >= 9 && m <= 7) return currentYear + 1;
      return currentYear;
    };

    const pad2 = (n) => String(n).padStart(2, '0');
    const toIso = (dd, mm, yyyy) => {
      const y = String(yyyy).length === 2 ? 2000 + parseInt(yyyy, 10) : parseInt(yyyy, 10);
      return `${y}-${pad2(mm)}-${pad2(dd)}`;
    };

    const extractDateRange = (str) => {
      const fullRange = str.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})\s*(?:-|–|bis|to)\s*(\d{1,2})\.(\d{1,2})\.(\d{2,4})/i);
      if (fullRange) {
        return {
          startIso: toIso(fullRange[1], fullRange[2], fullRange[3]),
          endIso: toIso(fullRange[4], fullRange[5], fullRange[6])
        };
      }
      const shortEndRange = str.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})\s*(?:-|–|bis|to)\s*(\d{1,2})\.(\d{1,2})\.?/i);
      if (shortEndRange) {
        return {
          startIso: toIso(shortEndRange[1], shortEndRange[2], shortEndRange[3]),
          endIso: toIso(shortEndRange[4], shortEndRange[5], shortEndRange[3])
        };
      }
      const singleFull = str.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
      if (singleFull) {
        return { startIso: toIso(singleFull[1], singleFull[2], singleFull[3]), endIso: '' };
      }
      const singleShort = str.match(/\b(\d{1,2})\.(\d{1,2})\.(?!\d)/);
      if (singleShort) {
        const y = inferYear(singleShort[2]);
        return { startIso: toIso(singleShort[1], singleShort[2], y), endIso: '' };
      }
      return null;
    };

    const extractTime = (str) => {
      const m = str.match(/\b(\d{1,2}:\d{2})\b/);
      return m ? m[1] : '';
    };

    const extractScore = (str) => {
      if (/hinspiel/i.test(str)) return '';
      const m = str.match(/(?:^|\s)(\d{1,2}\s*:\s*\d{1,2})(?:\s|$)/);
      return m ? m[1].replace(/\s+/g, '') : '';
    };

    const findNearestRoundLabel = (el) => {
      const roundRegex = /(Runde\s*\d+(?:\s*\([^)]+\))?|Vorrunde|Qualifikation|Achtelfinale|Viertelfinale|Halbfinale|Finale|Last\s*\d+|\d+\.\s*Runde)/i;
      let cur = el;
      while (cur && cur !== document.body) {
        let prev = cur.previousElementSibling;
        while (prev) {
          const t = (prev.innerText || '').replace(/\s+/g, ' ').trim();
          const m = t.match(roundRegex);
          if (m) return m[0].trim();
          prev = prev.previousElementSibling;
        }
        cur = cur.parentElement;
      }
      const pageHeading = Array.from(document.querySelectorAll('h1, h2, h3, h4, .title, .headline'))
        .map(h => (h.innerText || '').replace(/\s+/g, ' ').trim())
        .find(t => roundRegex.test(t));
      if (pageHeading) {
        const m = pageHeading.match(roundRegex);
        if (m) return m[0].trim();
      }
      return fallbackRoundLabel || 'HHEDL Pokal';
    };

    const isMetaText = (t) => {
      const s = (t || '').trim();
      if (!s) return true;
      if (/^(Mo|Di|Mi|Do|Fr|Sa|So)\.?,?$/i.test(s)) return true;
      if (/^\d{1,2}\.\d{1,2}\.(\d{2,4})?/.test(s) && s.length <= 28) return true;
      if (/^\d{1,2}:\d{2}(\s*Uhr)?$/i.test(s)) return true;
      if (/^\d{1,2}\s*[:\-]\s*\d{1,2}$/.test(s)) return true;
      if (/^(vs\.?|-|–|:|spielbericht|details|info)$/i.test(s)) return true;
      if (/^(Runde\s*\d+|Vorrunde|Achtelfinale|Viertelfinale|Halbfinale|Finale|Last\s*\d+)$/i.test(s)) return true;
      return false;
    };

    const cleanTeamName = (name) =>
      String(name || '')
        .replace(/\s+/g, ' ')
        .replace(/^[\s\-:]+|[\s\-:]+$/g, '')
        .trim();

    const pushMatch = ({ roundLabel, startIso, endIso, time, home, away, score }) => {
      const hClean = cleanTeamName(home);
      const aClean = cleanTeamName(away);
      if (!hClean && !aClean) return;

      const isHome = hClean ? hClean.toLowerCase().includes(teamLower) : true;
      const opponent = hClean && aClean ? (isHome ? aClean : hClean) : (hClean || aClean);
      if (!opponent || opponent.toLowerCase().includes(teamLower)) return;

      const dateVal = startIso || '2099-12-31';
      const slug = `${roundLabel}-${dateVal}-${opponent}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      if (seen.has(slug)) return;
      seen.add(slug);

      results.push({
        id: `pokal-${slug}`,
        league: 'pokal',
        roundLabel: roundLabel || 'HHEDL Pokal',
        date: dateVal,
        dateEnd: endIso || '',
        time: time || (endIso ? 'Pokalwoche' : '19:30'),
        home: hClean || (isHome ? teamName : opponent),
        away: aClean || (isHome ? opponent : teamName),
        opponent,
        isHome,
        score: score || ''
      });
    };

    const rows = Array.from(document.querySelectorAll('table tr'));
    for (const tr of rows) {
      const rowText = (tr.innerText || '').replace(/\s+/g, ' ').trim();
      if (!rowText || !rowText.toLowerCase().includes(teamLower)) continue;

      const cells = Array.from(tr.querySelectorAll('td'))
        .map(td => (td.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (cells.length < 2) continue;

      const range = extractDateRange(rowText);
      const time = extractTime(rowText);
      const score = extractScore(rowText);
      const roundLabel = findNearestRoundLabel(tr);

      const teamCells = cells.filter(c => !isMetaText(c));
      let home = '';
      let away = '';

      if (teamCells.length >= 2) {
        const ourIdx = teamCells.findIndex(c => c.toLowerCase().includes(teamLower));
        if (ourIdx === 0) {
          home = teamCells[0];
          away = teamCells[1];
        } else if (ourIdx > 0) {
          home = teamCells[ourIdx - 1];
          away = teamCells[ourIdx];
        }
      } else if (teamCells.length === 1) {
        const split = teamCells[0].split(/\s+(?:-|–|vs\.?)\s+/i);
        if (split.length >= 2) {
          home = split[0];
          away = split[1];
        }
      }

      if (home && away) {
        pushMatch({
          roundLabel,
          startIso: range ? range.startIso : '',
          endIso: range ? range.endIso : '',
          time,
          home,
          away,
          score
        });
      }
    }

    if (results.length === 0) {
      const candidates = Array.from(document.querySelectorAll('.card, .match, .game, .row, li, div'));
      const matchedEls = [];

      for (const el of candidates) {
        const txt = (el.innerText || '').trim();
        if (!txt || txt.length > 520 || txt.length < 12) continue;
        if (!txt.toLowerCase().includes(teamLower)) continue;

        const hasSmallerCompleteChild = Array.from(el.children).some(ch => {
          const ct = (ch.innerText || '').trim();
          const hasDateOrScore = /\d{1,2}\.\d{1,2}\./.test(ct) || /\d+\s*:\s*\d+/.test(ct);
          return ct.toLowerCase().includes(teamLower) && hasDateOrScore;
        });
        if (!hasSmallerCompleteChild) matchedEls.push(el);
      }

      for (const el of matchedEls) {
        const block = (el.innerText || '').trim();
        const lines = block
          .split('\n')
          .map(l => l.replace(/\s+/g, ' ').trim())
          .filter(Boolean);

        const range = extractDateRange(block);
        const time = extractTime(block);
        const score = extractScore(block);
        const roundLabel = findNearestRoundLabel(el);

        const teamIdx = lines.findIndex(l => l.toLowerCase().includes(teamLower));
        if (teamIdx === -1) continue;

        let home = '';
        let away = '';
        const sameLineSplit = lines[teamIdx].split(/\s+(?:-|–|vs\.?|\d+\s*[:\-]\s*\d+)\s+/i);
        if (sameLineSplit.length >= 2) {
          home = sameLineSplit[0];
          away = sameLineSplit[1];
        } else {
          const prevTeam = [...lines.slice(0, teamIdx)].reverse().find(l => !isMetaText(l)) || '';
          const nextTeam = lines.slice(teamIdx + 1).find(l => !isMetaText(l)) || '';
          if (!prevTeam && nextTeam) {
            home = lines[teamIdx];
            away = nextTeam;
          } else if (prevTeam) {
            home = prevTeam;
            away = lines[teamIdx];
          }
        }

        if (home && away) {
          pushMatch({
            roundLabel,
            startIso: range ? range.startIso : '',
            endIso: range ? range.endIso : '',
            time,
            home,
            away,
            score
          });
        }
      }
    }

    return results;
  }, { teamName: TEAM_NAME, fallbackRoundLabel: fallbackRound });
}

async function scrapeHHEDLPokal(page) {
  console.log('Lade HHEDL Pokal:', HHEDL_POKAL_URL);
  await page.goto(HHEDL_POKAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1000);

  const allMatches = [];
  const seenIds = new Set();

  const collect = (list) => {
    for (const m of list) {
      const key = `${m.date}-${m.opponent}`.toLowerCase();
      if (!seenIds.has(key)) {
        seenIds.add(key);
        allMatches.push(m);
      }
    }
  };

  collect(await extractPokalMatchesFromCurrentPage(page, 'HHEDL Pokal'));

  const roundLinks = await page.evaluate(() => {
    const links = [];
    const seenHref = new Set();
    for (const a of Array.from(document.querySelectorAll('a[href*="pokal.php"]'))) {
      const href = a.href;
      const label = (a.innerText || '').replace(/\s+/g, ' ').trim();
      if (!href || seenHref.has(href)) continue;
      if (!href.includes('?')) continue;
      seenHref.add(href);
      links.push({ href, label });
    }
    return links.slice(0, 15);
  });

  if (roundLinks.length > 0) {
    console.log(`HHEDL Pokal: ${roundLinks.length} Runden-Links gefunden, prüfe alle...`);
    for (const rl of roundLinks) {
      try {
        await page.goto(rl.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(500);
        collect(await extractPokalMatchesFromCurrentPage(page, rl.label));
      } catch (err) {
        console.warn(`Pokal-Runde übersprungen (${rl.href}):`, err.message);
      }
    }
  }

  console.log(`HHEDL Pokal: ${allMatches.length} Spiele für ${TEAM_NAME} gefunden.`);
  return allMatches;
}

async function scrapeEDEL(page) {
  console.log('Lade EDEL (3K-Darts):', EDEL_TABLE_URL);
  await page.goto(EDEL_TABLE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('table', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(3000);

  const table = await page.evaluate(() => {
    const result = [];
    const rows = Array.from(document.querySelectorAll('table tbody tr, tr'));
    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll('td')).map(td =>
        (td.innerText || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length >= 4) {
        const rankMatch = cells[0].match(/^(\d+)\.?$/);
        if (rankMatch) {
          const teamCell = cells[1] && cells[1].length > 1 ? cells[1] : cells[2] || '';
          const numericCells = cells
            .slice(cells.indexOf(teamCell) + 1)
            .map(c => c.trim())
            .filter(Boolean);
          result.push({
            rank: parseInt(rankMatch[1], 10),
            team: teamCell,
            games: parseInt(numericCells[0], 10) || 0,
            points: parseInt(numericCells[numericCells.length - 1], 10) || 0,
            raw: numericCells
          });
        }
      }
    }
    return result;
  });

  console.log(`EDEL Tabelle: ${table.length} Einträge gefunden.`);

  let matches = [];
  try {
    const teamLink = page.locator('a, td, button').filter({ hasText: /Los Dartos/i }).first();
    const planTab = page.locator('a, button, [role="tab"]').filter({ hasText: /Spielplan|Match plan|Matches/i }).first();

    if ((await teamLink.count()) > 0) {
      await teamLink.click({ timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(3000);
    } else if ((await planTab.count()) > 0) {
      await planTab.click({ timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(3000);
    }

    matches = await page.evaluate((teamName) => {
      const found = [];
      const seen = new Set();
      const teamLower = teamName.toLowerCase();
      const rows = Array.from(document.querySelectorAll('tr, [class*="match"], [class*="game"], li'));

      for (const row of rows) {
        const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 240 || text.length < 15) continue;
        if (!text.toLowerCase().includes(teamLower)) continue;

        const dateMatch = text.match(/(\d{2})\.(\d{2})\.(\d{2,4})/);
        if (!dateMatch) continue;

        const year = dateMatch[3].length === 2 ? 2000 + parseInt(dateMatch[3], 10) : parseInt(dateMatch[3], 10);
        const isoDate = `${year}-${dateMatch[2]}-${dateMatch[1]}`;
        const timeMatch = text.match(/\b(\d{2}:\d{2})\b/);
        const scoreMatch = text.match(/\b(\d+\s*\(\d+\).*?\d+\s*\(\d+\)|\d+\s*:\s*\d+)\b/);

        const key = `${isoDate}-${text.slice(0, 40)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const cleanRest = text
          .replace(/\d{2}\.\d{2}\.\d{2,4}/g, '')
          .replace(/\d{2}:\d{2}/g, '')
          .replace(/\d+\s*\(\d+\)/g, '')
          .replace(/Spieltag\s*\d+/gi, '')
          .replace(/\s+/g, ' ')
          .trim();

        const parts = cleanRest
          .split(new RegExp(teamName, 'i'))
          .map(s => s.replace(/^[\s\-:]+|[\s\-:]+$/g, ''))
          .filter(Boolean);

        const isHome = cleanRest.toLowerCase().indexOf(teamLower) < Math.max(4, cleanRest.length / 3);
        const opponent = parts[0] || 'EDEL-Gegner';

        found.push({
          id: `edel-${isoDate}-${found.length}`,
          league: 'edel',
          date: isoDate,
          dateLabel: `${dateMatch[1]}.${dateMatch[2]}.${year}`,
          time: timeMatch ? timeMatch[1] : '19:30',
          opponent,
          isHome,
          score: scoreMatch ? scoreMatch[1].trim() : '',
          rawText: text
        });
      }
      return found;
    }, TEAM_NAME);
  } catch (err) {
    console.warn('EDEL Spielplan Fehler:', err.message);
  }

  console.log(`EDEL Spielplan: ${matches.length} Einträge gefunden.`);
  return { table, matches };
}

async function main() {
  const existing = loadExistingData();
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      locale: 'de-DE',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    });
    const page = await context.newPage();

    let hhedlTable = existing.hhedl?.table || [];
    let hhedlMatches = existing.hhedl?.matches || [];
    let pokalMatches = existing.pokal?.matches || [];
    let edelTable = existing.edel?.table || [];
    let edelMatches = existing.edel?.matches || [];
    let teams = existing.teams || {};

    try {
      const { rows: scrapedTable, teamLinks } = await scrapeHHEDLTable(page);
      if (scrapedTable.length > 0) hhedlTable = scrapedTable;
      if (teamLinks.length > 0) {
        teams = await scrapeHHEDLTeams(page, teamLinks, teams);
      }
    } catch (err) {
      console.error('Fehler bei HHEDL Tabelle / Team-Infos:', err.message);
    }

    try {
      const scrapedMatches = await scrapeHHEDLSchedule(page);
      if (scrapedMatches.length > 0) hhedlMatches = scrapedMatches;
    } catch (err) {
      console.error('Fehler bei HHEDL Spielplan:', err.message);
    }

    try {
      const scrapedPokal = await scrapeHHEDLPokal(page);
      if (scrapedPokal.length > 0) pokalMatches = scrapedPokal;
    } catch (err) {
      console.error('Fehler bei HHEDL Pokal:', err.message);
    }

    try {
      const edelData = await scrapeEDEL(page);
      if (edelData.table.length > 0) edelTable = edelData.table;
      if (edelData.matches.length > 0) edelMatches = edelData.matches;
    } catch (err) {
      console.error('Fehler bei EDEL (3K-Darts):', err.message);
    }

    const output = {
      updatedAt: new Date().toISOString(),
      source: {
        hhedlTable: HHEDL_TABLE_URL,
        hhedlSchedule: HHEDL_MATCHDAY_BASE + '1..30',
        hhedlPokal: HHEDL_POKAL_URL,
        edelTable: EDEL_TABLE_URL
      },
      teams,
      hhedl: {
        table: hhedlTable,
        matches: hhedlMatches
      },
      pokal: {
        matches: pokalMatches
      },
      edel: {
        table: edelTable,
        matches: edelMatches
      }
    };

    fs.writeFileSync('data.json', JSON.stringify(output, null, 2), 'utf8');
    console.log('data.json erfolgreich gespeichert!');
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('Kritischer Fehler:', err);
  process.exit(1);
});
