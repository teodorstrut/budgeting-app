import { Animated } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';

const layoutEvent = (height: number) => ({ nativeEvent: { layout: { height } } }) as any;
const value = (v: Animated.Value): number => (v as any).__getValue();

/** Replaces the animations with recorders so the test can see what would be played. */
const spyOnAnimations = () => {
  const timing = jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }) as any);
  const parallel = jest.spyOn(Animated, 'parallel').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }) as any);
  return { timing, parallel };
};

describe('useAnimatedSheet', () => {
  it('starts hidden below the screen when closed', async () => {
    const { result } = await renderHook(() => useAnimatedSheet(false));
    expect(value(result.current.translateY)).toBe(600);
    expect(value(result.current.backdropOpacity)).toBe(0);
  });

  it('starts in place with a visible backdrop when open', async () => {
    const { result } = await renderHook(() => useAnimatedSheet(true));
    expect(value(result.current.translateY)).toBe(0);
    expect(value(result.current.backdropOpacity)).toBe(1);
  });

  it('while closed, every layout moves the resting position to the measured height and reports it', async () => {
    const onHeightChange = jest.fn();
    const { result } = await renderHook(() => useAnimatedSheet(false, onHeightChange));
    await act(async () => result.current.onLayout(layoutEvent(250)));
    expect(value(result.current.translateY)).toBe(250);
    expect(value(result.current.backdropOpacity)).toBe(0);
    expect(onHeightChange).toHaveBeenLastCalledWith(250);

    // the same sheet reused for a taller list never ends up partly visible
    await act(async () => result.current.onLayout(layoutEvent(400)));
    expect(value(result.current.translateY)).toBe(400);
    expect(onHeightChange).toHaveBeenLastCalledWith(400);
  });

  it('while open, a layout reports the height but does not move the sheet', async () => {
    const onHeightChange = jest.fn();
    const { result } = await renderHook(() => useAnimatedSheet(true, onHeightChange));
    await act(async () => result.current.onLayout(layoutEvent(300)));
    expect(value(result.current.translateY)).toBe(0);
    expect(onHeightChange).toHaveBeenCalledWith(300);
  });

  it('works without a height callback', async () => {
    const { result } = await renderHook(() => useAnimatedSheet(false));
    await act(async () => result.current.onLayout(layoutEvent(100)));
    expect(value(result.current.translateY)).toBe(100);
  });

  it('plays no animation before the first layout (GOTCHAS: avoids a jump on mount)', async () => {
    const { timing, parallel } = spyOnAnimations();
    const { rerender } = await renderHook(({ visible }: { visible: boolean }) => useAnimatedSheet(visible), { initialProps: { visible: false } });
    await rerender({ visible: true });
    expect(timing).not.toHaveBeenCalled();
    expect(parallel).not.toHaveBeenCalled();
  });

  it('after the first layout, opening slides the sheet to 0 and fades the backdrop in over 280 ms', async () => {
    const { timing, parallel } = spyOnAnimations();
    const { result, rerender } = await renderHook(({ visible }: { visible: boolean }) => useAnimatedSheet(visible), { initialProps: { visible: false } });
    await act(async () => result.current.onLayout(layoutEvent(250)));
    await rerender({ visible: true });
    expect(timing).toHaveBeenCalledWith(result.current.translateY, { toValue: 0, duration: 280, useNativeDriver: true });
    expect(timing).toHaveBeenCalledWith(result.current.backdropOpacity, { toValue: 1, duration: 280, useNativeDriver: true });
    expect(parallel).toHaveBeenCalledTimes(1);
  });

  it('closing slides the sheet down to its measured height and fades the backdrop out', async () => {
    const { timing } = spyOnAnimations();
    const { result, rerender } = await renderHook(({ visible }: { visible: boolean }) => useAnimatedSheet(visible), { initialProps: { visible: true } });
    await act(async () => result.current.onLayout(layoutEvent(320)));
    await rerender({ visible: false });
    expect(timing).toHaveBeenCalledWith(result.current.translateY, { toValue: 320, duration: 280, useNativeDriver: true });
    expect(timing).toHaveBeenCalledWith(result.current.backdropOpacity, { toValue: 0, duration: 280, useNativeDriver: true });
  });
});
