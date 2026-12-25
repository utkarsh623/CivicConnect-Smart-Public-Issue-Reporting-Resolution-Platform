import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../locales/en.json';
import hi from '../locales/hi.json';

const LANGUAGE_STORAGE_KEY = 'civicconnect.lang';

function getInitialLanguage(): 'en' | 'hi' {
  if (typeof window === 'undefined') {
    return 'en';
  }
  try {
    return window.localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function setAppLanguage(lang: 'en' | 'hi'): Promise<unknown> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // Keep the selected language for this session when storage is blocked.
    }
    document.documentElement.lang = lang;
  }
  return i18n.changeLanguage(lang);
}

if (!i18n.isInitialized) {
  const language = getInitialLanguage();
  if (typeof document !== 'undefined') document.documentElement.lang = language;
  void i18n.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      hi: { translation: hi },
    },
    lng: language,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });
}

export { i18n };
