// A front pose addresses the player. The two side sheets already face inward.
export const poses = [
  'side-listen',
  'explain',
  'side-smile',
  'side-talk',
  'side-think',
  'normal',
  'correct',
  'celebrate',
  'encourage',
  'side-empathy',
  'side-celebrate',
  'side-explain',
  'talk',
  'side-tea',
  'tea',
  'think',
];

export function portraitsFor({ speaker, scene, expression, id }, replying = false) {
  const pair = (talking, listening) =>
    speaker === 'detective'
      ? { detective: talking, librarian: listening }
      : { detective: listening, librarian: talking };
  switch (scene) {
    case 'start':
      return { detective: 'encourage', librarian: speaker === 'librarian' ? 'talk' : 'side-smile' };
    case 'break':
      return speaker === 'librarian'
        ? pair('side-talk', 'side-listen')
        : pair('side-talk', 'side-smile');
    case 'question':
      if (id.endsWith('_02')) return pair('think', 'side-think');
      if (id.endsWith('_03')) return pair(expression, 'side-empathy');
      return pair('talk', 'side-listen');
    case 'resume':
      return pair(expression, 'side-listen');
    case 'correct':
      return pair('correct', 'celebrate');
    case 'incorrect':
      // The new closed-eye smile is exuberant. Keep these responses gentler.
      if (id === 'detective_incorrect_01') return pair('explain', 'side-listen');
      if (id.endsWith('_02')) return pair('think', 'side-listen');
      return pair('talk', 'side-listen');
    case 'explain':
      // 「ここがポイントです。」uses the front sheet's lower-left smile.
      if (id === 'librarian_explain_01') return pair('correct', 'side-listen');
      if (id === 'librarian_explain_02') return pair('talk', 'side-listen');
      // 「ふむふむ、なるほど。」is a response to the librarian.
      if (id === 'detective_explain_01') return pair('side-empathy', 'side-explain');
      return pair('explain', 'side-listen');
    case 'perfect':
      return replying ? pair('side-celebrate', 'side-smile') : pair('celebrate', 'correct');
    case 'good':
      return replying ? pair('side-smile', 'side-celebrate') : pair('correct', 'side-smile');
    case 'low':
      return speaker === 'detective'
        ? pair('side-explain', 'side-smile')
        : pair('encourage', 'side-listen');
    case 'tea':
      return speaker === 'librarian' ? pair('tea', 'side-tea') : pair('side-tea', 'side-tea');
    case 'end':
      return pair('tea', speaker === 'detective' ? 'tea' : 'side-tea');
    default:
      return pair(expression, 'side-listen');
  }
}

export const waiting = { detective: 'side-think', librarian: 'normal' };
