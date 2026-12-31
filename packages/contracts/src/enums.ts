export const EVENT_CATEGORIES = [
  'CORPORATE',
  'CONCERT',
  'WEDDING',
  'EDUCATION',
  'SPORTS',
  'EXHIBITION',
  'COMMUNITY',
  'OTHER',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_VISIBILITIES = ['PRIVATE', 'PUBLIC', 'INVITATION_ONLY', 'PASSWORD'] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export const EVENT_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'SALES_OPEN',
  'SOLD_OUT',
  'POSTPONED',
  'CANCELLED',
  'COMPLETED',
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const MEMBERSHIP_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'PROMOTER'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

export const PLATFORM_ROLES = ['NONE', 'SUPPORT', 'SUPER_ADMIN'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const CUSTOM_FIELD_TYPES = [
  'TEXT',
  'TEXTAREA',
  'EMAIL',
  'PHONE',
  'NUMBER',
  'DATE',
  'SELECT',
  'MULTISELECT',
  'CHECKBOX',
  'COUNTRY',
] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const DUPLICATE_RULES = ['EMAIL', 'MOBILE', 'EMAIL_OR_MOBILE', 'NONE'] as const;
export type DuplicateRule = (typeof DUPLICATE_RULES)[number];

export const VERIFICATION_STATUSES = ['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const LABELS = {
  category: {
    CORPORATE: 'Corporate',
    CONCERT: 'Concert',
    WEDDING: 'Wedding',
    EDUCATION: 'Education',
    SPORTS: 'Sports',
    EXHIBITION: 'Exhibition',
    COMMUNITY: 'Community',
    OTHER: 'Other',
  } satisfies Record<EventCategory, string>,
  visibility: {
    PRIVATE: 'Private',
    PUBLIC: 'Public',
    INVITATION_ONLY: 'Invitation only',
    PASSWORD: 'Password protected',
  } satisfies Record<EventVisibility, string>,
  status: {
    DRAFT: 'Draft',
    PUBLISHED: 'Published',
    SALES_OPEN: 'Registration open',
    SOLD_OUT: 'Sold out',
    POSTPONED: 'Postponed',
    CANCELLED: 'Cancelled',
    COMPLETED: 'Completed',
  } satisfies Record<EventStatus, string>,
  role: {
    OWNER: 'Owner',
    ADMIN: 'Administrator',
    MANAGER: 'Event manager',
    PROMOTER: 'Promoter',
  } satisfies Record<MembershipRole, string>,
  fieldType: {
    TEXT: 'Short text',
    TEXTAREA: 'Long text',
    EMAIL: 'Email',
    PHONE: 'Phone',
    NUMBER: 'Number',
    DATE: 'Date',
    SELECT: 'Single choice',
    MULTISELECT: 'Multiple choice',
    CHECKBOX: 'Checkbox',
    COUNTRY: 'Country',
  } satisfies Record<CustomFieldType, string>,
  duplicateRule: {
    EMAIL: 'One registration per email',
    MOBILE: 'One registration per mobile number',
    EMAIL_OR_MOBILE: 'One registration per email or mobile',
    NONE: 'Allow duplicates',
  } satisfies Record<DuplicateRule, string>,
};

/**
 * Allowed event status transitions. Postponed events can be re-opened,
 * cancelled and completed events are final.
 */
export const STATUS_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  DRAFT: ['PUBLISHED', 'SALES_OPEN', 'CANCELLED'],
  PUBLISHED: ['SALES_OPEN', 'POSTPONED', 'CANCELLED', 'COMPLETED', 'DRAFT'],
  SALES_OPEN: ['PUBLISHED', 'SOLD_OUT', 'POSTPONED', 'CANCELLED', 'COMPLETED'],
  SOLD_OUT: ['SALES_OPEN', 'POSTPONED', 'CANCELLED', 'COMPLETED'],
  POSTPONED: ['PUBLISHED', 'SALES_OPEN', 'CANCELLED'],
  CANCELLED: [],
  COMPLETED: [],
};

export function canTransition(from: EventStatus, to: EventStatus): boolean {
  return STATUS_TRANSITIONS[from].includes(to);
}

/** Statuses in which an event page is visible to the public. */
export const PUBLIC_STATUSES: EventStatus[] = [
  'PUBLISHED',
  'SALES_OPEN',
  'SOLD_OUT',
  'POSTPONED',
  'CANCELLED',
  'COMPLETED',
];
