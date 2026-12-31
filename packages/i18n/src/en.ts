export const en = {
  brand: {
    name: 'Evlentia',
    tagline: 'One Platform. Every Event.',
  },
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
    print: 'Print',
    totalDue: 'Total due',
    free: 'Free',
  },
  status: {
    DRAFT: 'Draft',
    PUBLISHED: 'Published',
    SALES_OPEN: 'Registration open',
    SOLD_OUT: 'Sold out',
    POSTPONED: 'Postponed',
    CANCELLED: 'Cancelled',
    COMPLETED: 'Completed',
  },
} as const;

export type TranslationDictionary = typeof en;
