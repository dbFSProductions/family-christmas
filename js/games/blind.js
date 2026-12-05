/*
 * "Buzz in" rounds, used by the harder Christmas Quiz and Music Quiz.
 *
 * The question appears WITHOUT the answers. Each player either:
 *   🔔 buzzes ("I know it!") and then proves it by tapping the FIRST LETTER of the answer, or
 *   🤷 passes, and gets the usual four options once the buzzers are done.
 * The letter is checked by the TV, so nobody has to act as judge.
 * Buzzing in and getting it wrong costs you (each game decides what).
 */
const Blind = {
  ALPHABET: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),

  /* Letters that count as right for an answer: the first letter of the first word,
     and (for two- or three-word answers such as "Arthur Lowe") of the last word too.
     "The", "A" and "An" at the start are ignored, as is anything in brackets. */
  letters(answer) {
    const clean = String(answer)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')  // é -> e
      .replace(/\(.*?\)/g, ' ')
      .replace(/["“”‘’'.,!?]/g, '')
      .replace(/^\s*(the|a|an)\s+/i, '')
      .trim();
    const words = clean.split(/[\s-]+/).filter(Boolean);
    if (!words.length) return [];
    const first = words[0][0].toUpperCase();
    if (!/[A-Z]/.test(first)) return []; // numbers etc. can't be buzzed in on
    const out = [first];
    if (words.length >= 2 && words.length <= 3) {
      const last = words[words.length - 1][0].toUpperCase();
      if (/[A-Z]/.test(last) && !out.includes(last)) out.push(last);
    }
    return out;
  },

  canBuzz(answer) { return this.letters(answer).length > 0; },

  /* State for one question: pid -> { buzz: true, letter } | { pass: true } */
  fresh() { return {}; },

  /* Handle a phone's press. Returns true if something changed. */
  act(calls, pid, action, value) {
    const c = calls[pid];
    if (action === 'buzz') {
      if (c) return false; // buzzing and passing are final
      if (value === 'know') calls[pid] = { buzz: true, letter: null };
      else if (value === 'pass') calls[pid] = { pass: true };
      else return false;
      return true;
    }
    if (action === 'letter') {
      if (!c?.buzz || c.letter) return false;
      const L = String(value || '').toUpperCase();
      if (!this.ALPHABET.includes(L)) return false;
      c.letter = L;
      return true;
    }
    return false;
  },

  /* Everyone still here has locked in a letter or passed. */
  allIn(calls, players) {
    return players.length > 0 && players.every(p => calls[p.pid]?.pass || calls[p.pid]?.letter);
  },

  /* When the TV moves on early: buzzed but no letter yet counts as a pass (no forfeit). */
  closeOut(calls) {
    for (const [pid, c] of Object.entries(calls)) if (c.buzz && !c.letter) calls[pid] = { pass: true };
  },

  passed(calls, pid) { return !calls[pid] || !!calls[pid].pass; },

  rightLetter(calls, pid, answer) {
    const c = calls[pid];
    return !!(c?.letter && this.letters(answer).includes(c.letter));
  },

  /* Phone screen while the question is "blind". `prize` and `forfeit` are short phrases. */
  phoneView(calls, p, { title, prompt, prize, forfeit }) {
    const c = calls[p.pid];
    if (!c) {
      return {
        kind: 'choice', title, prompt, layout: 'list', action: 'buzz',
        options: [
          { value: 'know', label: 'I know it!', sym: '🔔', color: '#c62828', note: `Prove it with the first letter. Right: ${prize}. Wrong: ${forfeit}.` },
          { value: 'pass', label: 'Show me the answers', sym: '🤷', color: '#455a64', note: 'Safe: answer from four choices for a point' },
        ],
      };
    }
    if (c.buzz && !c.letter) {
      return {
        kind: 'choice', title: '🔔 You buzzed in!', prompt: 'What does the answer start with?',
        layout: 'letters', action: 'letter',
        note: 'Ignore “The” or “A”. For a person, their first or last name both count.',
        options: this.ALPHABET.map(L => ({ value: L, label: L })),
      };
    }
    if (c.letter) return { kind: 'message', emoji: '🔒', head: `Locked in: ${c.letter}`, text: 'Fingers crossed! Waiting for the others…' };
    if (c.benched) return { kind: 'message', emoji: '🪑', head: 'No buzzing this time', text: 'That was the forfeit for the last wrong letter. The answers will appear once the buzzers are done.' };
    return { kind: 'message', emoji: '🤷', head: 'Playing it safe', text: 'The answers will appear once the buzzers are done.' };
  },

  chipStatus(calls, p) {
    const c = calls[p.pid];
    if (!c) return '';
    if (c.benched) return '🪑';
    if (c.pass) return '🤷';
    return c.letter ? '🔔✓' : '🔔…';
  },

  /* TV text while waiting in the blind stage. */
  waitingText(calls, players) {
    const waiting = players.filter(p => !(calls[p.pid]?.pass || calls[p.pid]?.letter)).map(p => p.name);
    const buzzed = players.filter(p => calls[p.pid]?.buzz).map(p => p.name);
    const bits = [];
    if (buzzed.length) bits.push(`🔔 ${esc(listNames(buzzed))} buzzed in`);
    bits.push(waiting.length ? `Waiting for ${esc(listNames(waiting))}…` : 'Everyone is in!');
    return bits.join(' · ');
  },

  /* TV summary at the reveal: who buzzed and what letter they chose. */
  revealHtml(calls, players, answer, describe) {
    const rows = players.filter(p => calls[p.pid]?.letter).map(p => {
      const ok = this.rightLetter(calls, p.pid, answer);
      return `<span class="blind-call ${ok ? 'ok' : 'bad'}">${tokenHtml(p)} ${esc(p.name)}: <b>${esc(calls[p.pid].letter)}</b> ${ok ? '✅' : '💥'} ${esc(describe(p, ok))}</span>`;
    });
    return rows.length ? `<div class="blind-calls">${rows.join('')}</div>` : '';
  },
};
