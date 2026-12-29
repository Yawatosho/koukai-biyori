import { encounter, notebook, remember, memories, chooseStory, unlockedCount,
  questionHistory, recordAnswer, preferences, favorites } from './journal.js?v=8';
import { portraitsFor, waiting } from './portraits.js?v=2';
import { media, loadData } from './resources.js?v=2';
import { Session, SESSION_SIZE, QUESTIONS_PER_HALF, choice, presenter, shuffle } from './game.js?v=7';
import { showTap } from './tap.js?v=1';
import * as audio from './audio.js?v=15';

const $ = (s) => document.querySelector(s);
const game = $('#game'),
  page = $('#page'),
  dialog = $('dialog[aria-labelledby="modalTitle"]'),
  journal = $('#journal'),
  album = $('#memories');
const names = { detective: '探偵さん', librarian: '司書さん' };
const partner = (who) => (who === 'detective' ? 'librarian' : 'detective');
const icon = (key) => '<svg aria-hidden="true"><use href="#' + key + '"/></svg>';
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const action = (id, text, className = 'primary') =>
  '<button class="' + className + '" data-action="' + id + '">' + text + '</button>';
const number = (n) => String(n).padStart(2, '0');
const ornament = '<div class="flourish" aria-hidden="true"><i></i></div>';
let session = new Session(),
  bank = [],
  voices = [],
  error = '',
  timer,
  lines = [],
  currentLine;
const lastVoice = new Map();
const bubble = $('#bubble');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const updatedBooks = new Set();
function accent(element, frames, duration) {
  if (reducedMotion.matches || !element?.animate) return;
  element.getAnimations().filter(a => a.id === 'accent').forEach(a => a.cancel());
  element.animate(frames, {id: 'accent', duration, easing: 'ease-out'});
}
let stories = [], currentStory, firstSpeaker = 0;
let memory = null;
let celebration = null, justCompleted = false;
const transcript = [];
const hints = {
  question: '答えをタップして選択',
  feedback: '吹き出しで次の台詞へ',
  break: '画面タップで会話が進みます',
};
const display = preferences.read().seen;
document.documentElement.classList.toggle('large', display.has('large'));
let resumeLine = false;
function advanceLine() {
  if (dialog.open || journal.open || album.open || $('#privacy').open) resumeLine = true;
  else nextLine();
}
const sceneNames = { break: '一休み', tea: 'お茶の時間' };

function conversationTools(first) {
  const phase = game.dataset.phase;
  const hint = first && hints[phase] && !display.has(phase);
  if (hint) {
    $('#hint').textContent = hints[phase];
    preferences.add(phase);
  }
  $('#hint').hidden = !hint;
  $('#log').hidden = hint || transcript.length < 2;
}

function line(who, scene) {
  const key = who + scene;
  const choices = voices.filter(
    (v) =>
      v.scene === scene &&
      v.speaker === who &&
      !(scene === 'question' && session.index === 0 && v.id.endsWith('_03')),
  );
  const v = shuffle(choices).find((v) => v.id !== lastVoice.get(key)) || choices[0];
  if (v) lastVoice.set(key, v.id);
  return v;
}
// Decode a pair before switching. A late download cannot override a newer line.
const images = new Map();
let revision = 0;
function prepare(who, pose, priority = 'auto') {
  const key = who + '-' + pose;
  if (!images.has(key)) {
    const img = new Image();
    img.fetchPriority = priority;
    img.src = media('art/' + key + '.webp');
    images.set(
      key,
      img.decode().then(
        () => img,
        () => { images.delete(key); return null; },
      ),
    );
  }
  return images.get(key);
}
// Load just the upcoming poses. The current line can always request its pair directly.
function warmPair(pair) {
  for (const [who, pose] of Object.entries(pair)) prepare(who, pose, 'low');
}
function warmScenes(who, ...scenes) {
  for (const v of voices) {
    if (v.speaker === who && scenes.includes(v.scene)) warmPair(portraitsFor(v));
  }
}
async function showPair(pair) {
  const ticket = ++revision;
  const changes = await Promise.all(
    Object.entries(pair).map(async ([who, pose]) => {
      const img = $('#' + who);
      if (img.dataset.pose === pose) return;
      const next = await prepare(who, pose);
      if (next)
        return () => {
          img.dataset.pose = pose;
          img.src = next.src;
        };
    }),
  );
  if (ticket === revision) changes.forEach((apply) => apply?.());
}
function silence() {
  clearTimeout(timer);
  resumeLine = false;
  audio.stopVoice();
}
// Keep the original text intact. Wrap between phrases only when space runs out.
const voiceWraps = {
  librarian_perfect_01: [8],
  librarian_low_01: [9],
  detective_start_01: [5],
  detective_perfect_01: [6],
  detective_low_01: [9],
  detective_tea_01: [4],
};
function writeSpeech({ text, wraps, id }) {
  const speech = $('#speech');
  if (id === 'librarian_start_01') {
    const end = text.indexOf('。') + 1;
    speech.replaceChildren(text.slice(0, end), document.createElement('br'), text.slice(end));
    return;
  }
  const lengths = wraps || voiceWraps[id];
  if (!lengths?.length) {
    speech.textContent = text;
    return;
  }
  const phrases = [];
  for (const size of [...lengths, text.length]) {
    const span = document.createElement('span');
    span.className = 'phrase';
    span.textContent = text.slice(0, size);
    phrases.push(span);
    text = text.slice(size);
  }
  speech.replaceChildren(...phrases);
}
function deliver(play = true, first = false) {
  silence();
  if (!currentLine) return;
  const { speaker, text } = currentLine;
  const narration = !speaker;
  const reading = bubble.closest('.story');
  $('#name').hidden = narration;
  $('#name').textContent = names[speaker] || '';
  writeSpeech(currentLine);
  accent($('#speech'), [{opacity: .57}, {opacity: 1}], 120);
  if (speaker && bubble.dataset.person !== speaker) {
    accent($('#name'), [{filter: 'brightness(1.22)'}, {filter: 'brightness(1)'}], 260);
  }
  conversationTools(first);
  bubble.dataset.person = speaker || 'narrator';
  const label = narration ? text : names[speaker] + '「' + text + '」';
  bubble.disabled = Boolean(reading && !lines.length);
  const canAdvance = lines.length || session.phase === 'intro';
  bubble.setAttribute('aria-label', bubble.disabled ? label + '　会話のおわり' :
    label + (canAdvance ? '　次へ' : '　もう一度聞く'));
  bubble.querySelector('svg use').setAttribute('href', canAdvance ? '#continue' : '#repeat');
  const storyAction = page.querySelector('.story-actions .story-link');
  if (storyAction && !lines.length) {
    storyAction.className = 'primary';
    // A double tap on the final line must not press the newly appeared button.
    lockUntil = performance.now() + 330;
    updateOverflow();
  }
  if (memory?.phase === 'break' && memory.tea && !lines.length) {
    const back = page.querySelector('[data-action="back-to-memories"]');
    back.className = 'link';
    back.insertAdjacentHTML('beforebegin', action('memory-tea', icon('cup') + 'お茶の時間へ'));
    updateOverflow();
  }
  showPair(currentLine.portraits || portraitsFor(currentLine, lines.length === 0));
  const next = lines[0];
  if (next) warmPair(next.portraits || portraitsFor(next, lines.length === 1));
  // A manuscript line waits for a tap. Only the recorded greetings play and advance.
  if (!currentLine.filename || !play) return;
  if (!game.classList.contains('scene-transition')) speakLine();
}
function speakLine() {
  const canAdvance = lines.length || session.phase === 'intro';
  const advance = (delay) => {
    if (canAdvance) timer = setTimeout(advanceLine, delay);
    else if (session.phase === 'question') timer = setTimeout(() => showPair(waiting), delay);
  };
  const start = performance.now();
  const readTime = Math.max(2050, currentLine.text.length * 135);
  const closingGreeting = session.phase === 'intro' && !lines.length;
  const beforeTitle = isLastGreeting();
  const pause = closingGreeting ? 750 : beforeTitle ? 500 : 360;
  const voiced = audio.say(currentLine, () =>
    advance(Math.max(pause, readTime - (performance.now() - start))),
  );
  if (!voiced) advance(readTime + (closingGreeting ? 400 : beforeTitle ? 500 : 0));
}
// Fade just the dialogue and paper, keeping the office in place.
async function changeScene(advance, pause = 0) {
  const opening = session;
  const animate = !reducedMotion.matches && page.animate;
  silence();
  if (animate) {
    game.classList.add('scene-transition');
    await fadeScene(false, pause);
    if (session !== opening) return;
  }
  advance();
  lockUntil = performance.now() + 330;
  render();
  if (animate) {
    await fadeScene(true);
    if (session !== opening) return;
    game.classList.remove('scene-transition');
    if (currentLine?.filename) speakLine();
  }
}
// The trailer reveals the new sheet from the right, with a curved edge on scene changes.
async function wipeToQuestion(resume) {
  const run = session;
  const root = document.documentElement;
  silence();
  game.classList.add('scene-transition');
  const replace = () => {
    if (session !== run) return;
    session.next();
    lockUntil = performance.now() + 330;
    render(false, resume);
  };
  try {
    if (document.startViewTransition) {
      root.dataset.wipe = resume ? 'resume' : 'question';
      await document.startViewTransition(replace).finished;
    } else {
      replace();
      await page.animate({clipPath: ['inset(0 0 0 100%)', 'inset(0)']},
        {duration: 260, easing: 'ease-in-out'}).finished.catch(() => {});
    }
  } finally {
    delete root.dataset.wipe;
    if (session === run) {
      game.classList.remove('scene-transition');
      if (currentLine?.filename) speakLine();
    }
  }
}

function fadeScene(entering, delay = 0) {
  const elements = [page, $('#progress'), $('#detective'), $('#librarian')];
  // During a story the speech bubble already fades with the paper.
  if (!page.contains(bubble)) elements.push(bubble);
  return Promise.all(elements.map(el => {
    const low = el.classList.contains('character') ? .72 : 0;
    const opacity = entering ? [low, 1] : [1, low];
    return el.animate({opacity}, {
      delay, duration: entering ? 360 : 240, easing: 'ease-in-out',
    }).finished.catch(() => {});
  }));
}
function nextLine() {
  if (game.classList.contains('scene-transition')) return;
  if (session.phase === 'intro' && !lines.length) return changeScene(() => session.start(bank, ...questionHistory()));
  if (isLastGreeting()) return revealStoryTitle();
  const title = page.querySelector('.story-heading.revealing');
  if (title) {
    title.classList.remove('revealing');
    $('.story').classList.remove('quiet');
    accent(bubble, [{opacity: 0}, {opacity: 1}], 300);
  }
  if (lines.length) accent(bubble.querySelector('svg'), [
    {transform: 'translateY(0)'}, {transform: 'translateY(2px)'}, {transform: 'translateY(0)'},
  ], 160);
  if (lines.length) {
    currentLine = lines.shift();
    bubble.hidden = false;
    transcript.push(currentLine);
  }
  deliver();
}
function converse(sequence, play = true) {
  lines = sequence.filter(Boolean);
  currentLine = lines.shift();
  bubble.hidden = !currentLine;
  if (currentLine) {
    transcript.push(currentLine);
    deliver(play, true);
  }
  else silence();
}
function heading(text) {
  return '<h2>' + text + '</h2>' + ornament;
}
function optionText(value) {
  return escape(value).replace(/（(.+)）$/, '<small>（$1）</small>');
}
function answerInfo(q) {
  const answer = optionText(choice(q, q.answer));
  return (
    '<p class="key">正解　' +
    answer +
    '</p><p class="explanation">' +
    escape(q.explanation) +
    '</p>' +
    (q.source ? '<p class="source">出典　' + escape(q.source) + '</p>' : '')
  );
}
function journalEntry({ q, unlocked, number: n }) {
  const index = '<b class="entry-number">' + number(n) + '</b>';
  if (!unlocked) {
    return '<div class="locked">' + index + icon('lock') + '未開放<small>' +
      (q.type === 'true_false' ? '○×' : '3択') + '</small></div>';
  }
  const options = q.type === 'true_false' ? ['A', 'B'] : ['A', 'B', 'C'];
  return '<details><summary>' + index + '<span>' + escape(q.question) + '</span></summary>' +
    '<div class="entry-body"><ol type="A"' + (options.length === 2 ? ' class="binary-options"' : '') + '>' +
    options.map((id) => '<li>' + escape(choice(q, id)) + '</li>').join('') +
    '</ol>' + answerInfo(q) + '</div></details>';
}

let displayedGroups;
function openJournal() {
  const { groups, count, total, temporary } = notebook(bank);
  $('#celebrate').hidden = !complete(count);
  const genre = $('#genre'), filter = $('#seen-only'), entries = $('#entries');
  const bar = journal.querySelector('progress');
  bar.max = total;
  bar.value = count;
  $('#journal-count').textContent = '開放済み　' + count + ' / ' + total + ' 問';
  // Reopen the existing list when neither the saved history nor filters changed.
  const reuse = displayedGroups === groups && !genre.value && !filter.checked;
  if (displayedGroups !== groups) {
    genre.replaceChildren(new Option('すべてのジャンル', ''),
      ...groups.map((g) => new Option(g.category, g.category)));
    displayedGroups = groups;
  }
  genre.value = '';
  filter.checked = false;
  function list() {
    const sections = groups
      .filter((g) => (!genre.value || g.category === genre.value) && (!filter.checked || g.count))
      .map((g) => {
        const items = filter.checked ? g.items.filter(item => item.unlocked) : g.items;
        // Reserve space for the heading, locked rows and multiline questions offscreen.
        const estimate = 45 + (items.length - g.count) * 44 + g.count * 80;
        return '<section style="--estimate:' + estimate + 'px"><h3>' + icon('book') +
          escape(g.category) + '<small>' + g.count + ' / ' + g.items.length + '</small></h3>' +
          items.map(journalEntry).join('') + '</section>';
      }).join('');
    const hint = !sections ? 'この条件で開放済みの問題はありません。' :
      !count ? '勉強会で問題に出会うと、ここで正解と解説を読み返せます。' : '';
    entries.innerHTML =
      (temporary ? '<p>このブラウザでは、今回の記録を保存できません。</p>' : '') +
      (hint ? '<p>' + hint + '</p>' : '') + sections;
    entries.scrollTop = 0;
  }
  if (reuse) {
    for (const item of entries.querySelectorAll('details[open]')) item.open = false;
  } else {
    genre.onchange = filter.onchange = list;
    list();
  }
  audio.cue('paper');
  journal.showModal();
  entries.scrollTop = 0;
}
$('#journal-back').onclick = () => journal.close();
$('#entries').addEventListener('toggle', ({ target }) => {
  if (target.open) {
    const tall = target.offsetHeight > $('#entries').clientHeight - 48;
    target.scrollIntoView({ block: tall ? 'start' : 'nearest' });
  }
}, true);

function journals() {
  const { count, total } = memories(stories);
  return '<div class="journals">' +
    action('journal', icon('journal-icon') + '問題手帳<small>' +
      unlockedCount(bank) + ' / ' + bank.length + ' 問</small>', 'journal-button') +
    action('memories', icon('cup') + '思い出手帳<small>' +
      count + ' / ' + total + ' 場面</small>', 'memories-button') + '</div>';
}

const memoryList = $('#memory-list');
function openMemories() {
  const { entries, count, total, temporary } = memories(stories);
  const bar = album.querySelector('progress');
  bar.max = total;
  bar.value = count;
  $('#memory-count').textContent = '開放済み　' + count + ' / ' + total + ' 場面';
  const filter = $('#memories-only');
  const stars = $('#favorites-only');
  filter.checked = stars.checked = false;
  function list() {
    const saved = favorites.read();
    const hint = temporary || saved.temporary ? 'このブラウザでは、今回の記録を保存できません。' :
      !count ? '勉強会で一休みやお茶の時間を迎えると、ここに思い出が残ります。' : '';
    const content = entries.map(entry => {
      const { id, title } = entry.story;
      const starred = saved.seen.has(id);
      if (stars.checked && !starred) return '';
      const index = '<b class="entry-number">' + id + '</b>';
      if (!entry.break && !entry.tea) {
        return filter.checked ? '' : '<div class="locked">' + index + icon('lock') + '未開放</div>';
      }
      const buttons = Object.entries(sceneNames).map(([phase, label]) => {
        if (!entry[phase] && filter.checked) return '';
        return '<button data-story="' + id + '" data-scene="' + phase + '"' +
          (entry[phase] ? '>' : ' disabled>' + icon('lock')) + label + '</button>';
      }).join('');
      const star = '<button data-favorite="' + id + '" aria-pressed="' + starred +
        '" aria-label="「' + escape(title) + '」のお気に入り">' + icon('star') + '</button>';
      return '<section><h3>' + index + escape(title) + star + '</h3>' + buttons + '</section>';
    }).join('');
    memoryList.innerHTML = (hint ? '<p>' + hint + '</p>' : '') +
      (content || (stars.checked ? '<p>タイトル横の星を押すと、お気に入りに登録できます。</p>' :
        hint ? '' : '<p>開放済みの思い出はありません。</p>'));
    memoryList.scrollTop = 0;
  }
  filter.onchange = stars.onchange = list;
  memoryList.onclick = e => {
    const star = e.target.closest('[data-favorite]');
    if (!star) return playMemory(e);
    const on = star.getAttribute('aria-pressed') !== 'true';
    favorites.set(star.dataset.favorite, on);
    star.setAttribute('aria-pressed', String(on));
    audio.cue(on ? 'glass' : 'wood');
    if (on) accent(star.querySelector('svg'), [
      {scale: '1'}, {scale: '1.18'}, {scale: '1'},
    ], 230);
    if (!on && stars.checked) {
      const scroll = memoryList.scrollTop;
      list();
      memoryList.scrollTop = scroll;
      stars.focus({preventScroll:true});
    }
  };
  list();
  audio.cue('paper');
  album.showModal();
}
$('#memories-back').onclick = () => album.close();
function playMemory(e) {
  const button = e.target.closest('[data-scene]:enabled');
  if (!button) return;
  const entry = memories(stories).entries.find(item => item.story.id === button.dataset.story);
  memory = { ...entry, phase: button.dataset.scene, button, scroll: memoryList.scrollTop };
  transcript.length = 0;
  album.close();
  render();
}
function backToMemories() {
  const { button, scroll } = memory;
  returnHome();
  album.showModal();
  memoryList.scrollTop = scroll;
  button.focus({ preventScroll: true });
}

function meta(q, n) {
  return (
    '<div class="meta"><span>QUESTION ' +
    number(n) +
    '</span><strong>' +
    icon('book') +
    escape(q.category) +
    '</strong></div>'
  );
}
function question(q, n) {
  const binary = q.type === 'true_false';
  const buttons = q.choices
    .map((id, i) => {
      const value = optionText(choice(q, id));
      const label = binary
        ? '<span class="option-mark"><span>' + value + '</span>' +
          icon(value === '○' ? 'answer-circle' : 'answer-cross') + '</span>'
        : '<b class="option-mark">' + 'ABC'[i] + '</b><span>' + value + '</span>';
      return action(id, label, 'option');
    })
    .join('');
  return (
    meta(q, n) +
    '<h2 class="prompt"><i aria-hidden="true"></i>' +
    escape(q.question) +
    '</h2><div class="choices ' +
    (binary ? 'binary' : '') +
    '">' +
    buttons +
    '</div>'
  );
}
function nextCaption() {
  return session.last ? '振り返りへ' : session.pause ? 'ひと休みする' : '次の問題へ';
}
function feedback(q, n) {
  const ok = q.selected === q.answer;
  const caption = justCompleted ? 'ふたりとお祝いする' : nextCaption();
  return (
    meta(q, n) +
    '<div class="feedback"><p class="reminder">' +
    escape(q.question) +
    '</p><h2 class="' +
    (ok ? 'right' : 'miss') +
    '">' +
    (ok ? '正解！' : '不正解') +
    '</h2>' +
    (!ok ? '<p class="picked">あなたの答え　' + escape(choice(q, q.selected)) + '</p>' : '') +
    answerInfo(q) +
    '</div>' +
    action('next', caption)
  );
}
function summary() {
  return (
    heading('きょうの振り返り') +
    '<p class="score"><strong>' +
    session.score +
    '</strong> / ' +
    session.rounds.length +
    ' 問正解</p><div class="review">' +
    session.rounds
      .map(
        (q, i) =>
          '<details><summary><b>問 ' +
          (i + 1) +
          '</b>' +
          escape(q.category) +
          '<span>' +
          (q.selected === q.answer ? '正解' : '不正解') +
          '</span></summary><p>' +
          escape(q.question) +
          '</p><p class="picked">あなたの答え　' +
          escape(choice(q, q.selected)) +
          '</p>' +
          answerInfo(q) +
          '</details>',
      )
      .join('') +
    '</div>' +
    action('next', icon('cup') + 'お茶にする')
  );
}
function complete(count) {
  return count === bank.length && count >= 151;
}
function showCelebration() {
  const replay = celebration === 'journal';
  page.innerHTML = '<div class="story"></div><div class="story-heading"><p>特別な会話</p>' +
    heading('三人の手帳') + '</div>' +
    (replay ? action('back-to-journal', '問題手帳に戻る') : action('next', nextCaption()));
  $('.story').append(bubble);
  const say = (speaker, phrases, detective, librarian) => ({
    speaker, text: phrases.join(''), wraps: phrases.slice(0, -1).map(s => s.length),
    portraits: {detective, librarian},
  });
  converse([
    say('librarian', ['あら、最後のページまで', '埋まりましたね。'], 'side-listen', 'side-talk'),
    say('detective', [bank.length + '問、', '全部そろったんだ！'], 'celebrate', 'side-smile'),
    say('librarian', ['最初は、', '真っ白な手帳でしたね。'], 'side-smile', 'talk'),
    say('detective', ['ねえ、表紙の裏、', 'ちょっと開いてみて。'], 'talk', 'side-listen'),
    say(null, ['そこには、三人の名前が', '並んでいた。'], 'side-smile', 'side-smile'),
    say('librarian', ['これからも、迷ったら', '一緒にこの手帳を', '開きましょうね。'], 'encourage', 'correct'),
  ]);
}
$('#celebrate').onclick = () => {
  journal.close();
  transcript.length = 0;
  celebration = 'journal';
  render();
};
function isLastGreeting() {
  return currentLine?.speaker === 'detective' &&
    ['break', 'tea'].includes(currentLine.scene) &&
    page.querySelector('.story-heading.waiting') !== null;
}

function revealStoryTitle() {
  silence();
  const heading = $('.story-heading');
  heading.classList.remove('waiting');
  audio.cue('story');
  if (reducedMotion.matches) return nextLine();
  heading.classList.add('revealing');
  $('.story').classList.add('quiet');
  bubble.setAttribute('aria-label', 'お話を始める');
  timer = setTimeout(advanceLine, 1600);
}

function showStory(story, phase) {
  const actions = memory ? action('back-to-memories', '思い出手帳に戻る')
    : '<div class="story-actions">' + (phase === 'break'
      ? action('next', '勉強会に戻る', 'link story-link')
      : action('start', icon('repeat') + 'もう一度', 'link story-link') +
        action('title', 'タイトルへ', 'link')) + '</div>';
  page.innerHTML =
    '<div class="story"></div><div class="story-heading waiting" aria-live="polite"><p>' +
    sceneNames[phase] + '</p>' + heading(escape(story.title)) +
    '<span class="motes" aria-hidden="true">' + '<i></i>'.repeat(6) + '</span></div>' + actions;
  $('.story').append(bubble);
  if (memory) {
    converse([]);
    lines = story[phase].slice();
    showPair(lines[0].portraits);
    conversationTools(false);
    revealStoryTitle();
    return;
  }
  const exit = page.querySelector('.story-link');
  exit.disabled = true;
  setTimeout(() => { exit.disabled = false; }, 800);
  if (remember(story.id, phase)) {
    updatedBooks.add('memories');
    $('.story-heading p').classList.add('new-scene');
    $('.story-heading p').setAttribute('aria-label', '初めての' + sceneNames[phase]);
  }
  converse([
    line('librarian', phase),
    line('detective', phase),
    ...story[phase],
    ...(phase === 'tea' ? [line('librarian', 'end'), line('detective', 'end')] : []),
  ]);
}

function render(initial = false, resume = false) {
  const { current: q, index, rounds } = session;
  const phase = celebration ? 'celebration' : memory ? 'memory' : session.phase;
  const logoTop = phase === 'intro' && !reducedMotion.matches
    ? page.querySelector('.titlemark')?.getBoundingClientRect().top : undefined;
  game.dataset.phase = phase;
  const n = index + 1,
    who = presenter(index + firstSpeaker),
    other = partner(who);
  if (bubble.parentElement !== $('.stage')) $('.stage').append(bubble);
  $('#progress').innerHTML = ['question', 'feedback', 'break'].includes(phase)
    ? '問 ' +
      n +
      ' / ' +
      rounds.length +
      '<div aria-hidden="true">' +
      rounds.map((_, i) => '<i class="' + (i <= index ? 'filled' : '') + '"></i>').join('') +
      '</div>'
    : '';
  if (phase === 'celebration') {
    showCelebration();
  } else if (phase === 'title' || phase === 'intro') {
    transcript.length = 0;
    const logo =
      '<div class="titlemark"><h1>きょうもふたりと公開日和。</h1>' +
      '<p>ふたりと学ぶ、機関リポジトリ。</p></div>';
    if (phase === 'intro') {
      page.innerHTML = logo;
      if (logoTop !== undefined) {
        const mark = page.querySelector('.titlemark');
        const offset = logoTop - mark.getBoundingClientRect().top;
        accent(mark, [{translate: '0 ' + offset + 'px'}, {translate: '0 0'}], 580);
      }
      const greetings = [line('librarian', 'start'), line('detective', 'start')];
      warmPair(portraitsFor(greetings[1]));
      warmScenes(presenter(firstSpeaker), 'question');
      const fade = $('.tea-cover').getAnimations?.().find(a => a.animationName === 'tea-dissolve');
      if (fade) {
        // Prepare the portraits behind the cover. Queue speech only once it has disappeared.
        const opening = session;
        showPair(portraitsFor(greetings[0], false));
        const greet = () => {
          if (session !== opening || session.phase !== 'intro') return;
          lines = greetings;
          advanceLine();
        };
        fade.finished.then(greet, greet);
      } else {
        converse(greetings);
      }
    } else {
      page.innerHTML = logo +
        (bank.length
          ? action('start', icon('book') + '勉強会をはじめる') +
            journals()
          : '<p class="notice">' + (error || '承認済みの問題がないため、出題できません。') + '</p>') +
        '<a class="comic-link" href="https://yawatosho.github.io/librarian_and_detective/koukaibiyori/index.html" ' +
        'target="_blank" rel="noopener" aria-label="漫画『きょうもふたりは公開日和』のサイトを新しいタブで開く">' +
        '漫画「きょうもふたりは公開日和」</a>';
      converse([]);
      conversationTools(false);
      for (const book of updatedBooks) {
        const glyph = page.querySelector('.' + book + '-button svg');
        accent(glyph, [
          {filter: 'none'}, {filter: 'brightness(1.35) drop-shadow(0 0 4px #edb33f)'}, {filter: 'none'},
        ], 850);
      }
      updatedBooks.clear();
    }
  } else if (phase === 'question') {
    page.innerHTML = question(q, n);
    const { fresh, completed } = encounter(q.id, bank);
    if (fresh) updatedBooks.add('journal');
    justCompleted = completed && complete(bank.length);
    converse([line(who, resume ? 'resume' : 'question')]);
    warmPair(waiting);
    warmScenes(who, 'correct', 'incorrect');
  } else if (phase === 'feedback') {
    const ok = q.answer === q.selected;
    page.innerHTML = feedback(q, n);
    audio.chime(ok);
    converse([line(who, ok ? 'correct' : 'incorrect'), line(other, 'explain')]);
    if (session.last) warmScenes(who, session.reaction);
    else if (session.pause) warmScenes('librarian', 'break');
    else warmScenes(other, 'question');
  } else if (phase === 'break' || phase === 'tea') {
    showStory(currentStory, phase);
    if (phase === 'break') warmScenes(other, 'resume');
  } else if (memory) {
    showStory(memory.story, memory.phase);
  } else if (phase === 'result') {
    page.innerHTML = summary();
    converse([line(who, session.reaction), line(other, session.reaction)]);
    warmScenes('librarian', 'tea');
  }
  page.scrollTop = 0;
  if (!initial) $('#paper').focus({ preventScroll: true });
  updateOverflow();
}
function updateOverflow() {
  $('#paper').classList.toggle('more', page.scrollHeight - page.clientHeight - page.scrollTop > 4);
  const review = page.querySelector('.review');
  if (review) review.classList.toggle('more', review.scrollHeight - review.clientHeight - review.scrollTop > 4);
}
page.addEventListener('scroll', updateOverflow, true);
page.addEventListener('toggle', updateOverflow, true);
new ResizeObserver(updateOverflow).observe(page);
async function fadeHome() {
  if (reducedMotion.matches || !game.animate) return returnHome();
  silence();
  const veil = document.createElement('div');
  veil.style.cssText = 'position:absolute;inset:0;background:#fff6e4;z-index:30';
  game.append(veil);
  game.inert = true;
  try {
    await veil.animate({ opacity: [0, 1] }, {
      duration: 290, easing: 'ease-in-out', fill: 'forwards',
    }).finished.catch(() => {});
    returnHome();
    await veil.animate({ opacity: [1, 0] }, {
      duration: 440, easing: 'ease-in-out', fill: 'forwards',
    }).finished.catch(() => {});
  } finally {
    veil.remove();
    game.inert = false;
    $('#paper').focus({ preventScroll: true });
  }
}
function returnHome() {
  game.classList.remove('scene-transition');
  memory = null;
  celebration = null;
  session = new Session();
  render();
}
function backToJournal() {
  returnHome();
  journal.showModal();
  $('#celebrate').focus({preventScroll:true});
}
let lockUntil = 0;
page.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-action]');
  if (button?.dataset.action === 'journal') return openJournal();
  if (button?.dataset.action === 'memories') return openMemories();
  if (button?.dataset.action === 'back-to-memories') return backToMemories();
  if (button?.dataset.action === 'back-to-journal') return backToJournal();
  if (button?.dataset.action === 'memory-tea' && memory?.tea) {
    memory.phase = 'tea';
    return render();
  }
  if (!button || game.classList.contains('scene-transition') || performance.now() < lockUntil) return;
  const id = button.dataset.action;
  const resume = session.phase === 'break' && id === 'next';
  if (id === 'next') audio.cue('paper');
  if (id === 'start' || id === 'title') audio.cue();
  if (id === 'start') {
    // Pick once for the whole session, including a retry via the title.
    currentStory = chooseStory(stories, currentStory);
    firstSpeaker = session.phase === 'tea' ? 1 - firstSpeaker : 0;
    transcript.length = 0;
    if (session.phase === 'title') session.phase = 'intro';
    else session.start(bank, ...questionHistory());
  } else if (id === 'title') return fadeHome();
  else if (id === 'next') {
    if (justCompleted && session.phase === 'feedback') {
      justCompleted = false;
      celebration = 'session';
    } else {
      celebration = null;
      if (session.phase === 'result' ||
          (session.phase === 'feedback' && session.pause && !session.last)) {
        return changeScene(() => session.next(), 420);
      }
      if ((resume || (session.phase === 'feedback' && !session.last)) &&
          !reducedMotion.matches && page.animate) return wipeToQuestion(resume);
      session.next();
    }
  } else {
    if (!session.answer(id)) return;
    recordAnswer(session.current.id, session.current.answer === id);
    audio.cue('stamp');
    if (!reducedMotion.matches) {
      silence();
      button.classList.add('chosen');
      for (const option of page.querySelectorAll('.option')) option.disabled = true;
      lockUntil = performance.now() + 330;
      const answered = session;
      setTimeout(() => {
        if (session === answered && button.isConnected) render();
      }, 170);
      return;
    }
  }
  lockUntil = performance.now() + 330;
  render(false, resume);
});

function bgmPicker() {
  const choices = [['instrumental', 'インスト'], ['song', '歌付き']];
  return '<div class="bgm-picker" role="radiogroup" aria-label="BGMの種類">' +
    choices.map(([value, label]) =>
      `<label><input type="radio" name="bgm-track" value="${value}"${audio.bgmTrack === value ? ' checked' : ''}>${label}</label>`
    ).join('') + '</div>';
}
function soundControl(key, label) {
  const enabled = audio.settings[key];
  const percent = Math.round(audio.level(key));
  const sliderLabel = key === 'bgm' ? 'BGM音量' : '効果音とボイスの音量';
  const slider = key === 'voice' ? '' :
    `<input type="range" min="0" max="100" value="${percent}" data-volume="${key}"
      aria-label="${sliderLabel}" aria-valuetext="${percent}%">`;
  return `<div class="sound-control">
    <button class="setting" data-key="${key}" role="switch" aria-label="${label}" aria-checked="${enabled}">
      ${label}<output>${percent}%</output><span>${enabled ? 'ON' : 'OFF'}</span>
    </button>${slider}${key === 'bgm' ? bgmPicker() : ''}
  </div>`;
}
function modal(type) {
  let title, body;
  if (type === 'log') {
    title = '会話ログ';
    body = '<div class="transcript" tabindex="0">' + transcript.map(({speaker,text}) =>
      '<p>' + (speaker ? '<b>' + names[speaker] + '</b>' : '') + escape(text) + '</p>'
    ).join('') + '</div>';
  } else if (type === 'about') {
    title = '遊び方';
    const count = Math.min(SESSION_SIZE, bank.length);
    const flow = count > QUESTIONS_PER_HALF
      ? [QUESTIONS_PER_HALF + '問', '一休み', (count - QUESTIONS_PER_HALF) + '問', 'お茶の時間']
      : [count + '問', 'お茶の時間'];
    const topic = (symbol, label, text, open = false) =>
      '<details' + (open ? ' open' : '') + '><summary>' + icon(symbol) + label +
      '</summary>' + text + '</details>';
    body = '<div class="guide">' +
      '<p>知識解放局へようこそ。司書さん、探偵さんと一緒に、今日も小さな勉強会を開きましょう。</p>' +
      '<ol aria-label="勉強会の流れ">' + flow.map(step => '<li>' + step + '</li>').join('') + '</ol>' +
      topic('book', '問題に答える',
        '<p>「勉強会をはじめる」を押すと、ふたりの挨拶のあとに第1問が始まります。○×か三択で答えを選びましょう。時間制限はありません。</p>' +
        '<p>解説を読み終えたら「次の問題へ」。初めての問題を優先しながら、復習も交えて出題します。</p>', true) +
      topic('cup', 'ふたりとおしゃべり',
        '<p>吹き出しをタップすると、次のセリフに進みます。一休みとお茶の時間は、背景をタップしても進めます。</p><p>ふたりの挨拶が終わると、お話の題名が現れます。題名が出ている間にタップすると、すぐにお話を始められます。</p>' +
        '<p>金の印は初めてのお話、吹き出しの小枝はお話の終わり。画面下中央の吹き出しから会話ログを開けます。</p>') +
      topic('journal-icon', '手帳を読み返す',
        '<p>タイトル画面から、ふたつの手帳を開けます。</p>' +
        '<p><strong>問題手帳</strong><br>出会った問題の正解と解説を読めます。すべての問題に出会うと、ふたりからお祝いがあります。</p>' +
        '<p><strong>思い出手帳</strong><br>これまでのお話を読み返せます。星を押すとお気に入りに登録できます。</p>') +
      '</div>';
  } else if (type === 'quit') {
    title = '勉強会を終わりますか？';
    body = '<p>途中からの再開はできません。手帳と復習の記録は残ります。</p>' + action('quit', 'タイトルへ戻る', 'link');
  } else {
    title = 'メニュー';
    body = '<label class="mute-all"><input type="checkbox" id="mute-all"' +
      (audio.muted ? ' checked' : '') + '>すべての音をオフ</label>' +
      soundControl('bgm', 'BGM') + soundControl('se', '効果音') +
      soundControl('voice', 'ボイス') +
      '<p class="volume-note">ボイス音量は効果音と連動します。</p>' +
      '<div class="size-control">文字サイズ<div class="bgm-picker" role="radiogroup" aria-label="文字サイズ">' +
      ['標準','大'].map((size, i) => '<label><input type="radio" name="text-size" value="' +
        i + '"' + (display.has('large') === Boolean(i) ? ' checked' : '') + '>' + size + '</label>').join('') +
      '</div></div>';
    if (session.phase !== 'title') body += action('confirm', 'タイトルへ戻る', 'link');
  }
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = body + action('close', type === 'quit' ? '続ける' : '閉じる');
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.primary').focus({preventScroll:true});
  dialog.scrollTop = 0;
  if (type === 'log') $('.transcript').scrollTop = $('.transcript').scrollHeight;
}
document.addEventListener('close', () => {
  if (resumeLine && !$('dialog[open]')) {
    resumeLine = false;
    timer = setTimeout(advanceLine, 900);
  }
}, true);
dialog.addEventListener('change', (e) => {
  if (e.target.name === 'bgm-track') audio.selectBgm(e.target.value);
  if (e.target.id === 'mute-all') audio.toggleMute();
  if (e.target.name === 'text-size') {
    const large = e.target.value === '1';
    preferences.set('large', large);
    document.documentElement.classList.toggle('large', large);
    requestAnimationFrame(updateOverflow);
  }
  if (e.target.type === 'radio' || e.target.type === 'checkbox') audio.cue();
});
dialog.addEventListener('input', (e) => {
  const slider = e.target;
  if (!slider.matches('[data-volume]')) return;
  audio.setLevel(slider.dataset.volume, slider.valueAsNumber);
  slider.setAttribute('aria-valuetext', slider.value + '%');
  for (const button of dialog.querySelectorAll('[data-key]')) {
    button.querySelector('output').textContent = Math.round(audio.level(button.dataset.key)) + '%';
  }
});
dialog.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const { key, action: id } = btn.dataset;
  if (key) {
    audio.toggle(key);
    audio.cue();
    btn.setAttribute('aria-checked', audio.settings[key]);
    btn.querySelector('span').textContent = audio.settings[key] ? 'ON' : 'OFF';
  } else if (id === 'confirm' && ['intro', 'question', 'feedback', 'break'].includes(session.phase)) modal('quit');
  else if (id) {
    dialog.close();
    if (['quit', 'confirm'].includes(id)) returnHome();
  }
});
for (const key of ['about', 'menu', 'log']) $('#' + key).onclick = () => modal(key);
$('#privacyOpen').onclick = () => $('#privacy').showModal();
// One burst per completed press, even when a label forwards a second click.
let tapPending = false;
document.addEventListener('pointerdown', e => { tapPending = e.button === 0; }, true);
document.addEventListener('pointercancel', () => { tapPending = false; }, true);
document.addEventListener('click', e => {
  if (!tapPending) return;
  tapPending = false;
  if (!e.detail || reducedMotion.matches || e.button !== 0) return;
  const control = e.target.closest('button, summary, a, label, input');
  if (control) {
    if (control.matches(':disabled, input[type="range"]')) return;
    if (control.dataset.action && performance.now() < lockUntil && page.contains(control)) return;
    if (game.classList.contains('scene-transition') && (control === bubble || page.contains(control))) return;
  } else {
    const advancing = page.querySelector('.story-heading.revealing') ||
      (!bubble.hidden && (session.phase === 'intro' || (lines.length && bubble.closest('.story'))));
    if (!advancing || !game.contains(e.target) || game.classList.contains('scene-transition')) return;
  }
  showTap(e.clientX, e.clientY, game.clientWidth);
}, true);
// Check the target before a button can replace the scene or the speech text.
game.addEventListener('click', (e) => {
  if (e.target.closest('button, a')) return;
  if (page.querySelector('.story-heading.revealing')) return nextLine();
  if (bubble.hidden) return;
  if (session.phase !== 'intro' && (!lines.length || !bubble.closest('.story'))) return;
  nextLine();
}, true);
bubble.onclick = nextLine;
document.addEventListener(
  'click',
  (e) => {
    if (e.target.closest('[data-action="start"], .option, .stage #bubble')) audio.unlock();
    const target = e.target.closest('button:enabled, summary');
    if (!target || target === bubble || target.matches('[data-key], [data-favorite], .option')) return;
    if (target.matches('[data-scene], [data-action="memory-tea"]')) return;
    if (target.matches('summary, #celebrate, [data-action^="back-to-"]')) {
      audio.cue('paper', target.matches('details[open] summary') ? .85 : 1);
    } else if (!target.closest('#journal, #memories') &&
               !target.matches('[data-action="next"], [data-action="start"], [data-action="title"], .journals button')) {
      audio.cue();
    }
  },
  true,
);
for (const book of [journal, album]) {
  book.addEventListener('close', () => audio.cue('paper', .81));
}
document.addEventListener('keydown', (e) => {
  if (e.repeat && [' ', 'Enter'].includes(e.key)) e.preventDefault();
  if ([' ', 'Enter'].includes(e.key) && e.target === $('#paper') &&
      page.querySelector('.story-heading.revealing')) {
    e.preventDefault();
    nextLine();
    return;
  }
  if (e.key === 'Escape' && !$('dialog[open]')) {
    e.preventDefault();
    if (celebration === 'journal') backToJournal();
    else if (memory) backToMemories();
    else modal('menu');
  }
});
try {
  const data = await loadData();
  bank = data.questions.filter((q) => q.status === 'approved');
  voices = data.voices;
  stories = data.stories;
} catch {
  error = '問題集を読み込めませんでした。ページを再読み込みしてください。';
}
render(true);
