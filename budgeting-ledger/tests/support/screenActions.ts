/** What a person does on a screen, by test id. */
import React from 'react';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { renderWithTheme } from './render';

export const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
export const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);

// The real one, also in a test with a stopped clock.
const realTimeout = setTimeout;
const pause = (ms: number) => act(() => new Promise<void>((resolve) => void realTimeout(resolve, ms)));

const wait = async (isThere: () => boolean, what: string): Promise<void> => {
  // Calculating a key takes a while, and many tests run side by side.
  for (let tries = 0; tries < 400; tries += 1) {
    if (isThere()) return pause(0); // the action that brought it may still be ending
    await pause(10);
  }
  throw new Error(`Did not appear: ${what}\n${JSON.stringify(screen.toJSON())?.match(/"(?:testID":"[^"]+|[^":]{12,})"/g)?.join(' ')}`);
};
/** Waits for something to appear, by test id or by text. */
export const seen = (testID: string) => wait(() => screen.queryByTestId(testID) !== null, testID);
export const read = (text: string | RegExp) => wait(() => screen.queryByText(text) !== null, String(text));

/** Opens a screen as if the app had been closed before. */
export const open = async (element: React.ReactElement): Promise<void> => {
  await cleanup();
  await renderWithTheme(element);
  await act(async () => {});
};
