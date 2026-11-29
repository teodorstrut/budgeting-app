import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BottomSheetModal } from './BottomSheetModal';
import { FontAwesome } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../providers/ThemeProvider';
import { formatAmountForCalculator } from '../../utils/formatting';

// The tape shows the same symbols as the keys.
const OPERATOR_SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' } as const;

interface CalculatorKeypadProps {
  visible: boolean;
  initialValue: string;
  onConfirm: (value: string) => void;
  onDismiss: () => void;
  onHeightChange?: (height: number) => void;
}

export const CalculatorKeypad: React.FC<CalculatorKeypadProps> = ({
  visible,
  initialValue,
  onConfirm,
  onDismiss,
  onHeightChange,
}) => {
  const { theme } = useTheme();
  const onSurface = theme.colors.onSurface ?? theme.colors.onSurfaceVariant;

  // Current number being typed
  const [input, setInput] = useState(initialValue || '');
  // Secondary tape line showing accumulated expression (e.g. "250 +")
  const [tape, setTape] = useState('');
  // Accumulated running value from previous steps
  const [runningVal, setRunningVal] = useState<number | null>(null);
  const [pendingOp, setPendingOp] = useState<'+' | '-' | '*' | '/' | null>(null);
  // Resets input on the very first digit/dot key after the calculator opens
  const isFirstInputRef = useRef(true);

  // Resets the calculator's editing state each time it reopens. The sheet stays
  // mounted while hidden (to animate closed), so this can't be modeled as a
  // lazy useState initializer or a `key`-driven remount.
  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInput(initialValue || '');
      setTape('');
      setRunningVal(null);
      setPendingOp(null);
      isFirstInputRef.current = true;
    }
  }, [visible, initialValue]);

  const haptic = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  // Division by zero leaves the running value unchanged rather than producing
  // Infinity/NaN, which would otherwise leak into a confirmed amount.
  const applyOp = (a: number, b: number, op: '+' | '-' | '*' | '/'): number => {
    switch (op) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '/':
        return b === 0 ? a : a / b;
    }
  };

  const handleKey = (key: string) => {
    haptic();

    if (key === 'backspace') {
      isFirstInputRef.current = false;
      setInput((prev) => prev.slice(0, -1));
      return;
    }

    if (key === 'done') {
      let result: number;
      if (runningVal !== null && pendingOp !== null && input !== '') {
        result = applyOp(runningVal, parseFloat(input), pendingOp);
      } else if (runningVal !== null) {
        result = runningVal;
      } else {
        result = parseFloat(input) || 0;
      }
      onConfirm(formatAmountForCalculator(result));
      return;
    }

    if (key === '+' || key === '-' || key === '*' || key === '/') {
      // No new input typed yet — just swap the pending operator
      if (input === '' && pendingOp !== null) {
        setPendingOp(key);
        setTape((prev) => prev.trimEnd().slice(0, -1) + OPERATOR_SYMBOL[key]);
        return;
      }

      const inputVal = input !== '' ? parseFloat(input) : 0;
      isFirstInputRef.current = false;

      if (runningVal === null) {
        // First operator press
        setRunningVal(inputVal);
        setPendingOp(key);
        setTape(`${formatAmountForCalculator(inputVal)} ${OPERATOR_SYMBOL[key]}`);
        setInput('');
      } else {
        // Subsequent operator press — evaluate previous step, show result in tape
        const newVal = applyOp(runningVal, inputVal, pendingOp!);
        setRunningVal(newVal);
        setPendingOp(key);
        setTape(`${formatAmountForCalculator(newVal)} ${OPERATOR_SYMBOL[key]}`);
        setInput('');
      }
      return;
    }

    // Digit or dot
    if (key === '.') {
      if (input.includes('.')) return;
    }

    if (isFirstInputRef.current) {
      isFirstInputRef.current = false;
      setInput(key);
      return;
    }

    if (input.length >= 14) return;
    setInput((prev) => prev + key);
  };

  const keyStyle = (flex = 1) => [
    styles.key,
    { backgroundColor: theme.colors.surfaceContainerHigh, flex },
  ];

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onDismiss}
      sheetStyle={styles.sheet}
      onHeightChange={onHeightChange}
      minBottomInset={32}
    >
        {/* Tape: accumulated expression above the main number */}
        <Text
          style={[styles.tapeValue, { color: theme.colors.onSurfaceVariant }]} testID="calculator-tape"
          numberOfLines={1}
        >
          {tape}
        </Text>

        {/* Main display */}
        <Text
          style={[styles.displayValue, { color: onSurface }]} testID="calculator-display"
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {input || '0'}
        </Text>

        {/* Grid */}
        <View style={styles.grid}>
          {/* Row 1 */}
          <View style={styles.row}>
            {['7', '8', '9'].map((k) => (
              <TouchableOpacity key={k} style={keyStyle()} onPress={() => handleKey(k)} testID={`key-${k}`} activeOpacity={0.7}>
                <Text style={[styles.keyText, { color: theme.colors.onSurfaceVariant }]}>{k}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('/')} testID="key-/" activeOpacity={0.7}>
              <Text style={[styles.operatorText, { color: theme.colors.primary }]}>÷</Text>
            </TouchableOpacity>
          </View>

          {/* Row 2 */}
          <View style={styles.row}>
            {['4', '5', '6'].map((k) => (
              <TouchableOpacity key={k} style={keyStyle()} onPress={() => handleKey(k)} testID={`key-${k}`} activeOpacity={0.7}>
                <Text style={[styles.keyText, { color: theme.colors.onSurfaceVariant }]}>{k}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('*')} testID="key-*" activeOpacity={0.7}>
              <Text style={[styles.operatorText, { color: theme.colors.primary }]}>×</Text>
            </TouchableOpacity>
          </View>

          {/* Row 3 */}
          <View style={styles.row}>
            {['1', '2', '3'].map((k) => (
              <TouchableOpacity key={k} style={keyStyle()} onPress={() => handleKey(k)} testID={`key-${k}`} activeOpacity={0.7}>
                <Text style={[styles.keyText, { color: theme.colors.onSurfaceVariant }]}>{k}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('-')} testID="key--" activeOpacity={0.7}>
              <Text style={[styles.operatorText, { color: theme.colors.primary }]}>−</Text>
            </TouchableOpacity>
          </View>

          {/* Row 4 */}
          <View style={styles.row}>
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('backspace')} testID="key-backspace" accessibilityLabel="Backspace" activeOpacity={0.7}>
              <FontAwesome name="long-arrow-left" size={20} color={theme.colors.onSurfaceVariant} />
            </TouchableOpacity>
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('0')} testID="key-0" activeOpacity={0.7}>
              <Text style={[styles.keyText, { color: theme.colors.onSurfaceVariant }]}>0</Text>
            </TouchableOpacity>
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('.')} testID="key-." activeOpacity={0.7}>
              <Text style={[styles.keyText, { color: theme.colors.onSurfaceVariant }]}>.</Text>
            </TouchableOpacity>
            <TouchableOpacity style={keyStyle()} onPress={() => handleKey('+')} testID="key-+" activeOpacity={0.7}>
              <Text style={[styles.operatorText, { color: theme.colors.primary }]}>+</Text>
            </TouchableOpacity>
          </View>

          {/* Row 5 */}
          <View style={styles.row}>
            <TouchableOpacity
              style={[styles.key, { backgroundColor: theme.colors.primary }]}
              onPress={() => handleKey('done')} testID="key-done"
              activeOpacity={0.85}
            >
              <Text style={[styles.doneText, { color: theme.colors.onPrimary }]}>DONE</Text>
            </TouchableOpacity>
          </View>
        </View>
    </BottomSheetModal>
  );
};

const styles = StyleSheet.create({

  sheet: {
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 16,
    paddingTop: 20,
    gap: 12,
  },
  tapeValue: {
    fontSize: 18,
    fontWeight: '400',
    textAlign: 'right',
    paddingHorizontal: 8,
    minHeight: 24,
    opacity: 0.6,
  },
  displayValue: {
    fontSize: 40,
    fontWeight: '700',
    textAlign: 'right',
    paddingHorizontal: 8,
    marginBottom: 4,
    letterSpacing: -1,
  },
  grid: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  key: {
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  keyText: {
    fontSize: 22,
    fontWeight: '700',
  },
  operatorText: {
    fontSize: 26,
    fontWeight: '500',
  },
  doneText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
  },
});
