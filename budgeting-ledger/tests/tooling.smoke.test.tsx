/**
 * Phase 0, step 0.1: proves the tool chain works on this stack (Expo 58,
 * React Native 0.88, React 19.3). These are not behaviour tests of the app.
 * Each test answers one "validate" item from docs/v2/tech/phase-0-testing.md.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import Database from 'better-sqlite3';

describe('tooling smoke tests', () => {
  it('better-sqlite3 runs real SQL in memory on this machine', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)');
    const result = db.prepare('INSERT INTO t (name) VALUES (?)').run('a');
    expect(Number(result.lastInsertRowid)).toBe(1);
    expect(db.prepare('SELECT name FROM t').all()).toEqual([{ name: 'a' }]);
    db.close();
  });

  it('React Native Testing Library renders a React Native component', async () => {
    await render(
      <View>
        <Text>hello household</Text>
      </View>
    );
    expect(screen.getByText('hello household')).toBeTruthy();
  });

  it('react-native-reanimated can be imported under Jest', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const reanimated = require('react-native-reanimated');
    expect(reanimated).toBeTruthy();
  });

  it('react-native-gesture-handler can be imported under Jest', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const gestureHandler = require('react-native-gesture-handler');
    expect(gestureHandler).toBeTruthy();
  });
});
