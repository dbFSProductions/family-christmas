/*
 * The Triv Purs categories. The questions are in data/trivia-easy.js,
 * data/trivia-medium.js and data/trivia-hard.js. (The main set used to be here; the
 * family found it too hard, so its gentler questions moved to medium and some to hard.
 * The rest are in the GitHub history of this file.)
 */
const TRIVIA_CATEGORIES = [
  { id: 'geo',   name: 'Geography',        color: '#42a5f5', icon: '🌍' },
  { id: 'tv',    name: 'TV & Film',        color: '#f06292', icon: '📺' },
  { id: 'hist',  name: 'History',          color: '#ffd54f', icon: '📜' },
  { id: 'music', name: 'Music',            color: '#ba68c8', icon: '🎵' },
  { id: 'sci',   name: 'Science & Nature', color: '#66bb6a', icon: '🔬' },
  { id: 'sport', name: 'Sport & Leisure',  color: '#ffa726', icon: '⚽' },
];
