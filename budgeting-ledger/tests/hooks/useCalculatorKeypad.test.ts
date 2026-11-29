import { act, renderHook } from '@testing-library/react-native';
import { useCalculatorKeypad } from '@/hooks/useCalculatorKeypad';

describe('useCalculatorKeypad', () => {
  it('starts closed, with no target and height 0', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad());
    expect(result.current).toMatchObject({ visible: false, target: null, height: 0 });
  });

  it('can start open with a target', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad<string>(true, 'total'));
    expect(result.current).toMatchObject({ visible: true, target: 'total' });
  });

  it('open() with no target keeps the previous target', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad<number>(false, 3));
    await act(async () => result.current.open());
    expect(result.current).toMatchObject({ visible: true, target: 3 });
  });

  it('open(target) sets the target, and close() hides without forgetting it', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad<number>());
    await act(async () => result.current.open(2));
    expect(result.current).toMatchObject({ visible: true, target: 2 });
    await act(async () => result.current.close());
    expect(result.current).toMatchObject({ visible: false, target: 2 });
  });

  it('treats target 0 as a real target, not as "no target" (GOTCHAS: index 0 is falsy)', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad<number>(false, 5));
    await act(async () => result.current.open(0));
    expect(result.current.target).toBe(0);
  });

  it('records the height reported by the keypad', async () => {
    const { result } = await renderHook(() => useCalculatorKeypad());
    await act(async () => result.current.onHeightChange(320));
    expect(result.current.height).toBe(320);
  });
});
