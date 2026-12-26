import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useTheme } from '../../providers/ThemeProvider';
import { shadows, useSharedStyles } from '../../theme/styles';

interface NoteSuggestionsProps {
  suggestions: string[];
  onSelect: (note: string) => void;
  /** Where to put it: `top`, `left` and `right` inside the parent. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Dropdown with earlier notes. It floats over the content below the field instead of pushing it down.
 * The parent must be large enough to contain it: Android reports what sticks out of a parent as not
 * visible, which hides it from TalkBack and Maestro. Renders nothing without suggestions.
 */
export const NoteSuggestions: React.FC<NoteSuggestionsProps> = ({ suggestions, onSelect, style }) => {
  const { theme } = useTheme();
  const shared = useSharedStyles();

  if (suggestions.length === 0) {
    return null;
  }

  return (
    <View
      testID="note-suggestions"
      style={[
        styles.dropdown,
        {
          backgroundColor: theme.colors.surfaceContainer,
          borderColor: theme.colors.outlineVariant,
          shadowColor: theme.colors.primary,
        },
        style,
      ]}
    >
      {suggestions.map((note, index) => (
        <TouchableOpacity
          key={note}
          style={[
            styles.option,
            index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.outlineVariant },
          ]}
          onPress={() => onSelect(note)}
          testID={`note-suggestion-${index}`}
          accessibilityRole="button"
          accessibilityLabel={`Use note ${note}`}
        >
          <Text
            numberOfLines={1}
            style={[shared.text.labelMd, { color: theme.colors.onSurface ?? theme.colors.onSurfaceVariant }]}
          >
            {note}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  dropdown: {
    position: 'absolute',
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 14,
    ...shadows.elevated,
  },
  option: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
});
