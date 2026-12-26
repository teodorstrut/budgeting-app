/** What a person does on a screen, by test id. */
import React from 'react';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { renderWithTheme } from './render';

export const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);

// The real one, also in a test with a stopped clock.
const realTimeout = setTimeout;
const pause = (ms: number) => act(() => new Promise<void>((resolve) => void realTimeout(resolve, ms)));

/** While something is running, a text on the screen ends with "…". */
const isBusy = () => screen.queryAllByText(/…$/).length > 0;

const wait = async (isThere: () => boolean, what: string): Promise<void> => {
  // Calculating a key takes a while, and many tests run side by side. But less than Jest's own 5 seconds, so that
  // the message below is seen.
  const start = performance.now();
  for (let ms = 0; performance.now() - start < 4000; ms = 10) {
    await pause(ms);
    if (isThere() && !isBusy()) return;
  }
  throw new Error(`Did not appear: ${what}\n${JSON.stringify(screen.toJSON())?.match(/"(?:testID":"[^"]+|[^":]{12,})"/g)?.join(' ')}`);
};
/** Waits for something to appear, by test id or by text. */
export const seen = (testID: string) => wait(() => screen.queryByTestId(testID) !== null, testID);
export const read = (text: string | RegExp) => wait(() => screen.queryByText(text) !== null, String(text));

/** Presses, and waits until what it started is over. */
export const press = async (testID: string): Promise<void> => {
  await fireEvent.press(screen.getByTestId(testID));
  await wait(() => true, 'the end of the action');
};

/** Opens a screen as if the app had been closed before. */
export const open = async (element: React.ReactElement): Promise<void> => {
  await cleanup();
  await renderWithTheme(element);
  await wait(() => true, 'the end of loading');
};
