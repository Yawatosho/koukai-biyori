export const QUESTIONS_PER_HALF = 3;
export const SESSION_SIZE = QUESTIONS_PER_HALF * 2;

export function shuffle(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function draw(bank, seen = new Set(), missed = new Set()) {
  const pool = shuffle(bank.filter((q) => q.status === 'approved'));
  const fresh = pool.filter(q => !seen.has(q.id));
  const retry = pool.filter(q => seen.has(q.id) && missed.has(q.id));
  const review = pool.filter(q => seen.has(q.id) && !missed.has(q.id));
  const first = [];
  function take(items, count) {
    for (const q of items) {
      if (first.length === SESSION_SIZE || !count) break;
      if (!first.includes(q)) {
        first.push(q);
        count--;
      }
    }
  }
  take(fresh, 4);
  take(retry, 1);
  take(review, 1);
  take(fresh, SESSION_SIZE);
  take(pool, SESSION_SIZE);
  // When one format is missing, preserve the quotas wherever possible.
  if (first.length && first.every(q => q.type === first[0].type)) {
    for (const items of [fresh, retry, review]) {
      const other = items.find(q => q.type !== first[0].type);
      if (!other) continue;
      const index = first.findIndex(q => items.includes(q));
      first[index < 0 ? first.length - 1 : index] = other;
      break;
    }
  }
  return shuffle(first).map((q) => ({
    ...q,
    choices: q.type === 'true_false' ? ['A', 'B'] : shuffle(['A', 'B', 'C']),
  }));
}

export const choice = (q, id) => q['option_' + id.toLowerCase()];
export const presenter = (n) => (n % 2 ? 'librarian' : 'detective');

export class Session {
  phase = 'title';
  rounds = [];
  index = 0;
  get current() {
    return this.rounds[this.index];
  }
  get last() {
    return this.index === this.rounds.length - 1;
  }
  get pause() {
    return this.index + 1 === QUESTIONS_PER_HALF && !this.last;
  }
  get score() {
    return this.rounds.filter((q) => q.selected === q.answer).length;
  }
  get reaction() {
    return this.score === this.rounds.length ? 'perfect' : this.score >= 3 ? 'good' : 'low';
  }
  start(bank, seen, missed) {
    this.rounds = draw(bank, seen, missed);
    this.index = 0;
    this.phase = this.rounds.length ? 'question' : 'title';
  }
  answer(id) {
    if (this.phase !== 'question' || !this.current.choices.includes(id)) return false;
    this.current.selected = id;
    this.phase = 'feedback';
    return true;
  }
  next() {
    if (this.phase === 'feedback' && this.last) this.phase = 'result';
    else if (this.phase === 'feedback' && this.pause) this.phase = 'break';
    else if (['feedback', 'break'].includes(this.phase)) {
      this.index++;
      this.phase = 'question';
    } else if (this.phase === 'result') this.phase = 'tea';
  }
}
