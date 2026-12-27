import { findInviteValues } from '../services/household/invite';

/**
 * Every link that opens the app passes here first. An invite arrives as the web link itself (Android App
 * Links) or as budgetingledger://join from the button on the web page. Both open the join screen.
 */
export const redirectSystemPath = ({ path }: { path: string; initial: boolean }): string => {
  const values = findInviteValues(path);
  if (!values) return path;
  return `/join?${Object.entries(values).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;
};
