import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { encode } from 'uqr';

const QUIET_ZONE = 4;

/** Dark on white in both themes, with the empty border that scanners need. */
export const QrCode: React.FC<{ value: string; size: number; label: string }> = ({ value, size, label }) => {
  const { cells, squares } = useMemo(() => {
    const { data, size: count } = encode(value, { ecc: 'M', border: QUIET_ZONE });
    const dark = data.flatMap((row, y) => row.flatMap((filled, x) => (filled ? [`M${x} ${y}h1v1h-1z`] : [])));
    return { cells: dark.join(''), squares: count };
  }, [value]);
  return (
    <View style={styles.box} accessible accessibilityRole="image" accessibilityLabel={label} testID="qr-code">
      <Svg width={size} height={size} viewBox={`0 0 ${squares} ${squares}`}>
        <Path d={cells} fill="#000000" />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { backgroundColor: '#ffffff', borderRadius: 12, overflow: 'hidden', alignSelf: 'center' },
});
