/** Single source for all wizard copy in Friendly-Crafty tone. */

export const STEP_COPY = {
  basics: {
    icon: 'account-outline',
    title: "Let's start with the basics",
    subtitle: '30 seconds. We use this to reach you.',
    phoneHelper: 'We only text you when something matters — interview, decisions, build week.',
    birthdayHelper: 'Tap to pick it — so we can give you a birthday shout-out!',
    cityHelper: 'Optional. Helps us coordinate rides + know where the camp is coming from.',
    emailHelper: "Tied to your sign-in. Can't be changed here.",
  },
  story: {
    icon: 'pencil-outline',
    title: 'Tell us your story',
    subtitle: 'Why do you want to be part of Waffles & House?',
    essayHelper: "No pressure — first thought, best thought. We're looking for fit, not poetry.",
  },
  background: {
    icon: 'compass-outline',
    title: "How'd you find us?",
    subtitle: "Two quick questions about where you're coming from.",
  },
  camp: {
    icon: 'tent',
    title: "Where you'll lay your head",
    subtitle: 'Shelter and ticket — we coordinate logistics around these.',
    matesHelper: "Who you're sharing with, if anyone. Optional.",
  },
  contribute: {
    icon: 'hammer',
    title: 'How will you pitch in?',
    subtitle: 'Camps are built and broken down by hand. Most members help with one.',
    buildSkillsHelper: "Pick any that fit. We're flexible — you'll be on a crew either way.",
    strikeSkillsHelper: 'Same here — pick any that fit.',
  },
  review: {
    icon: 'check-circle-outline',
    title: 'Look good?',
    subtitle: 'A quick check before you send it off.',
    submit: 'Send it ✨',
    editLink: '← Edit any answer',
  },
} as const;

export const DISABLED_REASONS = {
  essayTooShort: (chars: number) =>
    `Continue once you've added at least 50 characters. You're at ${chars}.`,
  pickAtLeastOne: 'Pick at least one option to keep going.',
  phoneInvalid: 'Phone needs to look like a phone number.',
  nameRequired: 'We need your name to continue.',
  pickShelterAndTicket: 'Pick your shelter type and ticket status to continue.',
  pickBuildDateAndSkill: 'Pick a build arrival date and at least one skill.',
  pickStrikeDateAndSkill: 'Pick a strike departure date and at least one skill.',
  agreePrinciples: 'Agree to the 10 Principles to send.',
} as const;

export const PROGRESS_LABELS = {
  total: 6,
  timeEstimate: '~5 min total',
  almostDone: "You're almost done",
} as const;

export const HEADER_MENU = {
  saveAndExit: 'Save and finish later',
  signOut: 'Sign out',
  deleteDraft: 'Delete draft',
  deleteDraftConfirm: "Delete your draft? This can't be undone.",
} as const;

export const AUTOSAVE_LABELS = {
  idle: '',
  saving: 'Saving...',
  saved: 'Draft saved',
  error: 'Save failed — tap to retry',
} as const;

export const SUBMIT_FAILED_MSG = "Couldn't send your application. Tap to try again.";
export const SAVE_FAILED_MSG = "Couldn't save your changes.";
