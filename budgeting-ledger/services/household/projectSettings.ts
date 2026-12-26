/** What the app needs to reach a household's Firebase project. None of it is secret: every invite carries it. */
export interface ProjectSettings {
  projectId: string;
  apiKey: string;
  appId: string;
}

const RULES: Record<keyof ProjectSettings, RegExp> = {
  projectId: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
  apiKey: /^[A-Za-z0-9_-]{30,60}$/,
  appId: /^\d+:\d+:(web|android|ios):[0-9a-f]+$/,
};
const FIELDS = Object.keys(RULES) as (keyof ProjectSettings)[];

/** The names of the fields that are missing or cannot be right. */
export const wrongFields = (settings: Partial<ProjectSettings>): (keyof ProjectSettings)[] =>
  FIELDS.filter((field) => !RULES[field].test(settings[field] ?? ''));

/**
 * Finds the values in whatever was copied from the Firebase website: the whole script, only the block, or
 * JSON. The quotes may be missing, or be the curly ones that some keyboards and messengers make of them.
 */
export const parseProjectSettings = (text: string): Partial<ProjectSettings> => {
  const found: Partial<ProjectSettings> = {};
  for (const field of FIELDS) {
    const value = text.match(new RegExp(`(?<![A-Za-z])${field}["'“”‘’]?\\s*[:=]\\s*["'“”‘’]?([^\\s"'“”‘’,;}]+)`))?.[1];
    if (value) found[field] = value;
  }
  return found;
};
