/**
 * Animations in tests. A component that starts a real `Animated` animation on mount would run it on
 * real timers outside `act`, which makes React warn and the test flaky. Call this in `beforeEach`
 * of any test that renders a screen: animations then do nothing, and the values they would have
 * animated to are recorded on the returned spy (`timing.mock.calls`).
 */
import { Animated } from 'react-native';

export const stubAnimations = () => {
  const handle = () => ({ start: jest.fn((cb?: (r: { finished: boolean }) => void) => cb?.({ finished: true })), stop: jest.fn(), reset: jest.fn() }) as any;
  const timing = jest.spyOn(Animated, 'timing').mockImplementation(handle);
  jest.spyOn(Animated, 'parallel').mockImplementation(handle);
  jest.spyOn(Animated, 'sequence').mockImplementation(handle);
  jest.spyOn(Animated, 'spring').mockImplementation(handle);
  return { timing };
};
