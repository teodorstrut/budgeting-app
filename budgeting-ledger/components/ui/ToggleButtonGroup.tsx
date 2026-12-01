import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface ToggleOption<T extends string> {
  label: string;
  value: T;
}

interface ToggleButtonGroupProps<T extends string> {
  options: ToggleOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
  activeColor: string;
  activeTextColor: string;
  inactiveTextColor: string;
  borderColor: string;
  /** Each button gets the test id `${testIDPrefix}-${value}`. */
  testIDPrefix?: string;
}

export function ToggleButtonGroup<T extends string>({
  options,
  selected,
  onSelect,
  activeColor,
  activeTextColor,
  inactiveTextColor,
  borderColor,
  testIDPrefix = 'toggle',
}: ToggleButtonGroupProps<T>) {
  return (
    <View style={styles.row}>
      {options.map((option) => (
        <TouchableOpacity
          key={option.value}
          style={[
            styles.button,
            {
              borderColor,
              backgroundColor: selected === option.value ? activeColor : 'transparent',
            },
          ]}
          onPress={() => onSelect(option.value)}
          activeOpacity={0.85}
          testID={`${testIDPrefix}-${option.value}`}
          accessibilityState={{ selected: selected === option.value }}
        >
          <Text
            style={[
              styles.buttonText,
              { color: selected === option.value ? activeTextColor : inactiveTextColor },
            ]}
          >
            {option.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  button: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
