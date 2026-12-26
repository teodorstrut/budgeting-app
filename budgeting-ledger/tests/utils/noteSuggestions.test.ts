import { rankNoteSuggestions } from '@/utils/noteSuggestions';

/** One use per note given, all on the same day unless a date is given as [note, date]. */
const uses = (...notes: (string | [note: string, date: string])[]) =>
  notes.map((n) => (typeof n === 'string' ? { note: n, date: '2026-03-01' } : { note: n[0], date: n[1] }));

describe('rankNoteSuggestions', () => {
  it.each(['', '   '])('suggests nothing while only %p is typed', (typed) => {
    expect(rankNoteSuggestions(uses('Bus'), typed)).toEqual([]);
  });

  it.each(['b', 'B', 'bU', '  bus'])('finds "Bus ticket" when %p is typed', (typed) => {
    expect(rankNoteSuggestions(uses('Bus ticket'), typed)).toEqual(['Bus ticket']);
  });

  it('matches the start of the note only', () => {
    expect(rankNoteSuggestions(uses('School bus', 'Taxi'), 'b')).toEqual([]);
  });

  it('ignores the case of letters outside ASCII too, but not the diacritics', () => {
    expect(rankNoteSuggestions(uses('Școală'), 'șc')).toEqual(['Școală']);
    expect(rankNoteSuggestions(uses('Școală'), 'sc')).toEqual([]);
  });

  it('puts the most used first, even when another one is more recent', () => {
    const history = uses(['Bread', '2026-03-20'], ['Bus', '2026-03-01'], ['Bus', '2026-02-01']);
    expect(rankNoteSuggestions(history, 'b')).toEqual(['Bus', 'Bread']);
  });

  it('breaks a tie by the most recent use, then alphabetically', () => {
    const history = uses(['Bus', '2026-03-01'], ['Bike', '2026-03-01'], ['Boat', '2026-03-02']);
    expect(rankNoteSuggestions(history, 'b')).toEqual(['Boat', 'Bike', 'Bus']);
  });

  it('counts spellings that differ in case or outer spaces as one, shown in the most recent spelling', () => {
    const history = uses(['bus', '2026-01-01'], [' Bus ', '2026-03-01'], ['BUS', '2026-02-01'], ['Boat', '2026-03-05'], ['Boat', '2026-03-06']);
    expect(rankNoteSuggestions(history, 'b')).toEqual(['Bus', 'Boat']);
  });

  it('leaves out what is already typed, but offers another capitalisation of it', () => {
    expect(rankNoteSuggestions(uses('Bus', 'Bus ticket'), 'Bus')).toEqual(['Bus ticket']);
    expect(rankNoteSuggestions(uses('Bus'), 'bus')).toEqual(['Bus']);
  });

  it('returns three at most, or as many as asked for', () => {
    const history = uses('Ba', 'Bb', 'Bc', 'Bd');
    expect(rankNoteSuggestions(history, 'b')).toEqual(['Ba', 'Bb', 'Bc']);
    expect(rankNoteSuggestions(history, 'b', 1)).toEqual(['Ba']);
  });
});
