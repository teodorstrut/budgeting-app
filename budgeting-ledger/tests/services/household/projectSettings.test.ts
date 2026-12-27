import { parseProjectSettings, wrongFields } from '@/services/household/projectSettings';

const SETTINGS = {
  projectId: 'my-budget-1a2b3', apiKey: `AIza${'x'.repeat(35)}`, appId: '1:123456789012:web:0123456789abcdef012345',
};

const SCRIPT = `
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
const firebaseConfig = {
  apiKey: "${SETTINGS.apiKey}",
  authDomain: "my-budget-1a2b3.firebaseapp.com",
  projectId: "${SETTINGS.projectId}",
  storageBucket: "my-budget-1a2b3.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "${SETTINGS.appId}"
};
const app = initializeApp(firebaseConfig);`;

describe('reading what was copied from the Firebase website', () => {
  it.each([
    ['the whole script', SCRIPT],
    ['JSON', JSON.stringify({ ...SETTINGS, authDomain: 'x' })],
    ['one line, single quotes', `{apiKey:'${SETTINGS.apiKey}',projectId:'${SETTINGS.projectId}',appId:'${SETTINGS.appId}'}`],
    ['curly quotes from a messenger', `apiKey: “${SETTINGS.apiKey}”, projectId: “${SETTINGS.projectId}”, appId: ‘${SETTINGS.appId}’`],
    ['no quotes', `apiKey=${SETTINGS.apiKey}\nprojectId=${SETTINGS.projectId}\nappId=${SETTINGS.appId}`],
  ])('%s', (_, text) => {
    expect(parseProjectSettings(text)).toEqual(SETTINGS);
    expect(wrongFields(parseProjectSettings(text))).toEqual([]);
  });

  it('names what is missing or cannot be right', () => {
    expect(wrongFields(parseProjectSettings('hello'))).toEqual(['projectId', 'apiKey', 'appId']);
    expect(wrongFields({ ...SETTINGS, apiKey: 'short' })).toEqual(['apiKey']);
    expect(wrongFields({ ...SETTINGS, projectId: 'My Budget' })).toEqual(['projectId']);
    expect(wrongFields({ ...SETTINGS, projectId: 'x/../y' })).toEqual(['projectId']);
    expect(wrongFields({ ...SETTINGS, appId: '1:2:web:xyz' })).toEqual(['appId']);
  });

  it('does not take one field for another', () => {
    expect(parseProjectSettings('myappId: "1:2:web:aa"')).toEqual({});
  });
});
