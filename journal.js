// Keep the two collections separate. Titles and text always come from the current data.
function historyStore(key) {
  const seen = new Set();
  let temporary = false;

  function read() {
    if (temporary) return { seen, temporary };
    try {
      const ids = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(ids)) {
        seen.clear();
        for (const id of ids) if (typeof id === 'string') seen.add(id);
      }
    } catch {
      temporary = true;
    }
    return { seen, temporary };
  }

  function set(id, present) {
    read();
    if (seen.has(id) === present) return;
    if (present) seen.add(id);
    else seen.delete(id);
    try {
      localStorage.setItem(key, JSON.stringify([...seen]));
      temporary = false;
    } catch {
      temporary = true;
    }
  }
  return { read, add: id => set(id, true), set };
}

const questions = historyStore('koukai-biyori-journal-v1');
const scenes = historyStore('koukai-biyori-memories-v1');
const missed = historyStore('koukai-biyori-missed-v1');
export const favorites = historyStore('koukai-biyori-favorites-v1');
export const preferences = historyStore('koukai-biyori-display-v1');
export const questionHistory = () => [questions.read().seen, missed.read().seen];
export const recordAnswer = (id, correct) => missed.set(id, !correct);
export const seenScene = (id, phase) => scenes.read().seen.has(id + '-' + phase);
export const encounter = questions.add;
export const remember = (id, phase) => scenes.add(id + '-' + phase);

export function memories(stories) {
  const { seen, temporary } = scenes.read();
  const entries = stories.map(story => ({
    story,
    break: seen.has(story.id + '-break'),
    tea: seen.has(story.id + '-tea'),
  }));
  const count = entries.reduce((sum, entry) => sum + Number(entry.break) + Number(entry.tea), 0);
  return { entries, count, total: entries.length * 2, temporary };
}

export function chooseStory(stories, previous, random = Math.random) {
  const { entries } = memories(stories);
  const unseen = entries.filter(entry => !entry.break && !entry.tea);
  const candidates = unseen.length ? unseen : entries.filter(entry => !entry.break || !entry.tea);
  if (candidates.length) return candidates[Math.floor(random() * candidates.length)].story;

  // Once the album is complete, keep the original rotation.
  const last = stories.indexOf(previous);
  return stories[last < 0 ? Math.floor(random() * stories.length) : (last + 1) % stories.length];
}

export function notebook(bank) {
  const { seen, temporary } = questions.read();
  const groups = new Map();
  let count = 0;
  for (const q of bank) {
    if (!groups.has(q.category)) groups.set(q.category, { category: q.category, items: [], count: 0 });
    const group = groups.get(q.category);
    const unlocked = seen.has(q.id);
    if (unlocked) {
      group.count++;
      count++;
    }
    group.items.push({ q, unlocked, number: group.items.length + 1 });
  }
  return { groups: [...groups.values()], count, total: bank.length, temporary };
}
