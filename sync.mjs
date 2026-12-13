import fs from 'node:fs';
import { chromium } from 'playwright';

const HHEDL_TABLE_URL = 'https://www.hhedl.de/tabellen.php?liga=4';
const HHEDL_SCHEDULE_URL = 'https://www.hhedl.de/spielplan_drucken.php?liga=4';
const EDEL_TABLE_URL = 'https://portal.3k-darts.com/frontend/events/11/event/8561/table';
const TEAM_NAME = 'Los Dartos';

function clean(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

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
    hhedl: { table: [], matches: [] },
    edel: { table: [], matches: [] }
  };
}

async function scrapeHHEDLTable(page) {
  console.log('Lade HHEDL Tabelle:', HHEDL_TABLE_URL);
  await page.goto(HHEDL_TABLE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  const rows = await page.evaluate(() => {
    const result = [];
    const tables = Array.from(document.querySelectorAll('table'));

    for (const table of tables) {
      const trs = Array.from(table.querySelectorAll('tr'));
      for (const tr of trs) {
        const cells = Array.from(tr.querySelectorAll('td')).map(td =>
          (td.innerText || '').replace(/\s+/g, ' ').trim()
        );
        if (cells.length >= 7) {
          const rankMatch = cells[0].match(/^(\d+)\.?$/);
          if (rankMatch) {
            result.push({
              rank: parseInt(rankMatch[1], 10),
              team: cells[1],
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
    return result;
  });

  console.log(`HHEDL Tabelle: ${rows.length} Teams gefunden.`);
  return rows;
}

async function scrapeHHEDLSchedule(page) {
  console.log('Lade HHEDL Spielplan:', HHEDL_SCHEDULE_URL);
  await page.goto(HHEDL_SCHEDULE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  const matches = await page.evaluate((teamName) => {
    const found = [];
    const teamLower = teamName.toLowerCase();
    const rows = Array.from(document.querySelectorAll('tr'));
    let currentYear = new Date().getFullYear();

    for (const tr of rows) {
      const text = (tr.innerText || '').replace(/\s+/g, ' ').trim();

      // Jahr aus Spielwochen-Ueberschrift erkennen (z. B. "05.10. - 09.10.2026")
      const yearMatch = text.match(/\b(202\d)\b/);
      if (yearMatch) {
        currentYear = parseInt(yearMatch[1], 10);
      }

      if (!text.toLowerCase().includes(teamLower)) continue;

      const cells = Array.from(tr.querySelectorAll('td')).map(td =>
        (td.innerText || '').replace(/\s+/g, ' ').trim()
      );

      // Datum suchen (z. B. "Mo. 05.10." oder "15.02.27")
      const dateMatch = text.match(/(\d{2})\.(\d{2})\.(\d{2,4})?/);
      let isoDate = '';
      let dateLabel = '';

      if (dateMatch) {
        const day = dateMatch[1];
        const month = dateMatch[2];
        let year = currentYear;
        if (dateMatch[3]) {
          year = dateMatch[3].length === 2 ? 2000 + parseInt(dateMatch[3], 10) : parseInt(dateMatch[3], 10);
        }
        isoDate = `${year}-${month}-${day}`;
        dateLabel = `${day}.${month}.${year}`;
      }

      // Heim- und Gastteam extrahieren
      let home = '';
      let away = '';
      let score = '';

      if (cells.length >= 4) {
        // Typisches Tabellenformat: [Datum, Heim, Ergebnis/Bindestrich, Gast]
        const teamIdx = cells.findIndex(c => c.toLowerCase().includes(teamLower));
        if (teamIdx >= 0) {
          const filtered = cells.filter(c => c && !/^(Mo|Di|Mi|Do|Fr|Sa|So)\.?/i.test(c) && !/^\d{2}\.\d{2}\./.test(c));
          if (filtered.length >= 3) {
            home = filtered[0];
            score = filtered[1];
            away = filtered[2];
          } else if (filtered.length === 2) {
            home = filtered[0];
            away = filtered[1];
          }
        }
      }

      if (!home || !away) {
        // Fallback ueber Textzeile splitten
        const cleaned = text.replace(/^(Mo|Di|Mi|Do|Fr|Sa|So)\.?\s*\d{2}\.\d{2}\.(\d{2,4})?\s*/i, '');
        const parts = cleaned.split(/\s+(?:\d+\s*[-:]\s*\d+|[-–:])\s+/);
        if (parts.length >= 2) {
          home = parts[0].trim();
          away = parts[1].trim();
        }
        const scoreMatch = cleaned.match(/\b(\d+\s*[-:]\s*\d+)\b/);
        if (scoreMatch) score = scoreMatch[1];
      }

      if (home && away) {
        const isHome = home.toLowerCase().includes(teamLower);
        const opponent = isHome ? away : home;
        const cleanScore = /\d/.test(score) ? score.replace(/\s+/g, '') : '';

        found.push({
          id: `hhedl-${isoDate || found.length}-${opponent.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          league: 'hhedl',
          date: isoDate,
          dateLabel,
          time: '19:30',
          home,
          away,
          opponent,
          isHome,
          score: cleanScore
        });
      }
    }

    return found;
  }, TEAM_NAME);

  console.log(`HHEDL Spielplan: ${matches.length} Spiele fuer ${TEAM_NAME} gefunden.`);
  return matches;
}

async function scrapeEDEL(page) {
  console.log('Lade EDEL (3K-Darts):', EDEL_TABLE_URL);
  await page.goto(EDEL_TABLE_URL, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);

  // Tabelle aus 3K-Darts auslesen
  const table = await page.evaluate(() => {
    const result = [];
    const rows = Array.from(document.querySelectorAll('table tbody tr, .table tbody tr, tr'));

    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll('td')).map(td =>
        (td.innerText || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.length >= 4) {
        const rankMatch = cells[0].match(/^(\d+)\.?$/);
        if (rankMatch) {
          // Teamname ist meist in Spalte 1 oder 2 (falls ein Logo-Icon in Spalte 1 ist)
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

  console.log(`EDEL Tabelle: ${table.length} Eintraege gefunden.`);

  // Versuch, den Spielplan-Reiter auf 3K-Darts zu oeffnen (falls vorhanden)
  let matches = [];
  try {
    const scheduleUrl = EDEL_TABLE_URL.replace(/\/table\/?$/, '/matches');
    const resp = await page.goto(scheduleUrl, { waitUntil: 'networkidle', timeout: 45000 });
    if (resp && resp.ok()) {
      await page.waitForTimeout(2500);
      matches = await page.evaluate((teamName) => {
        const found = [];
        const teamLower = teamName.toLowerCase();
        const rows = Array.from(document.querySelectorAll('tr, .match-row, [class*="match"]'));

        for (const row of rows) {
          const text = (row.innerText || '').replace(/\s+/g, ' ').trim();
          if (!text.toLowerCase().includes(teamLower)) continue;
          if (text.length > 220) continue;

          const dateMatch = text.match(/(\d{2})\.(\d{2})\.(\d{2,4})/);
          let isoDate = '';
          let dateLabel = '';
          if (dateMatch) {
            const year = dateMatch[3].length === 2 ? 2000 + parseInt(dateMatch[3], 10) : parseInt(dateMatch[3], 10);
            isoDate = `${year}-${dateMatch[2]}-${dateMatch[1]}`;
            dateLabel = `${dateMatch[1]}.${dateMatch[2]}.${year}`;
          }

          const timeMatch = text.match(/\b(\d{2}:\d{2})\b/);
          const scoreMatch = text.match(/\b(\d+\s*:\s*\d+)\b/);

          found.push({
            id: `edel-${isoDate || found.length}-${found.length}`,
            league: 'edel',
            date: isoDate,
            dateLabel,
            time: timeMatch ? timeMatch[1] : '19:30',
            rawText: text,
            score: scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : ''
          });
        }
        return found;
      }, TEAM_NAME);
    }
  } catch (err) {
    console.warn('EDEL Spielplan konnte nicht automatisch geladen werden:', err.message);
  }

  console.log(`EDEL Spielplan: ${matches.length} Eintraege gefunden.`);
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
    let edelTable = existing.edel?.table || [];
    let edelMatches = existing.edel?.matches || [];

    try {
      const scrapedTable = await scrapeHHEDLTable(page);
      if (scrapedTable.length > 0) hhedlTable = scrapedTable;
    } catch (err) {
      console.error('Fehler bei HHEDL Tabelle:', err.message);
    }

    try {
      const scrapedMatches = await scrapeHHEDLSchedule(page);
      if (scrapedMatches.length > 0) hhedlMatches = scrapedMatches;
    } catch (err) {
      console.error('Fehler bei HHEDL Spielplan:', err.message);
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
        hhedlSchedule: HHEDL_SCHEDULE_URL,
        edelTable: EDEL_TABLE_URL
      },
      hhedl: {
        table: hhedlTable,
        matches: hhedlMatches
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
