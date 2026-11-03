import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { translations, type Language, type Translation } from './translations';

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translation;
  formatDate: (isoDate: string) => string;
  formatRiel: (amount: number) => string;
  /** Formats an amount in its transaction currency (KHR as riel, others as "1,234.50 USD"). */
  formatAmount: (amount: number, currency: string) => string;
};

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const formatRiel = (amount: number) => `${groupThousands(amount.toString())} ៛`;

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>('en');

  const value = useMemo<LanguageContextValue>(() => {
    const t = translations[language];
    return {
      language,
      setLanguage,
      t,
      // Format manually: Hermes Intl support for Khmer is inconsistent across devices.
      formatDate: (isoDate) => {
        const [year, month, day] = isoDate.split('-').map(Number);
        return `${day} ${t.months[month - 1]} ${year}`;
      },
      formatRiel,
      formatAmount: (amount, currency) => {
        if (!currency || currency === 'KHR') return formatRiel(amount);
        const [whole, cents] = amount.toFixed(2).split('.');
        return `${groupThousands(whole)}.${cents} ${currency}`;
      },
    };
  }, [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
}
