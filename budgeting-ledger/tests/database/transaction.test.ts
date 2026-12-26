import db from '@/database/connection';
import { DatabaseBusyError, inTransaction } from '@/database/transaction';
import { freshDb, injectFault } from '../support/db';

const names = () => db.getAllSync('SELECT name FROM categories ORDER BY id').map((c: { name: string }) => c.name);
const add = (name: string) => db.runSync(`INSERT INTO categories (name, type) VALUES (?, 'expense')`, [name]);

beforeEach(() => {
  freshDb({ seed: false });
});

it('keeps everything and returns the result', () => {
  expect(inTransaction(() => [add('a'), add('b')].length)).toBe(2);
  expect(names()).toEqual(['a', 'b']);
});

it('keeps nothing when the work fails, passes the error on, and leaves no transaction open', () => {
  expect(() =>
    inTransaction(() => {
      add('a');
      throw new Error('stop');
    })
  ).toThrow('stop');
  expect(names()).toEqual([]);
  expect(inTransaction(() => add('b').changes)).toBe(1);
});

it('keeps nothing when COMMIT fails', () => {
  const fault = injectFault((_, sql) => sql === 'COMMIT', 'disk full');
  expect(() => inTransaction(() => add('a'))).toThrow('disk full');
  fault.restore();
  expect(names()).toEqual([]);
});

it('reports the first error when ROLLBACK fails as well', () => {
  injectFault((_, sql) => sql === 'ROLLBACK', 'rollback failed');
  expect(() =>
    inTransaction(() => {
      throw new Error('the real reason');
    })
  ).toThrow('the real reason');
});

it('refuses to run inside another transaction, and leaves that one alone', () => {
  inTransaction(() => {
    add('outer');
    expect(() => inTransaction(() => add('inner'))).toThrow(DatabaseBusyError);
  });
  expect(names()).toEqual(['outer']);
});

it('takes the write lock at once, unless the work only reads', () => {
  const probe = injectFault(() => false);
  inTransaction(() => undefined);
  inTransaction(() => undefined, 'BEGIN');
  expect(probe.statements).toEqual(['BEGIN IMMEDIATE', 'COMMIT', 'BEGIN', 'COMMIT']);
});
