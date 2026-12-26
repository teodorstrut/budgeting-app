import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { encode } from 'uqr';
import { QrCode } from '@/components/household/QrCode';

it('draws every dark square of the code, and nothing else', async () => {
  const value = `https://example.com/${'x'.repeat(220)}`;
  await render(<QrCode value={value} size={240} label="Invite code" />);
  expect(screen.getByLabelText('Invite code')).toBeTruthy();
  const drawn = JSON.stringify(screen.toJSON()).match(/M\d+ \d+h1v1h-1z/g)!;
  const { data, size } = encode(value, { ecc: 'M', border: 4 });
  const expected = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])));
  expect(drawn).toEqual(expected);
  expect(size).toBeLessThan(90);
});
