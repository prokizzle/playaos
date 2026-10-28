export interface LabeledOption {
  value: string;
  label: string;
}

export const HOW_HEARD_OPTIONS: LabeledOption[] = [
  { value: 'friend', label: 'Friend or camp member' },
  { value: 'social_media', label: 'Social media' },
  { value: 'burning_man_forums', label: 'Burning Man forums' },
  { value: 'other_event', label: 'Another event' },
  { value: 'other', label: 'Other' },
];

export const SHELTER_TYPE_OPTIONS: LabeledOption[] = [
  { value: 'joining_rv', label: 'Joining an RV' },
  { value: 'bringing_rv', label: 'Bringing my own RV' },
  { value: 'shiftpod_tent', label: 'Shiftpod / tent' },
  { value: 'car', label: 'Car' },
  { value: 'truck', label: 'Truck' },
  { value: 'van', label: 'Van' },
];

export const TICKET_STATUS_OPTIONS: LabeledOption[] = [
  { value: 'have_ticket', label: 'I have a ticket' },
  { value: 'looking', label: 'Still looking' },
];

const CURRENT_YEAR = new Date().getFullYear();
export const BUILD_WEEK_START = `${CURRENT_YEAR}-08-24`; // Monday before gates
export const BUILD_WEEK_END = `${CURRENT_YEAR}-08-29`; // Saturday, day before gates open
export const STRIKE_START = `${CURRENT_YEAR}-09-07`; // Monday after exodus
export const STRIKE_END = `${CURRENT_YEAR}-09-11`; // Thursday

function generateDateOptions(startDate: string, endDate: string): LabeledOption[] {
  const options: LabeledOption[] = [];
  const current = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  while (current <= end) {
    const iso = current.toISOString().split('T')[0];
    const label = current.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    options.push({ value: iso, label });
    current.setDate(current.getDate() + 1);
  }
  return options;
}

export const BUILD_ARRIVAL_OPTIONS = generateDateOptions(BUILD_WEEK_START, BUILD_WEEK_END);
export const STRIKE_DEPARTURE_OPTIONS = generateDateOptions(STRIKE_START, STRIKE_END);

export const BUILD_SKILLS = [
  'Carpentry',
  'Electrical',
  'Plumbing',
  'Painting',
  'Welding',
  'Cooking',
  'Heavy Lifting',
  'Driving',
  'Organization',
  'First Aid',
  'Sound/DJ',
  'Lighting',
];

export const STRIKE_SKILLS = [
  'Packing',
  'Heavy Lifting',
  'Driving',
  'Cleaning',
  'Sorting',
  'Loading Trucks',
  'Trash/MOOP',
  'Organization',
  'Inventory',
];

export interface ApplicationData {
  id: string;
  status?: string;
  draftStep?: number;
  submittedAt?: string;
  year: number;
  birthday?: string;
  howHeard?: string;
  burningManBefore?: string;
  shelterType?: string;
  shelterMates?: string;
  ticketStatus?: string;
  buildAvailable?: boolean;
  buildArrival?: string;
  buildSkills?: string;
  strikeAvailable?: boolean;
  strikeDeparture?: string;
  strikeHelp?: string;
  aboutYourself?: string;
  agreesToPrinciples?: boolean;
  interviewScheduledAt?: string;
  interviewedAt?: string;
  decision?: string;
  rejectionReason?: string;
}

export interface ApplicationDraftRequest {
  draftStep: number;
  firstName?: string;
  lastName?: string;
  phone?: string;
  birthday?: string | null;
  homeCity?: string;
  referralCode?: string | null;
  howHeard?: string;
  burningManBefore?: string;
  shelterType?: string;
  shelterMates?: string;
  ticketStatus?: string;
  buildAvailable?: boolean;
  buildArrival?: string;
  buildSkills?: string;
  strikeAvailable?: boolean;
  strikeDeparture?: string;
  strikeHelp?: string;
  aboutYourself?: string;
  agreesToPrinciples?: boolean;
}

export interface ApplicationSubmitRequest extends ApplicationDraftRequest {
  firstName: string;
  lastName: string;
  phone: string;
  birthday: string;
  aboutYourself: string;
  agreesToPrinciples: true;
}
