/**
 * Clock and locale control for tests.
 */

/**
 * Freezes "now" at a LOCAL date and time (so the test means the same thing in
 * every time zone). Only Date is faked: timers keep running, so promises and
 * async code behave normally. setup.ts restores real time after every test.
 */
export const freezeTime = (
  year: number,
  month: number,
  day: number,
  hours = 12,
  minutes = 0,
  seconds = 0
): Date => {
  const now = new Date(year, month - 1, day, hours, minutes, seconds);
  jest.useFakeTimers({
    now,
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'performance',
      'hrtime',
    ],
  });
  return now;
};

/**
 * The app formats dates in the device's language on purpose
 * (`toLocaleDateString(undefined, ...)`). Tests pin that language to US
 * English so the expected text does not depend on the machine running them.
 */
export const useEnglishLocale = (): void => {
  const dateString = Date.prototype.toLocaleDateString;
  const timeString = Date.prototype.toLocaleTimeString;
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (this: Date, _locale, options) {
      return dateString.call(this, 'en-US', options);
    });
  jest
    .spyOn(Date.prototype, 'toLocaleTimeString')
    .mockImplementation(function (this: Date, _locale, options) {
      return timeString.call(this, 'en-US', options);
    });
};
