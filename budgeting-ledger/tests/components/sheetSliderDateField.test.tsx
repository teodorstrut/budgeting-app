/**
 * BottomSheetModal, SplitSlider and TransactionDateTimeField. The slider and the date picker are
 * native components; they are replaced by stand-ins that expose their props so the test can drive them.
 */
import React from 'react';
import { Platform, Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { SplitSlider } from '@/components/ui/SplitSlider';
import { TransactionDateTimeField } from '@/components/ui/TransactionDateTimeField';
import { freshDb } from '../support/db';
import { renderWithTheme } from '../support/render';
import { useEnglishLocale } from '../support/time';

let mockSliderProps: any = null;
let mockSliderRenders = 0;
jest.mock('@react-native-community/slider', () => ({
  __esModule: true,
  default: (props: any) => {
    mockSliderProps = props;
    mockSliderRenders += 1;
    return null;
  },
}));

let mockPickerProps: any = null;
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: (props: any) => {
    mockPickerProps = props;
    return null;
  },
}));

beforeEach(() => {
  freshDb({ seed: false });
  mockSliderProps = null;
  mockSliderRenders = 0;
  mockPickerProps = null;
});

describe('BottomSheetModal', () => {
  const content = () => screen.getByText('Sheet content');
  const tree = () => JSON.stringify(screen.toJSON());

  it('shows its children', async () => {
    await renderWithTheme(
      <BottomSheetModal visible onClose={jest.fn()}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    expect(content()).toBeTruthy();
  });

  it('closes when the backdrop is pressed', async () => {
    const onClose = jest.fn();
    await renderWithTheme(
      <BottomSheetModal visible onClose={onClose}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets touches through to the screen behind while hidden', async () => {
    const { rerender } = await renderWithTheme(
      <BottomSheetModal visible={false} onClose={jest.fn()}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    expect(tree().match(/"pointerEvents":"none"/g)?.length).toBe(2); // backdrop and sheet
    await rerender(
      <BottomSheetModal visible onClose={jest.fn()}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    expect(tree()).not.toContain('"pointerEvents":"none"');
  });

  it('reports its measured height', async () => {
    const onHeightChange = jest.fn();
    await renderWithTheme(
      <BottomSheetModal visible onClose={jest.fn()} onHeightChange={onHeightChange}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    await fireEvent.layout(content().parent!, { width: 300, height: 280 });
    expect(onHeightChange).toHaveBeenCalledWith(280);
  });

  it('pads the bottom by the larger of the safe-area inset and the minimum, plus 16 and any extra', async () => {
    const render = (props: Partial<React.ComponentProps<typeof BottomSheetModal>>) => (
      <BottomSheetModal visible onClose={jest.fn()} {...props}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    const { rerender } = await renderWithTheme(render({}));
    expect(content().parent).toHaveStyle({ paddingBottom: 32 }); // inset 0 -> minimum 16, +16
    await rerender(render({ minBottomInset: 40 }));
    expect(content().parent).toHaveStyle({ paddingBottom: 56 });
    await rerender(render({ extraBottomPadding: 300 })); // keyboard open
    expect(content().parent).toHaveStyle({ paddingBottom: 332 });
  });

  it('merges a caller style over the base sheet style', async () => {
    await renderWithTheme(
      <BottomSheetModal visible onClose={jest.fn()} sheetStyle={{ maxHeight: 123 }}>
        <Text>Sheet content</Text>
      </BottomSheetModal>
    );
    expect(content().parent).toHaveStyle({ maxHeight: 123 });
  });
});

describe('SplitSlider', () => {
  const baseProps = { percentage: 30, maximumValue: 100, trackColor: '#0f0', surfaceColor: '#eee' };

  it('shows the given percentage, with the given range and colours', async () => {
    await renderWithTheme(<SplitSlider {...baseProps} onValueChange={jest.fn()} />);
    expect(mockSliderProps).toMatchObject({
      minimumValue: 0,
      maximumValue: 100,
      value: 30,
      minimumTrackTintColor: '#0f0',
      thumbTintColor: '#0f0',
      maximumTrackTintColor: '#eee',
    });
  });

  it('never lets the maximum fall below the current value', async () => {
    await renderWithTheme(<SplitSlider {...baseProps} percentage={80} maximumValue={50} onValueChange={jest.fn()} />);
    expect(mockSliderProps.maximumValue).toBe(80);
  });

  it('keeps its own value while dragging and reports each change', async () => {
    const onValueChange = jest.fn();
    await renderWithTheme(<SplitSlider {...baseProps} onValueChange={onValueChange} />);
    await act(async () => mockSliderProps.onSlidingStart());
    await act(async () => mockSliderProps.onValueChange(45));
    expect(onValueChange).toHaveBeenCalledWith(45);
    expect(mockSliderProps.value).toBe(45);
  });

  it('takes a new percentage from the parent when it is not being dragged', async () => {
    const onValueChange = jest.fn();
    const { rerender } = await renderWithTheme(<SplitSlider {...baseProps} onValueChange={onValueChange} />);
    await rerender(<SplitSlider {...baseProps} percentage={60} onValueChange={onValueChange} />);
    expect(mockSliderProps.value).toBe(60);
  });

  it('ignores the parent while this slider is being dragged (GOTCHAS: sibling sliders must not move the thumb)', async () => {
    const onValueChange = jest.fn();
    const { rerender } = await renderWithTheme(<SplitSlider {...baseProps} onValueChange={onValueChange} />);
    await act(async () => mockSliderProps.onSlidingStart());
    await act(async () => mockSliderProps.onValueChange(45));
    await rerender(<SplitSlider {...baseProps} percentage={10} onValueChange={onValueChange} />);
    expect(mockSliderProps.value).toBe(45);

    await act(async () => mockSliderProps.onSlidingComplete());
    await rerender(<SplitSlider {...baseProps} percentage={20} onValueChange={onValueChange} />);
    expect(mockSliderProps.value).toBe(20);
  });

  it('does not re-render when the parent re-renders with identical props, but does when a prop changes', async () => {
    const onValueChange = jest.fn();
    const { rerender } = await renderWithTheme(<SplitSlider {...baseProps} onValueChange={onValueChange} />);
    const rendersAfterMount = mockSliderRenders;
    await rerender(<SplitSlider {...baseProps} onValueChange={onValueChange} />);
    expect(mockSliderRenders).toBe(rendersAfterMount);
    await rerender(<SplitSlider {...baseProps} maximumValue={90} onValueChange={onValueChange} />);
    expect(mockSliderRenders).toBeGreaterThan(rendersAfterMount);
    const afterMax = mockSliderRenders;
    await rerender(<SplitSlider {...baseProps} maximumValue={90} trackColor="#00f" onValueChange={onValueChange} />);
    expect(mockSliderRenders).toBeGreaterThan(afterMax);
  });
});

describe('TransactionDateTimeField', () => {
  const value = new Date(2026, 2, 15, 9, 30, 45);

  beforeEach(() => {
    useEnglishLocale();
  });

  it('shows the date and the time, under a "Date & Time" label, with no picker open', async () => {
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={jest.fn()} />);
    expect(screen.getByText('Date & Time')).toBeTruthy();
    expect(screen.getByText('3/15/2026')).toBeTruthy();
    expect(screen.getByText('09:30 AM')).toBeTruthy();
    expect(mockPickerProps).toBeNull();
  });

  it('opens the date picker when the date is pressed', async () => {
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={jest.fn()} />);
    await fireEvent.press(screen.getByText('3/15/2026'));
    expect(mockPickerProps).toMatchObject({ mode: 'date', value, display: 'default' }); // iOS
  });

  it('opens the time picker when the time is pressed', async () => {
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={jest.fn()} />);
    await fireEvent.press(screen.getByText('09:30 AM'));
    expect(mockPickerProps).toMatchObject({ mode: 'time' });
  });

  it('uses the calendar and the clock styles on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={jest.fn()} />);
    await fireEvent.press(screen.getByText('3/15/2026'));
    expect(mockPickerProps.display).toBe('calendar');
    await act(async () => mockPickerProps.onValueChange({}, undefined)); // close it
    await fireEvent.press(screen.getByText('09:30 AM'));
    expect(mockPickerProps.display).toBe('clock');
  });

  it('a picked date replaces the day but keeps the time, and closes the picker', async () => {
    const onChange = jest.fn();
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={onChange} />);
    await fireEvent.press(screen.getByText('3/15/2026'));
    await act(async () => mockPickerProps.onValueChange({}, new Date(2027, 11, 1, 0, 0, 0)));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(new Date(2027, 11, 1, 9, 30, 45));
    expect(mockPickerProps.value).toBe(value); // props untouched; and the picker is gone:
    expect(JSON.stringify(screen.toJSON())).not.toContain('picker');
  });

  it('a picked time replaces hours and minutes, zeroes the seconds, and keeps the day', async () => {
    const onChange = jest.fn();
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={onChange} />);
    await fireEvent.press(screen.getByText('09:30 AM'));
    await act(async () => mockPickerProps.onValueChange({}, new Date(2000, 0, 1, 23, 59, 12)));
    expect(onChange.mock.calls[0][0]).toEqual(new Date(2026, 2, 15, 23, 59, 0));
  });

  it('cancelling the picker changes nothing', async () => {
    const onChange = jest.fn();
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={onChange} />);
    await fireEvent.press(screen.getByText('3/15/2026'));
    await act(async () => mockPickerProps.onValueChange({}, undefined));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not change the value it was given', async () => {
    const original = new Date(value);
    await renderWithTheme(<TransactionDateTimeField value={value} onChange={jest.fn()} />);
    await fireEvent.press(screen.getByText('3/15/2026'));
    await act(async () => mockPickerProps.onValueChange({}, new Date(2030, 0, 1)));
    expect(value).toEqual(original);
  });
});
