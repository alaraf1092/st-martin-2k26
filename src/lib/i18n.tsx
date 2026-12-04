import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { safeLocal, setLocal } from './utils';

export type Lang = 'en' | 'bn';

const bn: Record<string, string> = {
  Home: 'হোম', Members: 'সদস্য', Add: 'যোগ', Activity: 'কার্যকলাপ', More: 'আরও',
  'Adventure begins in…': 'অভিযান শুরু হতে বাকি…', 'We are making memories!': 'আমরা স্মৃতি তৈরি করছি!',
  'The journey ends. The memories stay.': 'যাত্রা শেষ, স্মৃতি থেকে যায়।',
  Days: 'দিন', Hours: 'ঘণ্টা', Minutes: 'মিনিট', Seconds: 'সেকেন্ড',
  'Group fund': 'গ্রুপ ফান্ড', 'Available now': 'এখন আছে', Collected: 'সংগৃহীত', Spent: 'খরচ', Budget: 'বাজেট',
  'Pending verification': 'যাচাইয়ের অপেক্ষায়', Outstanding: 'বাকি', 'Average per person': 'জনপ্রতি গড়',
  'Add payment': 'পেমেন্ট যোগ করুন', 'Add expense': 'খরচ যোগ করুন', 'My balance': 'আমার ব্যালেন্স',
  'You will receive': 'আপনি পাবেন', 'You owe': 'আপনার দেনা', 'All square': 'হিসাব মিলে গেছে',
  'Sign in': 'সাইন ইন', 'Sign out': 'সাইন আউট', Settings: 'সেটিংস', Language: 'ভাষা', Theme: 'থিম',
  Itinerary: 'ভ্রমণসূচি', Checklist: 'চেকলিস্ট', Documents: 'ডকুমেন্ট', Polls: 'ভোট', Announcements: 'ঘোষণা',
  'Memory wall': 'স্মৃতির দেয়াল', Receipts: 'রসিদ', Reports: 'রিপোর্ট', 'Budget planner': 'বাজেট পরিকল্পনা',
  Settlement: 'হিসাব নিষ্পত্তি', Admin: 'অ্যাডমিন', Approvals: 'অনুমোদন', 'Recent activity': 'সাম্প্রতিক কার্যকলাপ',
  Save: 'সংরক্ষণ', Cancel: 'বাতিল', Confirm: 'নিশ্চিত করুন', Reject: 'প্রত্যাখ্যান', Amount: 'পরিমাণ',
  Method: 'মাধ্যম', 'Transaction ID': 'ট্রানজ্যাকশন আইডি', Notes: 'নোট', Member: 'সদস্য', Date: 'তারিখ',
  Offline: 'অফলাইন', 'Back online': 'আবার অনলাইনে', 'Today': 'আজ', Upcoming: 'আসন্ন', Completed: 'সম্পন্ন',
  'Payment history': 'পেমেন্টের ইতিহাস', 'My dashboard': 'আমার ড্যাশবোর্ড', Notifications: 'নোটিফিকেশন',
};

interface I18n { lang: Lang; setLang: (l: Lang) => void; t: (s: string) => string; locale: string }
const Ctx = createContext<I18n>({ lang: 'en', setLang: () => {}, t: (s) => s, locale: 'en-GB' });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => safeLocal<Lang>('stm-lang', 'en'));
  const value = useMemo<I18n>(() => ({
    lang,
    setLang: (l) => { setLangState(l); setLocal('stm-lang', l); document.documentElement.lang = l; },
    t: (s) => (lang === 'bn' ? bn[s] ?? s : s),
    locale: lang === 'bn' ? 'bn-BD' : 'en-GB',
  }), [lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);
