/* ============================================================================
   LOS DARTOS – PROFI-TURNIER-MODUL (turnier.js)
   Enthält Schweizer System, K.-o., Doppel-K.-o., Jeder gegen Jeden,
   Gruppen + K.-o., DYP / Feste Teams / Monster-DYP, Highlights & Archiv
   ============================================================================ */

export function createTurnierModule(ctx) {
  const {
    getState,
    ui,
    persistState,
    esc,
    fmtDate,
    offsetISO,
    showToast,
    openModal,
    closeModal
  } = ctx;

  function setTourneySetting(key, val) {
    ui[key] = val;
    renderTurnier();
  }

  function setTourneyMode(m) {
    ui.tourneyMode = m;
    renderTurnier();
  }

  function setTourneyCategory(cat) {
    ui.tourneyCategory = cat;
    if (cat === 'monster_dyp' && ui.tourneyMode !== 'swiss' && ui.tourneyMode !== 'rr') {
      ui.tourneyMode = 'swiss';
    }
    renderTurnier();
  }

  function setTourneyActiveTab(tab) {
    ui.tourneyActiveTab = tab;
    renderTurnier();
  }

  function toggleTourneyPlayer(name) {
    const i = ui.tourneySelected.indexOf(name);
    if (i >= 0) {
      ui.tourneySelected.splice(i, 1);
      ui.tourneyFixedTeams = ui.tourneyFixedTeams.filter(t => t.p1 !== name && t.p2 !== name);
    } else {
      ui.tourneySelected.push(name);
    }
    renderTurnier();
  }

  function selectAllTourneyPlayers() {
    const appState = getState();
    ui.tourneySelected = [...appState.players.map(p => p.name), ...ui.tourneyGuests];
    renderTurnier();
  }

  function clearTourneyPlayers() {
    ui.tourneySelected = [];
    ui.tourneyFixedTeams = [];
    renderTurnier();
  }

  function addTourneyGuest() {
    const inp = document.getElementById('t-guest-input');
    const name = (inp?.value || '').trim();
    if (!name) return;
    if (!ui.tourneyGuests.includes(name)) ui.tourneyGuests.push(name);
    if (!ui.tourneySelected.includes(name)) ui.tourneySelected.push(name);
    inp.value = '';
    renderTurnier();
  }

  function addFixedDoubleTeam() {
    const p1El = document.getElementById('fd-p1');
    const p2El = document.getElementById('fd-p2');
    if (!p1El || !p2El) return;
    const p1 = p1El.value;
    const p2 = p2El.value;
    if (!p1 || !p2 || p1 === p2) {
      showToast('Bitte zwei verschiedene Spieler wählen!');
      return;
    }
    ui.tourneyFixedTeams.push({ id: 'ft-' + Date.now(), p1, p2, name: `${p1} & ${p2}` });
    renderTurnier();
  }

  function autoPairRemainingDoubles() {
    const used = new Set(ui.tourneyFixedTeams.flatMap(t => [t.p1, t.p2]));
    const free = ui.tourneySelected.filter(n => !used.has(n));
    if (free.length < 2) {
      showToast('Keine freien Spieler zum Paaren übrig');
      return;
    }
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    for (let i = 0; i + 1 < free.length; i += 2) {
      ui.tourneyFixedTeams.push({
        id: 'ft-' + Date.now() + '-' + i,
        p1: free[i],
        p2: free[i + 1],
        name: `${free[i]} & ${free[i + 1]}`
      });
    }
    renderTurnier();
    showToast('Doppel-Teams zugelost');
  }

  function removeFixedDoubleTeam(idx) {
    ui.tourneyFixedTeams.splice(idx, 1);
    renderTurnier();
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getPointsConfig(sys) {
    if (sys === '3-1-0') return { win: 3, draw: 1, loss: 0 };
    if (sys === '1-0.5-0') return { win: 1, draw: 0.5, loss: 0 };
    return { win: 2, draw: 1, loss: 0 };
  }

  function assignBoardsToMatches(matches, boardCount) {
    const boards = Math.max(1, boardCount || 3);
    matches.forEach((m, idx) => {
      if (m.p1 === 'FREILOS' || m.p2 === 'FREILOS') {
        m.board = null;
      } else {
        m.board = (idx % boards) + 1;
      }
    });
  }

  function buildEntrantsFromSetup() {
    const selected = [...ui.tourneySelected];
    if (ui.tourneyCategory === 'single') {
      if (selected.length < 2) {
        showToast('Mindestens 2 Spieler auswählen!');
        return null;
      }
      return shuffleArray(selected).map((name, i) => ({ id: 'ent-' + i, name, members: [name] }));
    }

    if (ui.tourneyCategory === 'double_dyp') {
      if (selected.length < 4 || selected.length % 2 !== 0) {
        showToast('Für Zufalls-Doppel bitte eine gerade Zahl (mind. 4 Spieler) wählen!');
        return null;
      }
      const shuffled = shuffleArray(selected);
      const teams = [];
      for (let i = 0; i < shuffled.length; i += 2) {
        teams.push({
          id: 'ent-' + (i / 2),
          name: `${shuffled[i]} & ${shuffled[i + 1]}`,
          members: [shuffled[i], shuffled[i + 1]]
        });
      }
      return shuffleArray(teams);
    }

    if (ui.tourneyCategory === 'double_fixed') {
      if (ui.tourneyFixedTeams.length < 2) {
        showToast('Bitte mindestens 2 Doppel-Teams bilden!');
        return null;
      }
      return shuffleArray(ui.tourneyFixedTeams).map((ft, i) => ({
        id: 'ent-' + i,
        name: ft.name,
        members: [ft.p1, ft.p2]
      }));
    }

    if (ui.tourneyCategory === 'monster_dyp') {
      if (selected.length < 4) {
        showToast('Für Monster-DYP mindestens 4 Spieler wählen!');
        return null;
      }
      return shuffleArray(selected).map((name, i) => ({ id: 'ent-' + i, name, members: [name] }));
    }
    return null;
  }

  function computeSwissStandings(t) {
    const ptsCfg = getPointsConfig(t.settings.swissPointsSystem);
    const stats = {};
    t.entrants.forEach(e => {
      stats[e.name] = {
        name: e.name,
        sp: 0, s: 0, u: 0, n: 0,
        legsFor: 0, legsAgainst: 0, diff: 0,
        pkt: 0, buchholz: 0,
        opponents: [],
        partners: [],
        hadBye: false
      };
    });

    (t.rounds || []).forEach(round => {
      round.matches.forEach(m => {
        if (m.isBye) {
          const st = stats[m.p1];
          if (st) {
            st.sp++;
            st.s++;
            st.hadBye = true;
            const byeLegs = t.settings.swissByeMode === 'half' ? 1 : 2;
            st.legsFor += byeLegs;
            st.diff += byeLegs;
            st.pkt += t.settings.swissByeMode === 'half' ? ptsCfg.draw : ptsCfg.win;
          }
          return;
        }

        const n1 = parseInt(m.s1, 10);
        const n2 = parseInt(m.s2, 10);
        if (isNaN(n1) || isNaN(n2)) return;

        if (t.category === 'monster_dyp' && Array.isArray(m.team1Members) && Array.isArray(m.team2Members)) {
          m.team1Members.forEach(p => {
            const st = stats[p];
            if (!st) return;
            st.sp++;
            st.legsFor += n1;
            st.legsAgainst += n2;
            st.diff += (n1 - n2);
            m.team1Members.forEach(partner => { if (partner !== p) st.partners.push(partner); });
            m.team2Members.forEach(opp => st.opponents.push(opp));
            if (n1 > n2) { st.s++; st.pkt += ptsCfg.win; }
            else if (n2 > n1) { st.n++; st.pkt += ptsCfg.loss; }
            else { st.u++; st.pkt += ptsCfg.draw; }
          });
          m.team2Members.forEach(p => {
            const st = stats[p];
            if (!st) return;
            st.sp++;
            st.legsFor += n2;
            st.legsAgainst += n1;
            st.diff += (n2 - n1);
            m.team2Members.forEach(partner => { if (partner !== p) st.partners.push(partner); });
            m.team1Members.forEach(opp => st.opponents.push(opp));
            if (n2 > n1) { st.s++; st.pkt += ptsCfg.win; }
            else if (n1 > n2) { st.n++; st.pkt += ptsCfg.loss; }
            else { st.u++; st.pkt += ptsCfg.draw; }
          });
        } else {
          const st1 = stats[m.p1];
          const st2 = stats[m.p2];
          if (!st1 || !st2) return;
          st1.sp++; st2.sp++;
          st1.legsFor += n1; st1.legsAgainst += n2; st1.diff += (n1 - n2);
          st2.legsFor += n2; st2.legsAgainst += n1; st2.diff += (n2 - n1);
          st1.opponents.push(m.p2);
          st2.opponents.push(m.p1);
          if (n1 > n2) {
            st1.s++; st1.pkt += ptsCfg.win;
            st2.n++; st2.pkt += ptsCfg.loss;
          } else if (n2 > n1) {
            st2.s++; st2.pkt += ptsCfg.win;
            st1.n++; st1.pkt += ptsCfg.loss;
          } else {
            st1.u++; st1.pkt += ptsCfg.draw;
            st2.u++; st2.pkt += ptsCfg.draw;
          }
        }
      });
    });

    Object.values(stats).forEach(st => {
      st.buchholz = st.opponents.reduce((sum, oppName) => sum + (stats[oppName] ? stats[oppName].pkt : 0), 0);
    });

    const tb = t.settings.swissTieBreaker || 'buchholz';
    return Object.values(stats).sort((a, b) => {
      if (b.pkt !== a.pkt) return b.pkt - a.pkt;
      if (tb === 'legdiff') {
        if (b.diff !== a.diff) return b.diff - a.diff;
        if (b.legsFor !== a.legsFor) return b.legsFor - a.legsFor;
        return b.buchholz - a.buchholz;
      }
      if (tb === 'direct') {
        let directDiff = 0;
        (t.rounds || []).forEach(r => r.matches.forEach(m => {
          if (m.isBye) return;
          const n1 = parseInt(m.s1, 10), n2 = parseInt(m.s2, 10);
          if (isNaN(n1) || isNaN(n2)) return;
          if (m.p1 === a.name && m.p2 === b.name) directDiff += (n1 - n2);
          if (m.p1 === b.name && m.p2 === a.name) directDiff += (n2 - n1);
        }));
        if (directDiff !== 0) return directDiff > 0 ? -1 : 1;
        if (b.diff !== a.diff) return b.diff - a.diff;
        return b.buchholz - a.buchholz;
      }
      if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
      if (b.diff !== a.diff) return b.diff - a.diff;
      return b.legsFor - a.legsFor;
    });
  }

  function generateSwissRound(t) {
    const roundNum = (t.rounds ? t.rounds.length : 0) + 1;
    const standings = computeSwissStandings(t);

    if (t.category === 'monster_dyp') {
      const pool = roundNum === 1 ? shuffleArray(standings) : [...standings];
      const matches = [];
      let byePlayer = null;
      if (pool.length % 2 === 1) {
        for (let i = pool.length - 1; i >= 0; i--) {
          if (!pool[i].hadBye) { byePlayer = pool.splice(i, 1)[0]; break; }
        }
        if (!byePlayer) byePlayer = pool.pop();
      }
      while (pool.length >= 4) {
        const block = pool.splice(0, 4);
        const t1 = [block[0].name, block[3].name];
        const t2 = [block[1].name, block[2].name];
        matches.push({
          p1: `${t1[0]} & ${t1[1]}`,
          p2: `${t2[0]} & ${t2[1]}`,
          team1Members: t1,
          team2Members: t2,
          s1: '', s2: '', isBye: false
        });
      }
      if (pool.length === 2) {
        matches.push({
          p1: pool[0].name,
          p2: pool[1].name,
          team1Members: [pool[0].name],
          team2Members: [pool[1].name],
          s1: '', s2: '', isBye: false
        });
      }
      if (byePlayer) {
        matches.push({ p1: byePlayer.name, p2: 'FREILOS', s1: '2', s2: '0', isBye: true });
      }
      assignBoardsToMatches(matches, t.settings.boards);
      return { roundNum, matches };
    }

    let ordered = roundNum === 1 ? shuffleArray(standings) : [...standings];
    if (t.settings.swissPairing === 'random_bucket' && roundNum > 1) {
      const buckets = new Map();
      ordered.forEach(s => {
        if (!buckets.has(s.pkt)) buckets.set(s.pkt, []);
        buckets.get(s.pkt).push(s);
      });
      ordered = Array.from(buckets.keys())
        .sort((a, b) => b - a)
        .flatMap(k => shuffleArray(buckets.get(k)));
    }

    let byeEntrant = null;
    if (ordered.length % 2 === 1) {
      for (let i = ordered.length - 1; i >= 0; i--) {
        if (!ordered[i].hadBye) { byeEntrant = ordered.splice(i, 1)[0]; break; }
      }
      if (!byeEntrant) byeEntrant = ordered.pop();
    }

    if (t.settings.swissPairing === 'accelerated' && roundNum <= 2 && ordered.length >= 6) {
      const half = Math.floor(ordered.length / 2);
      const top = ordered.slice(0, half);
      const bot = ordered.slice(half);
      const interleaved = [];
      for (let i = 0; i < half; i++) {
        interleaved.push(top[i]);
        if (bot[i]) interleaved.push(bot[i]);
      }
      ordered = interleaved;
    }

    function pairBacktrack(rem) {
      if (rem.length === 0) return [];
      const first = rem[0];
      for (let i = 1; i < rem.length; i++) {
        const cand = rem[i];
        if (!first.opponents.includes(cand.name)) {
          const nextRem = rem.filter((_, idx) => idx !== 0 && idx !== i);
          const sub = pairBacktrack(nextRem);
          if (sub !== null) {
            return [{ p1: first.name, p2: cand.name, s1: '', s2: '', isBye: false }, ...sub];
          }
        }
      }
      return null;
    }

    let matches = pairBacktrack(ordered);
    if (!matches) {
      matches = [];
      for (let i = 0; i < ordered.length; i += 2) {
        matches.push({ p1: ordered[i].name, p2: ordered[i + 1].name, s1: '', s2: '', isBye: false });
      }
    }

    if (byeEntrant) {
      const byeLegs = t.settings.swissByeMode === 'half' ? '1' : '2';
      matches.push({ p1: byeEntrant.name, p2: 'FREILOS', s1: byeLegs, s2: '0', isBye: true });
    }

    assignBoardsToMatches(matches, t.settings.boards);
    return { roundNum, matches };
  }

  function buildKoBracket(names, withThirdPlace, boards) {
    let size = 2;
    while (size < names.length) size *= 2;
    const padded = [...names];
    while (padded.length < size) padded.push('FREILOS');

    const rounds = [];
    const firstRound = [];
    for (let i = 0; i < size; i += 2) {
      const p1 = padded[i], p2 = padded[i + 1];
      const m = { p1, p2, s1: '', s2: '', winner: '', loser: '' };
      if (p1 === 'FREILOS') { m.winner = p2; m.loser = 'FREILOS'; }
      else if (p2 === 'FREILOS') { m.winner = p1; m.loser = 'FREILOS'; }
      firstRound.push(m);
    }
    assignBoardsToMatches(firstRound, boards);
    rounds.push(firstRound);

    let curCount = firstRound.length;
    while (curCount > 1) {
      curCount /= 2;
      const nextR = [];
      for (let i = 0; i < curCount; i++) nextR.push({ p1: '', p2: '', s1: '', s2: '', winner: '', loser: '' });
      assignBoardsToMatches(nextR, boards);
      rounds.push(nextR);
    }

    const thirdPlaceMatch = (withThirdPlace && rounds.length >= 2)
      ? { p1: '', p2: '', s1: '', s2: '', winner: '', board: 1 }
      : null;

    propagateKoBracket(rounds, thirdPlaceMatch);
    return { rounds, thirdPlaceMatch, winner: '' };
  }

  function propagateKoBracket(rounds, thirdPlaceMatch) {
    for (let r = 0; r < rounds.length - 1; r++) {
      for (let m = 0; m < rounds[r].length; m++) {
        const match = rounds[r][m];
        const nextMatch = rounds[r + 1][Math.floor(m / 2)];
        if (m % 2 === 0) nextMatch.p1 = match.winner || '';
        else nextMatch.p2 = match.winner || '';

        if (nextMatch.p1 === 'FREILOS' && nextMatch.p2 && nextMatch.p2 !== 'FREILOS') {
          nextMatch.winner = nextMatch.p2; nextMatch.loser = 'FREILOS';
        } else if (nextMatch.p2 === 'FREILOS' && nextMatch.p1 && nextMatch.p1 !== 'FREILOS') {
          nextMatch.winner = nextMatch.p1; nextMatch.loser = 'FREILOS';
        }
      }
    }
    if (thirdPlaceMatch && rounds.length >= 2) {
      const semi = rounds[rounds.length - 2];
      thirdPlaceMatch.p1 = semi[0] ? (semi[0].loser || '') : '';
      thirdPlaceMatch.p2 = semi[1] ? (semi[1].loser || '') : '';
    }
  }

  function buildDoubleKoBracket(names, boards) {
    let size = 4;
    while (size < names.length) size *= 2;
    const padded = [...names];
    while (padded.length < size) padded.push('FREILOS');

    const k = Math.log2(size);
    const wbRounds = [];
    const wbR0 = [];
    for (let i = 0; i < size; i += 2) {
      const p1 = padded[i], p2 = padded[i + 1];
      const m = { p1, p2, s1: '', s2: '', winner: '', loser: '' };
      if (p1 === 'FREILOS') { m.winner = p2; m.loser = 'FREILOS'; }
      else if (p2 === 'FREILOS') { m.winner = p1; m.loser = 'FREILOS'; }
      wbR0.push(m);
    }
    assignBoardsToMatches(wbR0, boards);
    wbRounds.push(wbR0);

    let cnt = wbR0.length;
    while (cnt > 1) {
      cnt /= 2;
      const r = Array.from({ length: cnt }, () => ({ p1: '', p2: '', s1: '', s2: '', winner: '', loser: '' }));
      assignBoardsToMatches(r, boards);
      wbRounds.push(r);
    }

    const lbRounds = [];
    let lbMatchCount = size / 4;
    for (let j = 0; j < k - 1; j++) {
      const rEven = Array.from({ length: lbMatchCount }, () => ({ p1: '', p2: '', s1: '', s2: '', winner: '', loser: '' }));
      assignBoardsToMatches(rEven, boards);
      lbRounds.push(rEven);

      const rOdd = Array.from({ length: lbMatchCount }, () => ({ p1: '', p2: '', s1: '', s2: '', winner: '', loser: '' }));
      assignBoardsToMatches(rOdd, boards);
      lbRounds.push(rOdd);

      lbMatchCount = Math.max(1, lbMatchCount / 2);
    }

    const grandFinal = { p1: '', p2: '', s1: '', s2: '', winner: '', board: 1 };
    const dko = { wbRounds, lbRounds, grandFinal, resetFinal: null, winner: '' };
    propagateDoubleKo(dko);
    return dko;
  }

  function autoResolveBye(m) {
    if (!m) return;
    if (m.p1 === 'FREILOS' && m.p2 === 'FREILOS') {
      m.winner = 'FREILOS'; m.loser = 'FREILOS';
    } else if (m.p1 === 'FREILOS' && m.p2 && m.p2 !== 'FREILOS') {
      m.winner = m.p2; m.loser = 'FREILOS';
    } else if (m.p2 === 'FREILOS' && m.p1 && m.p1 !== 'FREILOS') {
      m.winner = m.p1; m.loser = 'FREILOS';
    }
  }

  function propagateDoubleKo(dko) {
    const { wbRounds, lbRounds, grandFinal } = dko;
    for (let r = 0; r < wbRounds.length; r++) {
      wbRounds[r].forEach(autoResolveBye);
      if (r < wbRounds.length - 1) {
        for (let m = 0; m < wbRounds[r].length; m++) {
          const nxt = wbRounds[r + 1][Math.floor(m / 2)];
          if (m % 2 === 0) nxt.p1 = wbRounds[r][m].winner || '';
          else nxt.p2 = wbRounds[r][m].winner || '';
        }
      }
    }

    const numStages = wbRounds.length - 1;
    for (let j = 0; j < numStages; j++) {
      const rEven = lbRounds[2 * j];
      const rOdd = lbRounds[2 * j + 1];

      if (j === 0) {
        for (let m = 0; m < rEven.length; m++) {
          rEven[m].p1 = wbRounds[0][2 * m] ? (wbRounds[0][2 * m].loser || '') : '';
          rEven[m].p2 = wbRounds[0][2 * m + 1] ? (wbRounds[0][2 * m + 1].loser || '') : '';
        }
      } else {
        const prevOdd = lbRounds[2 * j - 1];
        for (let m = 0; m < rEven.length; m++) {
          rEven[m].p1 = prevOdd[2 * m] ? (prevOdd[2 * m].winner || '') : '';
          rEven[m].p2 = prevOdd[2 * m + 1] ? (prevOdd[2 * m + 1].winner || '') : '';
        }
      }
      rEven.forEach(autoResolveBye);

      const wbDropRound = wbRounds[j + 1];
      for (let m = 0; m < rOdd.length; m++) {
        rOdd[m].p1 = rEven[m].winner || '';
        const dropIdx = wbDropRound.length - 1 - m;
        rOdd[m].p2 = wbDropRound[dropIdx] ? (wbDropRound[dropIdx].loser || '') : '';
      }
      rOdd.forEach(autoResolveBye);
    }

    const wbFinal = wbRounds[wbRounds.length - 1][0];
    const lbFinal = lbRounds[lbRounds.length - 1][0];
    grandFinal.p1 = wbFinal ? (wbFinal.winner || '') : '';
    grandFinal.p2 = lbFinal ? (lbFinal.winner || '') : '';

    if (dko.resetFinal && dko.resetFinal.winner) {
      dko.winner = dko.resetFinal.winner;
    } else if (grandFinal.winner && grandFinal.winner === grandFinal.p1) {
      dko.winner = grandFinal.winner;
    } else if (!dko.resetFinal && grandFinal.winner && grandFinal.winner === grandFinal.p2) {
      dko.winner = grandFinal.winner;
    } else {
      dko.winner = '';
    }
  }

  function generateRoundRobinRounds(names, doubleRound, boards) {
    const list = [...names];
    if (list.length % 2 === 1) list.push('FREILOS');
    const n = list.length;
    const numRounds = n - 1;
    const rounds = [];

    const fixed = list[0];
    let rotating = list.slice(1);

    for (let r = 0; r < numRounds; r++) {
      const roundMatches = [];
      const full = [fixed, ...rotating];
      for (let i = 0; i < n / 2; i++) {
        const a = full[i];
        const b = full[n - 1 - i];
        if (a !== 'FREILOS' && b !== 'FREILOS') {
          roundMatches.push(r % 2 === 0 ? { p1: a, p2: b, s1: '', s2: '' } : { p1: b, p2: a, s1: '', s2: '' });
        }
      }
      assignBoardsToMatches(roundMatches, boards);
      rounds.push({ roundNum: r + 1, matches: roundMatches });
      rotating = [rotating[rotating.length - 1], ...rotating.slice(0, rotating.length - 1)];
    }

    if (doubleRound) {
      const secondLeg = rounds.map((r, idx) => {
        const revMatches = r.matches.map(m => ({ p1: m.p2, p2: m.p1, s1: '', s2: '' }));
        assignBoardsToMatches(revMatches, boards);
        return { roundNum: numRounds + idx + 1, matches: revMatches };
      });
      return [...rounds, ...secondLeg];
    }
    return rounds;
  }

  function computeRrTable(names, rounds, pointsSys) {
    const ptsCfg = getPointsConfig(pointsSys);
    const stats = {};
    names.forEach(nm => {
      stats[nm] = { name: nm, sp: 0, s: 0, u: 0, n: 0, legsFor: 0, legsAgainst: 0, diff: 0, pkt: 0 };
    });
    rounds.forEach(r => r.matches.forEach(m => {
      const n1 = parseInt(m.s1, 10), n2 = parseInt(m.s2, 10);
      if (isNaN(n1) || isNaN(n2)) return;
      const a = stats[m.p1], b = stats[m.p2];
      if (!a || !b) return;
      a.sp++; b.sp++;
      a.legsFor += n1; a.legsAgainst += n2; a.diff += (n1 - n2);
      b.legsFor += n2; b.legsAgainst += n1; b.diff += (n2 - n1);
      if (n1 > n2) { a.s++; a.pkt += ptsCfg.win; b.n++; b.pkt += ptsCfg.loss; }
      else if (n2 > n1) { b.s++; b.pkt += ptsCfg.win; a.n++; a.pkt += ptsCfg.loss; }
      else { a.u++; a.pkt += ptsCfg.draw; b.u++; b.pkt += ptsCfg.draw; }
    }));
    return Object.values(stats).sort((a, b) => (b.pkt - a.pkt) || (b.diff - a.diff) || (b.legsFor - a.legsFor));
  }

  function startTournament() {
    const appState = getState();
    const entrants = buildEntrantsFromSetup();
    if (!entrants) return;

    const settings = {
      name: (ui.tourneyName || 'Vereinsturnier').trim(),
      discipline: ui.tourneyDiscipline,
      format: ui.tourneyFormat,
      boards: ui.tourneyBoards,
      thirdPlace: ui.tourneyThirdPlace,
      doubleRound: ui.tourneyDoubleRound,
      groupCount: ui.tourneyGroupCount,
      groupAdvance: ui.tourneyGroupAdvance,
      swissRounds: ui.swissRounds,
      swissPairing: ui.swissPairing,
      swissPointsSystem: ui.swissPointsSystem,
      swissTieBreaker: ui.swissTieBreaker,
      swissByeMode: ui.swissByeMode
    };

    const names = entrants.map(e => e.name);
    const t = {
      id: 'trn-' + Date.now(),
      createdAt: offsetISO(0),
      mode: ui.tourneyMode,
      category: ui.tourneyCategory,
      settings,
      entrants,
      highlights: [],
      winner: ''
    };

    if (t.mode === 'swiss') {
      const autoMax = Math.min(Math.max(3, Math.ceil(Math.log2(entrants.length))), Math.max(2, entrants.length - 1));
      t.maxRounds = settings.swissRounds > 0 ? settings.swissRounds : autoMax;
      t.rounds = [generateSwissRound(t)];
      t.playoffKo = null;
    } else if (t.mode === 'ko') {
      t.ko = buildKoBracket(names, settings.thirdPlace, settings.boards);
    } else if (t.mode === 'double_ko') {
      t.dko = buildDoubleKoBracket(names, settings.boards);
    } else if (t.mode === 'rr') {
      t.rounds = generateRoundRobinRounds(names, settings.doubleRound, settings.boards);
    } else if (t.mode === 'groups_ko') {
      if (names.length < 4) {
        showToast('Für Gruppen + K.-o. mindestens 4 Teilnehmer wählen!');
        return;
      }
      const gCount = (settings.groupCount === 4 && names.length >= 8) ? 4 : 2;
      const letters = ['A', 'B', 'C', 'D'];
      const groups = Array.from({ length: gCount }, (_, idx) => ({
        id: 'grp-' + letters[idx],
        name: 'Gruppe ' + letters[idx],
        members: [],
        rounds: []
      }));
      names.forEach((nm, idx) => { groups[idx % gCount].members.push(nm); });
      groups.forEach(g => {
        g.rounds = generateRoundRobinRounds(g.members, false, settings.boards);
      });
      t.groups = groups;
      t.ko = null;
    }

    appState.tournament = t;
    ui.tourneyActiveTab = 'matches';
    persistState();
    renderTurnier();
    showToast('Turnier ausgelost & gestartet!');
  }

  function resolveMatchByPath(t, path) {
    const parts = path.split('.');
    if (parts[0] === 'round') return t.rounds[parseInt(parts[1], 10)].matches[parseInt(parts[2], 10)];
    if (parts[0] === 'ko') return t.ko.rounds[parseInt(parts[1], 10)][parseInt(parts[2], 10)];
    if (parts[0] === 'ko3') return t.ko.thirdPlaceMatch;
    if (parts[0] === 'swissko') return t.playoffKo.rounds[parseInt(parts[1], 10)][parseInt(parts[2], 10)];
    if (parts[0] === 'swissko3') return t.playoffKo.thirdPlaceMatch;
    if (parts[0] === 'wb') return t.dko.wbRounds[parseInt(parts[1], 10)][parseInt(parts[2], 10)];
    if (parts[0] === 'lb') return t.dko.lbRounds[parseInt(parts[1], 10)][parseInt(parts[2], 10)];
    if (parts[0] === 'gf') return t.dko.grandFinal;
    if (parts[0] === 'rf') return t.dko.resetFinal;
    if (parts[0] === 'grp') return t.groups[parseInt(parts[1], 10)].rounds[parseInt(parts[2], 10)].matches[parseInt(parts[3], 10)];
    if (parts[0] === 'grpko') return t.ko.rounds[parseInt(parts[1], 10)][parseInt(parts[2], 10)];
    if (parts[0] === 'grpko3') return t.ko.thirdPlaceMatch;
    return null;
  }

  function setMatchScoreDirect(path, side, val) {
    const appState = getState();
    const t = appState.tournament;
    if (!t) return;
    const parts = path.split('.');
    const m = resolveMatchByPath(t, path);
    if (!m) return;

    if (side === 1) m.s1 = String(val);
    else m.s2 = String(val);

    const n1 = parseInt(m.s1, 10);
    const n2 = parseInt(m.s2, 10);

    if (['ko', 'ko3', 'swissko', 'swissko3', 'wb', 'lb', 'gf', 'rf', 'grpko', 'grpko3'].includes(parts[0])) {
      if (!isNaN(n1) && !isNaN(n2) && n1 !== n2 && m.p1 && m.p2) {
        m.winner = n1 > n2 ? m.p1 : m.p2;
        m.loser = n1 > n2 ? m.p2 : m.p1;
      } else if (m.p1 !== 'FREILOS' && m.p2 !== 'FREILOS') {
        m.winner = '';
        m.loser = '';
      }

      if (parts[0] === 'ko' || parts[0] === 'ko3') {
        propagateKoBracket(t.ko.rounds, t.ko.thirdPlaceMatch);
        t.ko.winner = t.ko.rounds[t.ko.rounds.length - 1][0].winner || '';
        t.winner = t.ko.winner;
      } else if (parts[0] === 'swissko' || parts[0] === 'swissko3') {
        propagateKoBracket(t.playoffKo.rounds, t.playoffKo.thirdPlaceMatch);
        t.playoffKo.winner = t.playoffKo.rounds[t.playoffKo.rounds.length - 1][0].winner || '';
        t.winner = t.playoffKo.winner;
      } else if (parts[0] === 'grpko' || parts[0] === 'grpko3') {
        propagateKoBracket(t.ko.rounds, t.ko.thirdPlaceMatch);
        t.ko.winner = t.ko.rounds[t.ko.rounds.length - 1][0].winner || '';
        t.winner = t.ko.winner;
      } else if (['wb', 'lb', 'gf', 'rf'].includes(parts[0])) {
        propagateDoubleKo(t.dko);
        t.winner = t.dko.winner;
      }
    } else if (t.mode === 'swiss' && t.rounds.length >= t.maxRounds) {
      const allLastDone = t.rounds[t.rounds.length - 1].matches.every(
        x => x.isBye || (!isNaN(parseInt(x.s1, 10)) && !isNaN(parseInt(x.s2, 10)))
      );
      if (allLastDone && !t.playoffKo) {
        const st = computeSwissStandings(t);
        t.winner = st[0] ? st[0].name : '';
      }
    } else if (t.mode === 'rr') {
      const allDone = t.rounds.every(r => r.matches.every(x => !isNaN(parseInt(x.s1, 10)) && !isNaN(parseInt(x.s2, 10))));
      if (allDone) {
        const st = computeRrTable(t.entrants.map(e => e.name), t.rounds, t.settings.swissPointsSystem);
        t.winner = st[0] ? st[0].name : '';
      }
    }

    persistState();
    renderTurnier();
  }

  function adjustMatchScore(path, side, delta) {
    const appState = getState();
    const t = appState.tournament;
    if (!t) return;
    const m = resolveMatchByPath(t, path);
    if (!m) return;

    const cur1 = parseInt(m.s1, 10);
    const cur2 = parseInt(m.s2, 10);
    if (side === 1) {
      const next1 = Math.max(0, (isNaN(cur1) ? 0 : cur1) + delta);
      if (isNaN(cur2)) m.s2 = '0';
      setMatchScoreDirect(path, 1, next1);
    } else {
      const next2 = Math.max(0, (isNaN(cur2) ? 0 : cur2) + delta);
      if (isNaN(cur1)) m.s1 = '0';
      setMatchScoreDirect(path, 2, next2);
    }
  }

  function advanceSwissRound() {
    const appState = getState();
    const t = appState.tournament;
    if (!t || t.mode !== 'swiss') return;
    const lastRound = t.rounds[t.rounds.length - 1];
    const openMatches = lastRound.matches.filter(m => !m.isBye && (isNaN(parseInt(m.s1, 10)) || isNaN(parseInt(m.s2, 10))));
    if (openMatches.length > 0) {
      showToast(`Bitte zuerst alle ${openMatches.length} offenen Spiele eintragen!`);
      return;
    }
    if (t.rounds.length >= t.maxRounds) {
      t.maxRounds = t.rounds.length + 1;
    }
    t.rounds.push(generateSwissRound(t));
    persistState();
    renderTurnier();
    showToast(`Runde ${t.rounds.length} ausgelost!`);
  }

  function startSwissTop4Playoff() {
    const appState = getState();
    const t = appState.tournament;
    if (!t || t.mode !== 'swiss') return;
    const standings = computeSwissStandings(t);
    if (standings.length < 4) {
      showToast('Mindestens 4 Teilnehmer nötig!');
      return;
    }
    const seeds = [standings[0].name, standings[3].name, standings[1].name, standings[2].name];
    t.playoffKo = buildKoBracket(seeds, true, t.settings.boards);
    t.winner = '';
    persistState();
    renderTurnier();
    showToast('Top-4-Finalrunde gestartet!');
  }

  function startGroupsKoStage() {
    const appState = getState();
    const t = appState.tournament;
    if (!t || t.mode !== 'groups_ko') return;
    const adv = t.settings.groupAdvance || 2;
    const groupTables = t.groups.map(g => computeRrTable(g.members, g.rounds, t.settings.swissPointsSystem));

    let seeded = [];
    if (groupTables.length === 2 && adv === 2) {
      seeded = [
        groupTables[0][0]?.name || 'FREILOS',
        groupTables[1][1]?.name || 'FREILOS',
        groupTables[1][0]?.name || 'FREILOS',
        groupTables[0][1]?.name || 'FREILOS'
      ];
    } else {
      for (let pos = 0; pos < adv; pos++) {
        groupTables.forEach(gt => { if (gt[pos]) seeded.push(gt[pos].name); });
      }
    }
    t.ko = buildKoBracket(seeded, t.settings.thirdPlace, t.settings.boards);
    persistState();
    renderTurnier();
    showToast('K.-o.-Endrunde gestartet!');
  }

  function resetGrandFinal() {
    const appState = getState();
    const t = appState.tournament;
    if (!t || !t.dko) return;
    t.dko.resetFinal = {
      p1: t.dko.grandFinal.p1,
      p2: t.dko.grandFinal.p2,
      s1: '', s2: '', winner: '', loser: '', board: 1
    };
    t.dko.winner = '';
    t.winner = '';
    persistState();
    renderTurnier();
    showToast('Bracket-Reset gestartet!');
  }

  function openTourneyHighlightModal() {
    const appState = getState();
    const t = appState.tournament;
    if (!t) return;
    const entrantPlayers = Array.isArray(t.entrants)
      ? Array.from(new Set(t.entrants.flatMap(e => Array.isArray(e.members) ? e.members : [e.name])))
      : [];
    const playerOptions = entrantPlayers.length
      ? entrantPlayers
      : (ui.tourneySelected.length ? ui.tourneySelected : appState.players.map(p => p.name));
    openModal(`
      <h3 style="margin:0 0 10px;">🎯 Turnier-Highlight eintragen</h3>
      <div style="display:grid; gap:10px;">
        <div>
          <label class="field-label" for="th-player">Spieler</label>
          <select id="th-player">${playerOptions.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select>
        </div>
        <div class="grid-2">
          <div>
            <label class="field-label" for="th-type">Kategorie</label>
            <select id="th-type">
              <option value="180">🎯 180 Maximum</option>
              <option value="171">🎯 171 High Score</option>
              <option value="High Finish">🔥 High Finish (100+)</option>
              <option value="Short Leg">⚡ Short Leg</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="th-val">Wert / Details</label>
            <input type="text" id="th-val" placeholder="z. B. 124 Check / 15 Darts" />
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:6px;">
          <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
          <button type="button" class="btn btn-gold" onclick="saveTourneyHighlight()">Speichern</button>
        </div>
      </div>
    `);
  }

  function saveTourneyHighlight() {
    const appState = getState();
    const t = appState.tournament;
    if (!t) return;
    if (!Array.isArray(t.highlights)) t.highlights = [];
    t.highlights.unshift({
      id: 'hl-' + Date.now(),
      player: document.getElementById('th-player').value,
      type: document.getElementById('th-type').value,
      detail: document.getElementById('th-val').value.trim()
    });
    persistState();
    closeModal();
    renderTurnier();
    showToast('Highlight gespeichert');
  }

  function deleteTourneyHighlight(id) {
    const appState = getState();
    const t = appState.tournament;
    if (!t || !Array.isArray(t.highlights)) return;
    t.highlights = t.highlights.filter(h => h.id !== id);
    persistState();
    renderTurnier();
  }

  function archiveCurrentTournament() {
    const appState = getState();
    const t = appState.tournament;
    if (!t) return;
    if (!Array.isArray(appState.tourneyHistory)) appState.tourneyHistory = [];
    appState.tourneyHistory.unshift(JSON.parse(JSON.stringify(t)));
    appState.tournament = null;
    persistState();
    renderTurnier();
    showToast('Turnier im Archiv gespeichert!');
  }

  function discardTournament() {
    const appState = getState();
    appState.tournament = null;
    persistState();
    closeModal();
    renderTurnier();
    showToast('Turnier verworfen');
  }

  function loadArchivedTournament(idx) {
    const appState = getState();
    if (!Array.isArray(appState.tourneyHistory) || !appState.tourneyHistory[idx]) return;
    appState.tournament = JSON.parse(JSON.stringify(appState.tourneyHistory[idx]));
    persistState();
    renderTurnier();
  }

  function deleteArchivedTournament(idx) {
    const appState = getState();
    if (!Array.isArray(appState.tourneyHistory)) return;
    appState.tourneyHistory.splice(idx, 1);
    persistState();
    renderTurnier();
    showToast('Archiv-Eintrag gelöscht');
  }

  function resetTournament() {
    openModal(`
      <h3 style="margin:0 0 8px;">Neues Turnier starten?</h3>
      <p style="font-size:0.86rem; color:var(--text-muted); margin:0 0 14px;">
        Du kannst das aktuelle Turnier vorher im Archiv sichern oder direkt verwerfen.
      </p>
      <div style="display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-ghost" onclick="closeModal()">Abbrechen</button>
        <button type="button" class="btn btn-green" onclick="closeModal(); archiveCurrentTournament();">💾 Archivieren &amp; Neu</button>
        <button type="button" class="btn btn-red-solid" onclick="discardTournament()">Verwerfen</button>
      </div>
    `);
  }

  function renderMatchCardHtml(m, path, winnerName = '') {
    const isBye = m.isBye || m.p1 === 'FREILOS' || m.p2 === 'FREILOS';
    const w1 = winnerName && winnerName === m.p1 && m.p1 !== 'FREILOS';
    const w2 = winnerName && winnerName === m.p2 && m.p2 !== 'FREILOS';
    const boardBadge = m.board ? `<span class="badge badge-muted" style="font-size:0.68rem;">Board ${m.board}</span>` : '';

    return `
      <div class="match-card">
        <div style="flex:1; min-width:110px;">
          <div style="font-weight:${w1 ? '900' : '700'}; color:${w1 ? 'var(--gold)' : 'var(--text-main)'}; font-size:0.88rem;">
            ${w1 ? '🏆 ' : ''}${esc(m.p1 || 'Offen')}
          </div>
          ${boardBadge}
        </div>
        ${isBye ? '<span class="badge badge-gold">Freilos</span>' : `
          <div style="display:flex; align-items:center; gap:4px;">
            <button type="button" class="leg-step-btn" onclick="adjustMatchScore('${path}', 1, -1)">−</button>
            <input type="number" class="score-input" min="0" value="${esc(m.s1)}" onchange="setMatchScoreDirect('${path}', 1, this.value)" />
            <button type="button" class="leg-step-btn plus" onclick="adjustMatchScore('${path}', 1, 1)">+</button>
            <span style="font-weight:900; padding:0 2px;">:</span>
            <button type="button" class="leg-step-btn plus" onclick="adjustMatchScore('${path}', 2, 1)">+</button>
            <input type="number" class="score-input" min="0" value="${esc(m.s2)}" onchange="setMatchScoreDirect('${path}', 2, this.value)" />
            <button type="button" class="leg-step-btn" onclick="adjustMatchScore('${path}', 2, -1)">−</button>
          </div>
        `}
        <div style="flex:1; min-width:110px; text-align:right; font-weight:${w2 ? '900' : '700'}; color:${w2 ? 'var(--gold)' : 'var(--text-main)'}; font-size:0.88rem;">
          ${w2 ? '🏆 ' : ''}${esc(m.p2 || 'Offen')}
        </div>
      </div>
    `;
  }

  function renderTurnier() {
    const appState = getState();
    let t = appState.tournament;
    if (t) {
      const invalidSwiss = t.mode === 'swiss' && !Array.isArray(t.rounds);
      const invalidKo = t.mode === 'ko' && (!t.ko || !Array.isArray(t.ko.rounds));
      const invalidDko = t.mode === 'double_ko' && (!t.dko || !Array.isArray(t.dko.wbRounds));
      const invalidRr = t.mode === 'rr' && !Array.isArray(t.rounds);
      const invalidGroups = t.mode === 'groups_ko' && !Array.isArray(t.groups);
      if (invalidSwiss || invalidKo || invalidDko || invalidRr || invalidGroups) {
        appState.tournament = null;
        t = null;
        persistState();
      }
    }

    document.getElementById('tourney-setup').classList.toggle('hidden', !!t);
    document.getElementById('tourney-active').classList.toggle('hidden', !t);
    document.getElementById('btn-reset-tourney').classList.toggle('hidden', !t);
    const hlBtn = document.getElementById('btn-tourney-highlight');
    if (hlBtn) hlBtn.classList.toggle('hidden', !t);

    if (!t) {
      const nameInp = document.getElementById('t-name-input');
      if (nameInp && document.activeElement !== nameInp) nameInp.value = ui.tourneyName;
      const discSel = document.getElementById('t-discipline-select');
      if (discSel) discSel.value = ui.tourneyDiscipline;
      const fmtSel = document.getElementById('t-format-select');
      if (fmtSel) fmtSel.value = ui.tourneyFormat;
      const brdSel = document.getElementById('t-boards-select');
      if (brdSel) brdSel.value = String(ui.tourneyBoards);

      ['single', 'double_dyp', 'double_fixed', 'monster_dyp'].forEach(c => {
        const el = document.getElementById('t-cat-' + c);
        if (el) el.classList.toggle('active', ui.tourneyCategory === c);
      });
      ['swiss', 'ko', 'double_ko', 'rr', 'groups_ko'].forEach(m => {
        const el = document.getElementById('t-mode-' + m);
        if (el) el.classList.toggle('active', ui.tourneyMode === m);
      });

      const optBox = document.getElementById('t-mode-options-box');
      if (ui.tourneyMode === 'swiss') {
        optBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--gold); margin-bottom:8px;">🇨🇭 Schweizer System – Einstellungen</div>
          <div class="grid-2" style="margin-bottom:8px;">
            <div>
              <label class="field-label" for="sw-rounds">Anzahl Runden</label>
              <select id="sw-rounds" onchange="setTourneySetting('swissRounds', parseInt(this.value, 10))">
                <option value="0" ${ui.swissRounds === 0 ? 'selected' : ''}>Automatisch (empfohlen)</option>
                ${[2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15].map(n => `<option value="${n}" ${ui.swissRounds === n ? 'selected' : ''}>${n} Runden</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="field-label" for="sw-pairing">Paarungs-System</label>
              <select id="sw-pairing" onchange="setTourneySetting('swissPairing', this.value)">
                <option value="standard" ${ui.swissPairing === 'standard' ? 'selected' : ''}>Standard (Punktgleich, ohne Rematch)</option>
                <option value="accelerated" ${ui.swissPairing === 'accelerated' ? 'selected' : ''}>Beschleunigt (Top vs. Mitte)</option>
                <option value="random_bucket" ${ui.swissPairing === 'random_bucket' ? 'selected' : ''}>Zufall innerhalb Punktgruppe</option>
              </select>
            </div>
          </div>
          <div class="grid-2" style="margin-bottom:8px;">
            <div>
              <label class="field-label" for="sw-points">Punktevergabe (S / U / N)</label>
              <select id="sw-points" onchange="setTourneySetting('swissPointsSystem', this.value)">
                <option value="2-1-0" ${ui.swissPointsSystem === '2-1-0' ? 'selected' : ''}>2 Pkt. Sieg · 1 Pkt. Remis · 0</option>
                <option value="3-1-0" ${ui.swissPointsSystem === '3-1-0' ? 'selected' : ''}>3 Pkt. Sieg · 1 Pkt. Remis · 0</option>
                <option value="1-0.5-0" ${ui.swissPointsSystem === '1-0.5-0' ? 'selected' : ''}>1 Pkt. Sieg · 0,5 Pkt. Remis · 0</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="sw-tb">Feinwertung (Tie-Breaker)</label>
              <select id="sw-tb" onchange="setTourneySetting('swissTieBreaker', this.value)">
                <option value="buchholz" ${ui.swissTieBreaker === 'buchholz' ? 'selected' : ''}>1. Buchholz · 2. Leg-Differenz</option>
                <option value="legdiff" ${ui.swissTieBreaker === 'legdiff' ? 'selected' : ''}>1. Leg-Differenz · 2. Gew. Legs</option>
                <option value="direct" ${ui.swissTieBreaker === 'direct' ? 'selected' : ''}>1. Direkter Vergleich · 2. Leg-Diff</option>
              </select>
            </div>
          </div>
          <div>
            <label class="field-label" for="sw-bye">Freilos-Wertung (bei ungerader Zahl)</label>
            <select id="sw-bye" onchange="setTourneySetting('swissByeMode', this.value)">
              <option value="full" ${ui.swissByeMode === 'full' ? 'selected' : ''}>Voller Sieg + 2:0 Legs</option>
              <option value="half" ${ui.swissByeMode === 'half' ? 'selected' : ''}>Halber Sieg (Remis-Punkte) + 1:0 Legs</option>
            </select>
          </div>
        `;
      } else if (ui.tourneyMode === 'ko') {
        optBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--gold); margin-bottom:8px;">⚔️ K.-o.-System – Einstellungen</div>
          <label style="display:flex; align-items:center; gap:10px; font-weight:700; font-size:0.86rem;">
            <input type="checkbox" ${ui.tourneyThirdPlace ? 'checked' : ''} onchange="setTourneySetting('tourneyThirdPlace', this.checked)" style="width:18px; height:18px; accent-color:var(--gold);" />
            <span>🥉 Spiel um Platz 3 zwischen den Halbfinal-Verlierern austragen</span>
          </label>
        `;
      } else if (ui.tourneyMode === 'double_ko') {
        optBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--gold); margin-bottom:4px;">🛡️ Doppel-K.-o. (Winner &amp; Loser Bracket)</div>
          <p style="margin:0; font-size:0.8rem; color:var(--text-muted);">
            Erst nach zwei Niederlagen scheidet man aus. Der Sieger des Loser-Brackets trifft im Grand Final auf den Sieger des Winner-Brackets.
          </p>
        `;
      } else if (ui.tourneyMode === 'rr') {
        optBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--gold); margin-bottom:8px;">📊 Jeder gegen Jeden – Einstellungen</div>
          <div class="grid-2">
            <div>
              <label class="field-label" for="rr-double">Runden-Modus</label>
              <select id="rr-double" onchange="setTourneySetting('tourneyDoubleRound', this.value === 'true')">
                <option value="false" ${!ui.tourneyDoubleRound ? 'selected' : ''}>Einfache Runde (Hinrunde)</option>
                <option value="true" ${ui.tourneyDoubleRound ? 'selected' : ''}>Hin- &amp; Rückrunde</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="rr-pts">Punktesystem</label>
              <select id="rr-pts" onchange="setTourneySetting('swissPointsSystem', this.value)">
                <option value="2-1-0" ${ui.swissPointsSystem === '2-1-0' ? 'selected' : ''}>2 Pkt. Sieg · 1 Pkt. Remis</option>
                <option value="3-1-0" ${ui.swissPointsSystem === '3-1-0' ? 'selected' : ''}>3 Pkt. Sieg · 1 Pkt. Remis</option>
              </select>
            </div>
          </div>
        `;
      } else if (ui.tourneyMode === 'groups_ko') {
        optBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--gold); margin-bottom:8px;">🔥 Gruppenphase + K.-o.-Endrunde</div>
          <div class="grid-2">
            <div>
              <label class="field-label" for="gk-count">Anzahl Gruppen</label>
              <select id="gk-count" onchange="setTourneySetting('tourneyGroupCount', parseInt(this.value, 10))">
                <option value="2" ${ui.tourneyGroupCount === 2 ? 'selected' : ''}>2 Gruppen (A &amp; B)</option>
                <option value="4" ${ui.tourneyGroupCount === 4 ? 'selected' : ''}>4 Gruppen (A, B, C &amp; D)</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="gk-adv">Weiterkommen pro Gruppe</label>
              <select id="gk-adv" onchange="setTourneySetting('tourneyGroupAdvance', parseInt(this.value, 10))">
                <option value="1" ${ui.tourneyGroupAdvance === 1 ? 'selected' : ''}>Nur Gruppensieger (Top 1)</option>
                <option value="2" ${ui.tourneyGroupAdvance === 2 ? 'selected' : ''}>Top 2 je Gruppe</option>
              </select>
            </div>
          </div>
        `;
      }

      document.getElementById('t-selected-count').textContent = ui.tourneySelected.length;
      const allNames = [...appState.players.map(p => p.name), ...ui.tourneyGuests];
      document.getElementById('t-roster-chips').innerHTML = allNames.map(name => {
        const sel = ui.tourneySelected.includes(name);
        return `<button type="button" class="chip ${sel ? 'selected-gold' : ''}" onclick="toggleTourneyPlayer('${esc(name).replace(/'/g, "\\'")}')">${sel ? '✓' : '+'} ${esc(name)}</button>`;
      }).join('');

      const fdBox = document.getElementById('t-fixed-doubles-box');
      if (ui.tourneyCategory === 'double_fixed') {
        fdBox.classList.remove('hidden');
        const used = new Set(ui.tourneyFixedTeams.flatMap(ft => [ft.p1, ft.p2]));
        const avail = ui.tourneySelected.filter(n => !used.has(n));
        fdBox.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
            <span style="font-weight:800; font-size:0.86rem; color:var(--gold);">🤝 Feste Doppel-Teams (${ui.tourneyFixedTeams.length})</span>
            <button type="button" class="btn btn-ghost btn-sm" onclick="autoPairRemainingDoubles()">🎲 Restliche zulosen</button>
          </div>
          ${avail.length >= 2 ? `
            <div class="fd-pair-grid">
              <select id="fd-p1">${avail.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>
              <select id="fd-p2">${avail.slice(1).concat(avail[0]).map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>
              <button type="button" class="btn btn-gold btn-sm" onclick="addFixedDoubleTeam()">+ Team</button>
            </div>
          ` : '<div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:8px;">Wähle oben mindestens 2 freie Spieler aus, um ein Doppel zu bilden.</div>'}
          ${ui.tourneyFixedTeams.map((ft, idx) => `
            <div class="drink-row" style="margin-bottom:4px;">
              <strong style="font-size:0.85rem;">Team ${idx + 1}: ${esc(ft.name)}</strong>
              <button type="button" class="btn btn-red btn-sm" style="min-height:28px; padding:2px 8px;" onclick="removeFixedDoubleTeam(${idx})">✕</button>
            </div>
          `).join('')}
        `;
      } else {
        fdBox.classList.add('hidden');
      }

      const archBox = document.getElementById('t-archive-box');
      const hist = Array.isArray(appState.tourneyHistory) ? appState.tourneyHistory : [];
      if (hist.length > 0) {
        archBox.innerHTML = `
          <div style="font-weight:800; font-size:0.86rem; color:var(--text-muted); margin-bottom:8px;">📚 Gespeicherte Turniere (${hist.length})</div>
          ${hist.map((item, idx) => `
            <div class="drink-row">
              <div>
                <div style="font-weight:800; font-size:0.86rem;">${esc(item.settings?.name || 'Turnier')} ${item.winner ? `· 🏆 ${esc(item.winner)}` : ''}</div>
                <div style="font-size:0.74rem; color:var(--text-muted);">${fmtDate(item.createdAt)} · ${esc(item.settings?.discipline || '')}</div>
              </div>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-ghost btn-sm" onclick="loadArchivedTournament(${idx})">Öffnen</button>
                <button type="button" class="btn btn-red btn-sm" onclick="deleteArchivedTournament(${idx})">✕</button>
              </div>
            </div>
          `).join('')}
        `;
      } else {
        archBox.innerHTML = '';
      }
      return;
    }

    const wrap = document.getElementById('tourney-active');
    const modeLabels = {
      swiss: '🇨🇭 Schweizer System',
      ko: '⚔️ K.-o.-System',
      double_ko: '🛡️ Doppel-K.-o.',
      rr: '📊 Jeder gegen Jeden',
      groups_ko: '🔥 Gruppen + K.-o.'
    };
    const catLabels = {
      single: 'Einzel',
      double_dyp: 'Doppel (DYP)',
      double_fixed: 'Doppel (Feste Teams)',
      monster_dyp: 'Monster-DYP'
    };

    let headerHtml = `
      <div style="background:var(--bg-input); border:1px solid var(--border-light); border-radius:12px; padding:10px 12px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <strong style="color:var(--gold); font-size:0.96rem;">${esc(t.settings?.name || 'Vereinsturnier')}</strong>
          <span class="badge badge-green">${modeLabels[t.mode] || t.mode}</span>
        </div>
        <div style="font-size:0.76rem; color:var(--text-muted); margin-top:4px;">
          ${catLabels[t.category] || ''} · ${esc(t.settings?.discipline || '')} · ${esc(t.settings?.format || '')} · ${t.settings?.boards || 3} Boards
        </div>
      </div>
    `;

    if (t.winner) {
      headerHtml += `
        <div style="background:var(--gold-bg); border:2px solid var(--gold); border-radius:12px; padding:14px; text-align:center; margin-bottom:14px;">
          <div style="font-size:0.78rem; font-weight:800; color:var(--gold); letter-spacing:0.06em;">🏆 TURNIERSIEGER</div>
          <div style="font-size:1.35rem; font-weight:900; margin:2px 0 8px;">${esc(t.winner)}</div>
          <button type="button" class="btn btn-green btn-sm" onclick="archiveCurrentTournament()">💾 Turnier abschließen &amp; archivieren</button>
        </div>
      `;
    }

    const hlHtml = (Array.isArray(t.highlights) && t.highlights.length > 0)
      ? `<div class="tourney-box" style="margin-top:12px;">
          <div style="font-weight:800; font-size:0.84rem; color:var(--gold); margin-bottom:6px;">🎯 Turnier-Highlights &amp; Bestleistungen</div>
          ${t.highlights.map(h => `
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; padding:4px 0; border-bottom:1px solid var(--border);">
              <span><strong style="color:var(--gold);">${esc(h.type)}</strong> – ${esc(h.player)} ${h.detail ? `(${esc(h.detail)})` : ''}</span>
              <button type="button" class="btn btn-red btn-sm" style="min-height:24px; padding:1px 6px;" onclick="deleteTourneyHighlight('${h.id}')">✕</button>
            </div>
          `).join('')}
        </div>`
      : '';

    if (t.mode === 'swiss') {
      const standings = computeSwissStandings(t);
      const curRoundNum = t.rounds.length;
      const canDrawNext = !t.playoffKo;

      let body = `
        <div class="segmented" style="margin-bottom:12px;">
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'matches' ? 'active' : ''}" onclick="setTourneyActiveTab('matches')">🎯 Runden &amp; Spiele (${curRoundNum}/${t.maxRounds})</button>
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'table' ? 'active-gold' : ''}" onclick="setTourneyActiveTab('table')">📊 Live-Tabelle &amp; Buchholz</button>
        </div>
      `;

      if (ui.tourneyActiveTab === 'table') {
        body += `
          <div class="table-wrap" style="margin-bottom:12px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>${t.category === 'monster_dyp' ? 'Spieler' : 'Teilnehmer'}</th>
                  <th class="num">Sp</th>
                  <th class="num">S/U/N</th>
                  <th class="num">Legs</th>
                  <th class="num">Diff</th>
                  <th class="num">BH</th>
                  <th class="num">Pkt</th>
                </tr>
              </thead>
              <tbody>
                ${standings.map((r, i) => `
                  <tr style="${i < 4 ? 'background:rgba(27,94,58,0.14);' : ''}">
                    <td><strong>${i + 1}.</strong></td>
                    <td><strong>${esc(r.name)}</strong></td>
                    <td class="num">${r.sp}</td>
                    <td class="num">${r.s}/${r.u}/${r.n}</td>
                    <td class="num">${r.legsFor}:${r.legsAgainst}</td>
                    <td class="num">${r.diff > 0 ? '+' + r.diff : r.diff}</td>
                    <td class="num" style="color:var(--text-muted);">${r.buchholz}</td>
                    <td class="num"><strong style="color:var(--gold);">${r.pkt}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div style="font-size:0.74rem; color:var(--text-muted); margin-bottom:10px;">
            BH = Buchholz-Wertung (Summe der Punkte aller bisherigen Gegner)
          </div>
        `;
      } else {
        if (t.playoffKo) {
          body += `<h3 style="margin:8px 0; font-size:0.94rem; color:var(--gold);">🔥 Top-4 K.-o.-Finalrunde</h3>`;
          t.playoffKo.rounds.forEach((round, rIdx) => {
            const rLabel = rIdx === t.playoffKo.rounds.length - 1 ? 'Finale' : 'Halbfinale';
            body += `<div style="font-size:0.82rem; font-weight:800; color:var(--text-muted); margin:8px 0 4px;">${rLabel}</div>`;
            round.forEach((m, mIdx) => {
              body += renderMatchCardHtml(m, `swissko.${rIdx}.${mIdx}`, m.winner);
            });
          });
          if (t.playoffKo.thirdPlaceMatch) {
            body += `<div style="font-size:0.82rem; font-weight:800; color:var(--text-muted); margin:8px 0 4px;">🥉 Spiel um Platz 3</div>`;
            body += renderMatchCardHtml(t.playoffKo.thirdPlaceMatch, 'swissko3.0', t.playoffKo.thirdPlaceMatch.winner);
          }
        }

        [...t.rounds].reverse().forEach((round, revIdx) => {
          const realRIdx = t.rounds.length - 1 - revIdx;
          body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">Runde ${round.roundNum} ${realRIdx === t.rounds.length - 1 ? '(Aktuell)' : ''}</h3>`;
          round.matches.forEach((m, mIdx) => {
            const n1 = parseInt(m.s1, 10), n2 = parseInt(m.s2, 10);
            const w = (!isNaN(n1) && !isNaN(n2) && n1 !== n2) ? (n1 > n2 ? m.p1 : m.p2) : '';
            body += renderMatchCardHtml(m, `round.${realRIdx}.${mIdx}`, w);
          });
        });
      }

      if (canDrawNext) {
        body += `
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:12px;">
            <button type="button" class="btn btn-gold" style="flex:1;" onclick="advanceSwissRound()">
              ⚡ ${curRoundNum < t.maxRounds ? `Runde ${curRoundNum + 1} auslosen` : 'Zusatzrunde auslosen'}
            </button>
            ${standings.length >= 4 && curRoundNum >= 2 ? `
              <button type="button" class="btn btn-green" onclick="startSwissTop4Playoff()">🔥 Top-4 Playoff starten</button>
            ` : ''}
          </div>
        `;
      }

      wrap.innerHTML = headerHtml + body + hlHtml;
      return;
    }

    if (t.mode === 'ko') {
      let body = '';
      t.ko.rounds.forEach((round, rIdx) => {
        const rName = rIdx === t.ko.rounds.length - 1 ? 'Finale'
          : rIdx === t.ko.rounds.length - 2 ? 'Halbfinale'
          : rIdx === t.ko.rounds.length - 3 ? 'Viertelfinale'
          : `Runde ${rIdx + 1}`;
        body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">${rName}</h3>`;
        round.forEach((m, mIdx) => {
          body += renderMatchCardHtml(m, `ko.${rIdx}.${mIdx}`, m.winner);
        });
      });
      if (t.ko.thirdPlaceMatch) {
        body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">🥉 Spiel um Platz 3</h3>`;
        body += renderMatchCardHtml(t.ko.thirdPlaceMatch, 'ko3.0', t.ko.thirdPlaceMatch.winner);
      }
      wrap.innerHTML = headerHtml + body + hlHtml;
      return;
    }

    if (t.mode === 'double_ko') {
      const dko = t.dko;
      let body = `
        <div class="segmented cols-3" style="margin-bottom:12px;">
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'matches' ? 'active' : ''}" onclick="setTourneyActiveTab('matches')">⚔️ Winner-Bracket</button>
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'loser' ? 'active-gold' : ''}" onclick="setTourneyActiveTab('loser')">🛡️ Loser-Bracket</button>
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'final' ? 'active' : ''}" onclick="setTourneyActiveTab('final')">🏆 Grand Final</button>
        </div>
      `;

      if (ui.tourneyActiveTab === 'loser') {
        dko.lbRounds.forEach((round, rIdx) => {
          const label = rIdx === dko.lbRounds.length - 1 ? 'Loser-Bracket Finale' : `Loser-Runde ${rIdx + 1}`;
          body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">${label}</h3>`;
          round.forEach((m, mIdx) => {
            body += renderMatchCardHtml(m, `lb.${rIdx}.${mIdx}`, m.winner);
          });
        });
      } else if (ui.tourneyActiveTab === 'final') {
        body += `<h3 style="margin:12px 0 6px; font-size:0.94rem; color:var(--gold);">🏆 Grand Final (WB-Sieger vs. LB-Sieger)</h3>`;
        body += renderMatchCardHtml(dko.grandFinal, 'gf.0', dko.grandFinal.winner);
        if (dko.grandFinal.winner && dko.grandFinal.winner === dko.grandFinal.p2 && !dko.resetFinal) {
          body += `
            <div style="margin-top:8px;">
              <button type="button" class="btn btn-gold btn-sm" onclick="resetGrandFinal()">🔁 Bracket-Reset (Entscheidungsspiel starten)</button>
            </div>
          `;
        }
        if (dko.resetFinal) {
          body += `<h3 style="margin:12px 0 6px; font-size:0.94rem; color:var(--gold);">🔥 Entscheidungs-Finale (Bracket Reset)</h3>`;
          body += renderMatchCardHtml(dko.resetFinal, 'rf.0', dko.resetFinal.winner);
        }
      } else {
        dko.wbRounds.forEach((round, rIdx) => {
          const label = rIdx === dko.wbRounds.length - 1 ? 'Winner-Bracket Finale' : `Winner-Runde ${rIdx + 1}`;
          body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">${label}</h3>`;
          round.forEach((m, mIdx) => {
            body += renderMatchCardHtml(m, `wb.${rIdx}.${mIdx}`, m.winner);
          });
        });
      }

      wrap.innerHTML = headerHtml + body + hlHtml;
      return;
    }

    if (t.mode === 'rr') {
      const table = computeRrTable(t.entrants.map(e => e.name), t.rounds, t.settings.swissPointsSystem);
      let body = `
        <h3 style="margin:0 0 8px; font-size:0.92rem; color:var(--gold);">📊 Live-Tabelle</h3>
        <div class="table-wrap" style="margin-bottom:14px;">
          <table class="data-table">
            <thead><tr><th>#</th><th>Teilnehmer</th><th class="num">Sp</th><th class="num">S/U/N</th><th class="num">Legs</th><th class="num">Diff</th><th class="num">Pkt</th></tr></thead>
            <tbody>
              ${table.map((r, i) => `
                <tr>
                  <td><strong>${i + 1}.</strong></td>
                  <td><strong>${esc(r.name)}</strong></td>
                  <td class="num">${r.sp}</td>
                  <td class="num">${r.s}/${r.u}/${r.n}</td>
                  <td class="num">${r.legsFor}:${r.legsAgainst}</td>
                  <td class="num">${r.diff > 0 ? '+' + r.diff : r.diff}</td>
                  <td class="num"><strong style="color:var(--gold);">${r.pkt}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      t.rounds.forEach((round, rIdx) => {
        body += `<h3 style="margin:12px 0 6px; font-size:0.88rem; color:var(--gold);">Spieltag ${round.roundNum}</h3>`;
        round.matches.forEach((m, mIdx) => {
          const n1 = parseInt(m.s1, 10), n2 = parseInt(m.s2, 10);
          const w = (!isNaN(n1) && !isNaN(n2) && n1 !== n2) ? (n1 > n2 ? m.p1 : m.p2) : '';
          body += renderMatchCardHtml(m, `round.${rIdx}.${mIdx}`, w);
        });
      });
      wrap.innerHTML = headerHtml + body + hlHtml;
      return;
    }

    if (t.mode === 'groups_ko') {
      let body = `
        <div class="segmented" style="margin-bottom:12px;">
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'matches' ? 'active' : ''}" onclick="setTourneyActiveTab('matches')">📋 Gruppenphase</button>
          <button type="button" class="seg-btn ${ui.tourneyActiveTab === 'ko' ? 'active-gold' : ''}" onclick="setTourneyActiveTab('ko')">🔥 K.-o.-Endrunde</button>
        </div>
      `;

      if (ui.tourneyActiveTab === 'ko') {
        if (!t.ko) {
          body += `
            <div class="tourney-box" style="text-align:center;">
              <p style="font-size:0.86rem; color:var(--text-muted); margin:0 0 10px;">
                Sobald die Gruppenspiele abgeschlossen sind, kannst du hier die K.-o.-Endrunde aus den Gruppentabellen starten.
              </p>
              <button type="button" class="btn btn-gold" onclick="startGroupsKoStage()">🔥 K.-o.-Endrunde jetzt starten</button>
            </div>
          `;
        } else {
          t.ko.rounds.forEach((round, rIdx) => {
            const rName = rIdx === t.ko.rounds.length - 1 ? 'Finale' : rIdx === t.ko.rounds.length - 2 ? 'Halbfinale' : `Runde ${rIdx + 1}`;
            body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">${rName}</h3>`;
            round.forEach((m, mIdx) => {
              body += renderMatchCardHtml(m, `grpko.${rIdx}.${mIdx}`, m.winner);
            });
          });
          if (t.ko.thirdPlaceMatch) {
            body += `<h3 style="margin:12px 0 6px; font-size:0.9rem; color:var(--gold);">🥉 Spiel um Platz 3</h3>`;
            body += renderMatchCardHtml(t.ko.thirdPlaceMatch, 'grpko3.0', t.ko.thirdPlaceMatch.winner);
          }
        }
      } else {
        t.groups.forEach((grp, gIdx) => {
          const gTable = computeRrTable(grp.members, grp.rounds, t.settings.swissPointsSystem);
          body += `
            <div class="tourney-box">
              <h3 style="margin:0 0 8px; font-size:0.92rem; color:var(--gold);">${esc(grp.name)}</h3>
              <div class="table-wrap" style="margin-bottom:10px;">
                <table class="data-table">
                  <thead><tr><th>#</th><th>Teilnehmer</th><th class="num">Sp</th><th class="num">Legs</th><th class="num">Diff</th><th class="num">Pkt</th></tr></thead>
                  <tbody>
                    ${gTable.map((r, i) => `
                      <tr style="${i < (t.settings.groupAdvance || 2) ? 'background:rgba(27,94,58,0.16);' : ''}">
                        <td><strong>${i + 1}.</strong></td>
                        <td><strong>${esc(r.name)}</strong></td>
                        <td class="num">${r.sp}</td>
                        <td class="num">${r.legsFor}:${r.legsAgainst}</td>
                        <td class="num">${r.diff > 0 ? '+' + r.diff : r.diff}</td>
                        <td class="num"><strong style="color:var(--gold);">${r.pkt}</strong></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              ${grp.rounds.map((round, rIdx) => round.matches.map((m, mIdx) => {
                const n1 = parseInt(m.s1, 10), n2 = parseInt(m.s2, 10);
                const w = (!isNaN(n1) && !isNaN(n2) && n1 !== n2) ? (n1 > n2 ? m.p1 : m.p2) : '';
                return renderMatchCardHtml(m, `grp.${gIdx}.${rIdx}.${mIdx}`, w);
              }).join('')).join('')}
            </div>
          `;
        });
        if (!t.ko) {
          body += `<button type="button" class="btn btn-gold" style="width:100%;" onclick="startGroupsKoStage(); setTourneyActiveTab('ko');">🔥 Gruppen abschließen &amp; K.-o.-Endrunde starten</button>`;
        }
      }

      wrap.innerHTML = headerHtml + body + hlHtml;
    }
  }

  return {
    renderTurnier,
    setTourneySetting,
    setTourneyMode,
    setTourneyCategory,
    setTourneyActiveTab,
    toggleTourneyPlayer,
    selectAllTourneyPlayers,
    clearTourneyPlayers,
    addTourneyGuest,
    addFixedDoubleTeam,
    autoPairRemainingDoubles,
    removeFixedDoubleTeam,
    startTournament,
    adjustMatchScore,
    setMatchScoreDirect,
    advanceSwissRound,
    startSwissTop4Playoff,
    startGroupsKoStage,
    resetGrandFinal,
    openTourneyHighlightModal,
    saveTourneyHighlight,
    deleteTourneyHighlight,
    archiveCurrentTournament,
    discardTournament,
    loadArchivedTournament,
    deleteArchivedTournament,
    resetTournament
  };
}
