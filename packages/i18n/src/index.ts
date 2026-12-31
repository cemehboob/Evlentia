export type Locale = 'en' | 'ar' | 'fr' | 'es' | 'ur' | 'hi';

export interface LocaleOption {
  code: Locale;
  label: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'en', label: 'English', nativeName: 'English', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeName: 'العربية', dir: 'rtl' },
  { code: 'fr', label: 'French', nativeName: 'Français', dir: 'ltr' },
  { code: 'es', label: 'Spanish', nativeName: 'Español', dir: 'ltr' },
  { code: 'ur', label: 'Urdu', nativeName: 'اردو', dir: 'rtl' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr' },
] as const;

export const SUPPORTED_LOCALES: readonly Locale[] = LOCALE_OPTIONS.map((l) => l.code);

export interface Dictionary {
  brand: { name: string; tagline: string };
  nav: {
    explore: string;
    findTicket: string;
    myPasses: string;
    profile: string;
    signIn: string;
    signOut: string;
    createAccount: string;
    organizerPortal: string;
  };
  pass: {
    digitalPass: string;
    verifyOwnership: string;
    downloadQr: string;
    downloadReceipt: string;
    requestRefund: string;
    print: string;
    totalDue: string;
    free: string;
  };
  checkout: {
    promoCode: string;
    apply: string;
    discount: string;
    holdCountdown: string;
    usdEquivalent: string;
  };
}

export const dictionaries: Record<Locale, Dictionary> = {
  en: {
    brand: { name: 'Evlentia', tagline: 'One Platform. Every Event.' },
    nav: {
      explore: 'Explore events',
      findTicket: 'Find my ticket',
      myPasses: 'My passes',
      profile: 'Profile',
      signIn: 'Sign in',
      signOut: 'Sign out',
      createAccount: 'Create account',
      organizerPortal: 'Open Organizer Portal',
    },
    pass: {
      digitalPass: 'Evlentia Digital Pass',
      verifyOwnership: 'Verify your pass ownership',
      downloadQr: 'Download QR PNG',
      downloadReceipt: 'Download PDF Receipt',
      requestRefund: 'Request Refund / Cancel',
      print: 'Print',
      totalDue: 'Total due',
      free: 'Free',
    },
    checkout: {
      promoCode: 'Promo / discount code',
      apply: 'Apply',
      discount: 'Discount',
      holdCountdown: 'Seats held for',
      usdEquivalent: 'USD equivalent',
    },
  },
  ar: {
    brand: { name: 'إيفلنتيا', tagline: 'منصة واحدة. لكل فعالية.' },
    nav: {
      explore: 'استكشاف الفعاليات',
      findTicket: 'البحث عن تذكرتي',
      myPasses: 'تذاكري',
      profile: 'الملف الشخصي',
      signIn: 'تسجيل الدخول',
      signOut: 'تسجيل الخروج',
      createAccount: 'إنشاء حساب',
      organizerPortal: 'بوابة المنظمين',
    },
    pass: {
      digitalPass: 'تذكرة إيفلنتيا الرقمية',
      verifyOwnership: 'التحقق من ملكية التذكرة',
      downloadQr: 'تحميل رمز QR',
      downloadReceipt: 'تحميل الإيصال PDF',
      requestRefund: 'طلب استرداد / إلغاء',
      print: 'طباعة',
      totalDue: 'الإجمالي المستحق',
      free: 'مجاني',
    },
    checkout: {
      promoCode: 'رمز الخصم',
      apply: 'تطبيق',
      discount: 'الخصم',
      holdCountdown: 'حجز المقاعد لمدة',
      usdEquivalent: 'المعادل بالدولار الأمريكي',
    },
  },
  fr: {
    brand: { name: 'Evlentia', tagline: 'Une plateforme. Chaque événement.' },
    nav: {
      explore: 'Explorer',
      findTicket: 'Trouver mon billet',
      myPasses: 'Mes billets',
      profile: 'Profil',
      signIn: 'Connexion',
      signOut: 'Déconnexion',
      createAccount: 'Créer un compte',
      organizerPortal: 'Portail Organisateur',
    },
    pass: {
      digitalPass: 'Billet numérique Evlentia',
      verifyOwnership: 'Vérifiez votre billet',
      downloadQr: 'Télécharger QR PNG',
      downloadReceipt: 'Télécharger le reçu PDF',
      requestRefund: 'Demander un remboursement',
      print: 'Imprimer',
      totalDue: 'Total à payer',
      free: 'Gratuit',
    },
    checkout: {
      promoCode: 'Code promo',
      apply: 'Appliquer',
      discount: 'Réduction',
      holdCountdown: 'Places réservées pendant',
      usdEquivalent: 'Équivalent USD',
    },
  },
  es: {
    brand: { name: 'Evlentia', tagline: 'Una plataforma. Cada evento.' },
    nav: {
      explore: 'Explorar eventos',
      findTicket: 'Buscar mi entrada',
      myPasses: 'Mis entradas',
      profile: 'Perfil',
      signIn: 'Iniciar sesión',
      signOut: 'Cerrar sesión',
      createAccount: 'Crear cuenta',
      organizerPortal: 'Portal de Organizadores',
    },
    pass: {
      digitalPass: 'Pase digital Evlentia',
      verifyOwnership: 'Verifica tu entrada',
      downloadQr: 'Descargar QR PNG',
      downloadReceipt: 'Descargar recibo PDF',
      requestRefund: 'Solicitar reembolso',
      print: 'Imprimir',
      totalDue: 'Total a pagar',
      free: 'Gratis',
    },
    checkout: {
      promoCode: 'Código promocional',
      apply: 'Aplicar',
      discount: 'Descuento',
      holdCountdown: 'Asientos reservados por',
      usdEquivalent: 'Equivalente USD',
    },
  },
  ur: {
    brand: { name: 'ایولینٹیا', tagline: 'ایک پلیٹ فارم۔ ہر ایونٹ۔' },
    nav: {
      explore: 'ایونٹس دیکھیں',
      findTicket: 'اپنا ٹکٹ تلاش کریں',
      myPasses: 'میرے ٹکٹس',
      profile: 'پروفائل',
      signIn: 'لاگ ان',
      signOut: 'لاگ آؤٹ',
      createAccount: 'اکاؤنٹ بنائیں',
      organizerPortal: 'آرگنائزر پورٹل',
    },
    pass: {
      digitalPass: 'ایولینٹیا ڈیجیٹل پاس',
      verifyOwnership: 'ٹکٹ کی تصدیق کریں',
      downloadQr: 'کیو آر ڈاؤن لوڈ کریں',
      downloadReceipt: 'رسید PDF ڈاؤن لوڈ کریں',
      requestRefund: 'ریفنڈ / منسوخی کی درخواست',
      print: 'پرنٹ',
      totalDue: 'کل رقم',
      free: 'مفت',
    },
    checkout: {
      promoCode: 'ڈسکاؤنٹ کوڈ',
      apply: 'لاگو کریں',
      discount: 'رعایت',
      holdCountdown: 'سیٹیں محفوظ ہیں',
      usdEquivalent: 'امریکی ڈالر کے مساوی',
    },
  },
  hi: {
    brand: { name: 'Evlentia', tagline: 'एक प्लेटफ़ॉर्म। हर इवेंट।' },
    nav: {
      explore: 'इवेंट्स देखें',
      findTicket: 'मेरा टिकट खोजें',
      myPasses: 'मेरे पास',
      profile: 'प्रोफ़ाइल',
      signIn: 'साइन इन',
      signOut: 'साइन आउट',
      createAccount: 'खाता बनाएं',
      organizerPortal: 'ऑर्गनाइज़र पोर्टल',
    },
    pass: {
      digitalPass: 'Evlentia डिजिटल पास',
      verifyOwnership: 'अपने पास की पुष्टि करें',
      downloadQr: 'QR PNG डाउनलोड करें',
      downloadReceipt: 'PDF रसीद डाउनलोड करें',
      requestRefund: 'रिफंड / रद्द करने का अनुरोध',
      print: 'प्रिंट',
      totalDue: 'कुल देय राशि',
      free: 'निःशुल्क',
    },
    checkout: {
      promoCode: 'प्रोमो कोड',
      apply: 'लागू करें',
      discount: 'छूट',
      holdCountdown: 'सीटें आरक्षित हैं',
      usdEquivalent: 'USD समतुल्य',
    },
  },
};

export function isRtl(locale: Locale): boolean {
  return locale === 'ar' || locale === 'ur';
}

export function getDirection(locale: Locale): 'ltr' | 'rtl' {
  return isRtl(locale) ? 'rtl' : 'ltr';
}

export function normalizeLocale(input?: string | null): Locale {
  const lower = (input ?? '').trim().toLowerCase().slice(0, 2);
  if (lower === 'ar' || lower === 'fr' || lower === 'es' || lower === 'ur' || lower === 'hi') {
    return lower;
  }
  return 'en';
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale] ?? dictionaries.en;
}
