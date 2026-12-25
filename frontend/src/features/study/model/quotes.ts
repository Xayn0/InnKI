/**
 * What the app says after a session. Most lines are ours and do not take themselves seriously. About
 * every fifth one is meant to stay with you: too many of those in a row, and nobody reads them.
 *
 * Everything with an author was looked up, and `source` says where it is from. Do not add one without.
 * Jokes are about the session, never about what somebody is worth.
 */

export interface Quote {
  text: string;
  author?: string;
  source?: string;
}

export type Outcome = 'good' | 'bad';

export const PLAYFUL: Record<Outcome, readonly Quote[]> = {
  good: [
    { text: 'You studied well this time. That does not mean you will pass, by the way.' },
    { text: 'Look at you, doing the thing you said you would do. Scientists are baffled.' },
    { text: 'Somewhere, a deadline just got nervous.' },
    { text: 'Good job. Your phone missed you. It will survive.' },
    { text: 'That was suspiciously productive. Who are you, and what did you do with the user?' },
    { text: 'Future you just sent a thank-you card. It says: “More of this, please.”' },
    { text: 'You could have watched eleven videos about how to study. You studied instead. Bold.' },
    { text: 'The exam does not know it yet, but it has a problem now.' },
    { text: 'Another brick. One day people will ask where the house came from.' },
    { text: 'Goals: done. Ego: slightly bigger. Snack: earned.' },
    { text: 'If they sold what you just did as a pill, it would cost 80 a month.' },
    { text: 'Certified locked in. Please do not tell the couch.' },
    {
      text: 'I hated every minute of it. But I said to myself, “Suffer now, and live the rest of your life as a champion.”',
      author: 'Muhammad Ali, on training',
      source: 'Newsweek, 25 September 1978',
    },
    {
      text: 'Genius is one percent inspiration, ninety-nine percent perspiration.',
      author: 'Thomas Edison',
      source: 'He confirmed it in a letter of 1927',
    },
  ],
  bad: [
    { text: 'Your goals would like to speak to a manager.' },
    { text: 'You booked it. You showed up. Then you two just looked at each other, apparently.' },
    { text: 'Not your best work. We both know it. The desk knows it, too.' },
    { text: 'The good news: there is plenty of room for improvement. So much room.' },
    { text: 'That session was mostly decorative.' },
    { text: 'Excuses burn zero calories and prove zero theorems. Again?' },
    { text: 'The textbook remains undefeated. Rematch?' },
    { text: 'Procrastination called. It wants to thank you for your loyalty.' },
    { text: 'We will not tell anyone. But the tracker saw everything.' },
    { text: 'It is okay, you are growing. Slowly. Like a cactus. But growing.' },
    { text: 'Everyone has a bad session. The trick is to not make it a subscription.' },
    { text: 'Smaller goals next time? Even Rome started with one very stressed guy and a brick.' },
    {
      text: 'You can’t climb the ladder of success with your hands in your pockets.',
      author: 'Arnold Schwarzenegger',
      source: 'Commencement speech, University of Southern California, 2009',
    },
    {
      text: 'I’ve failed over and over and over again in my life. And that is why I succeed.',
      author: 'Michael Jordan',
      source: 'As quoted in “Nike Culture”, 1998',
    },
  ],
};

export const DEEP: Record<Outcome, readonly Quote[]> = {
  good: [
    {
      text: 'The soul becomes dyed with the colour of its thoughts.',
      author: 'Marcus Aurelius',
      source: 'Meditations V, 16',
    },
    {
      text: 'No great thing is created suddenly, any more than a bunch of grapes or a fig.',
      author: 'Epictetus',
      source: 'Discourses I, 15',
    },
    {
      text: 'Drops of water hollow out a stone.',
      author: 'Ovid',
      source: 'Letters from the Black Sea IV, 10',
    },
    {
      text: 'As long as you live, keep learning how to live.',
      author: 'Seneca',
      source: 'Letters to Lucilius 76',
    },
    {
      text: 'They can because they think they can.',
      author: 'Virgil',
      source: 'Aeneid V, 231',
    },
  ],
  bad: [
    {
      text: 'While we are postponing, life speeds by.',
      author: 'Seneca',
      source: 'Letters to Lucilius 1',
    },
    {
      text: 'It is not because things are difficult that we do not dare, but because we do not dare, things are difficult.',
      author: 'Seneca',
      source: 'Letters to Lucilius 104',
    },
    {
      text: 'He who has begun has half done. Dare to be wise; begin!',
      author: 'Horace',
      source: 'Epistles I, 2',
    },
    {
      text: 'The first principle is that you must not fool yourself, and you are the easiest person to fool.',
      author: 'Richard Feynman',
      source: 'Caltech, 1974',
    },
    {
      text: 'Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.',
      author: 'Samuel Beckett',
      source: 'Worstward Ho',
    },
    {
      text: 'First say to yourself what you would be; and then do what you have to do.',
      author: 'Epictetus',
      source: 'Discourses III, 23',
    },
  ],
};

const DEEP_SHARE = 0.2;

/**
 * Picks a line that was not among the latest ones, and never two deep ones in a row. `recent` are the
 * texts that were shown before, latest first. `random` returns numbers from 0 to 1.
 */
export function pickQuote(
  outcome: Outcome,
  recent: readonly string[],
  random: () => number = Math.random,
): Quote {
  const isDeep = (text: string | undefined) =>
    [...DEEP.good, ...DEEP.bad].some((quote) => quote.text === text);
  // Raised a little, because a fifth is meant to remain after the ones that may not follow each other.
  const chance = DEEP_SHARE / (1 - DEEP_SHARE);
  const pool = !isDeep(recent[0]) && random() < chance ? DEEP[outcome] : PLAYFUL[outcome];
  // At most half of the pool is out, so there is always a choice.
  const used = recent.filter((text) => pool.some((quote) => quote.text === text));
  const blocked = new Set(used.slice(0, Math.floor(pool.length / 2)));
  const fresh = pool.filter(({ text }) => !blocked.has(text));
  const quote = fresh[Math.floor(random() * fresh.length)] ?? pool[0];
  if (!quote) throw new Error('There are no quotes');
  return quote;
}
