import type { WaiverCategory, WaiverContent } from "@playa-os/portal-data/waivers/types";

export interface WaiverTemplate {
  slug: string;
  name: string;
  description: string;
  category: WaiverCategory;
  content: WaiverContent;
}

export const WAIVER_TEMPLATES: WaiverTemplate[] = [
  {
    slug: "general-liability",
    name: "General Liability Waiver",
    description:
      "Standard liability waiver covering assumption of risk, release of claims, medical acknowledgment, and property damage.",
    category: "liability",
    content: {
      title: "General Liability Waiver — {{campName}} {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "assumption-of-risk",
          heading: "Assumption of Risk",
          body: `I, the undersigned participant, acknowledge that participation in activities organized by {{campName}} at Burning Man {{eventYear}} involves inherent risks, including but not limited to physical injury, property damage, and exposure to extreme environmental conditions (heat, dust, wind, and cold). I voluntarily assume all such risks, whether known or unknown, foreseeable or unforeseeable.`,
          required: true,
        },
        {
          id: "release-of-claims",
          heading: "Release of Claims",
          body: `In consideration of being permitted to participate in {{campName}} activities, I hereby release, waive, discharge, and covenant not to sue {{campName}}, its organizers, volunteers, agents, and representatives (collectively "Released Parties") from any and all liability, claims, demands, actions, or causes of action arising out of or related to any loss, damage, or injury — including death — that may be sustained by me during or as a result of participation in camp activities at Burning Man {{eventYear}}.`,
          required: true,
        },
        {
          id: "medical-acknowledgment",
          heading: "Medical Acknowledgment",
          body: `I represent that I am in good physical condition and have no medical conditions that would prevent my safe participation in camp activities. I acknowledge that {{campName}} is not responsible for providing medical care, and I agree to be solely responsible for any medical expenses incurred as a result of my participation. I authorize any camp representative to seek emergency medical care on my behalf if I am incapacitated.`,
          required: true,
        },
        {
          id: "property",
          heading: "Property",
          body: `I acknowledge that {{campName}} is not responsible for the loss, theft, or damage to any personal property brought to the event. I agree to take full responsibility for my belongings and to remove all personal property from the camp site by the end of strike.`,
          required: true,
        },
        {
          id: "severability",
          heading: "Severability & Governing Law",
          body: `I have read this waiver carefully and understand its terms. I acknowledge that this agreement is intended to be as broad and inclusive as permitted by applicable law. If any provision of this waiver is found to be unenforceable, the remaining provisions shall continue in full force and effect.`,
          required: true,
        },
      ],
    },
  },
  {
    slug: "photo-media-release",
    name: "Photo & Media Release",
    description:
      "Permission for {{campName}} to use photos, video, and other media featuring the participant in promotional and archival materials.",
    category: "photo_release",
    content: {
      title: "Photo & Media Release — {{campName}} {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "grant-of-rights",
          heading: "Grant of Rights",
          body: `I hereby grant {{campName}} and its authorized representatives the irrevocable, royalty-free right to capture, use, reproduce, edit, and distribute photographs, video recordings, audio recordings, and other media in which I may appear, taken during {{campName}} activities at Burning Man {{eventYear}} and related events.`,
          required: true,
        },
        {
          id: "usage-scope",
          heading: "Permitted Uses",
          body: `Media covered by this release may be used for the following purposes: camp newsletters and internal communications, social media posts on official {{campName}} accounts, website content and galleries, fundraising and sponsorship materials, and archival documentation. Media will not be sold to third parties for commercial purposes without separate written consent.`,
          required: true,
        },
        {
          id: "no-compensation",
          heading: "No Compensation",
          body: `I understand and agree that I will not receive any compensation, financial or otherwise, for the use of media covered by this release. I waive any right to inspect or approve the finished product or the use to which it may be applied, provided such use is consistent with the permitted purposes described above.`,
          required: true,
        },
        {
          id: "opt-out-process",
          heading: "Opt-Out & Removal Requests",
          body: `This release is entirely voluntary. If you prefer not to be photographed or filmed during camp activities, please notify the camp's designated media coordinator at the beginning of the event. While we cannot guarantee the removal of all existing captures, we will make reasonable efforts to honor removal requests for media not yet published. To request removal of a specific published image or video, contact the camp leadership team in writing.`,
          required: false,
        },
      ],
    },
  },
  {
    slug: "culture-contract",
    name: "Culture Contract",
    description:
      "Our community agreement — not a legal document, just a pinky promise about how we show up for each other and the playa.",
    category: "culture_contract",
    content: {
      title: "The {{campName}} Culture Contract — {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "the-vibe",
          heading: "The Vibe",
          body: `Welcome to {{campName}}! This isn't a legal document. No lawyers were harmed in its creation. It's more of a pinky promise — a shared understanding of who we are, how we show up, and what it means to be part of this weird and wonderful family on the playa. Read it. Agree with it. Live it. That's all we ask.`,
          required: true,
        },
        {
          id: "show-up-and-pitch-in",
          heading: "Show Up & Pitch In",
          body: `{{campName}} runs on radical participation. There's no audience here — everyone's in the show. That means helping set up camp, staffing our theme camp hours, taking shifts on whatever weird projects we've dreamed up for {{eventYear}}, and pitching in on strike. If you see something that needs doing, do it (or find someone who can). Don't wait to be asked. We're all in this together, and "someone else will handle it" is not a vibe we rock.`,
          required: true,
        },
        {
          id: "come-prepared",
          heading: "Come Prepared",
          body: `The playa does not care about your plans. Dust happens. Weather happens. Things break. You are responsible for your own survival out there — food, water (at least 1.5 gallons per day), shelter, medicine, costumes, sunscreen, and a working headlamp. {{campName}} provides shared infrastructure and community, not a hotel. Come knowing that self-reliance is a gift you give to the whole camp.`,
          required: true,
        },
        {
          id: "respect-space-and-each-other",
          heading: "Respect the Space & Each Other",
          body: `Consent is everything here. Ask before you touch. "No" is a complete sentence and it ends the conversation. Respect quiet hours (typically 2am–9am at our camp). Keep common areas clean. Don't dig through other people's stuff. Look out for your campmates — if someone seems like they're struggling, check in. We take care of each other because that's what community means.`,
          required: true,
        },
        {
          id: "leave-no-trace",
          heading: "Leave No Trace",
          body: `MOOP (Matter Out Of Place) is the enemy. Pack out everything you brought in — every sequin, every zip tie, every bottle cap. Bring a personal MOOP bag and use it constantly. Strike is mandatory: you must be present and actively working until camp is fully broken down and all infrastructure is loaded. Abandoning strike early means leaving your work for others to carry — and that's a hard no.`,
          required: true,
        },
        {
          id: "the-deal",
          heading: "The Deal",
          body: `Here's what you're signing up for: pay your dues on time, complete your assigned shifts, and communicate with leadership if something comes up. In return, {{campName}} provides: a place to sleep, shared kitchen and infrastructure, the warmth of a real community, and one of the best weeks of your year. Dues fund the infrastructure. Shifts make it run. Communication keeps it sane. Pretty good deal, honestly.`,
          required: true,
        },
      ],
    },
  },
  {
    slug: "code-of-conduct",
    name: "Code of Conduct",
    description:
      "Community standards aligned with Burning Man's Ten Principles, covering consent, zero-tolerance behavior, and conflict resolution.",
    category: "code_of_conduct",
    content: {
      title: "Code of Conduct — {{campName}} {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "core-values",
          heading: "Our Core Values",
          body: `{{campName}} is built on the Ten Principles of Burning Man: Radical Inclusion, Gifting, Decommodification, Radical Self-Reliance, Radical Self-Expression, Communal Effort, Civic Responsibility, Leaving No Trace, Participation, and Immediacy. These principles are not aspirational — they are the operating system of our community. All members are expected to understand and embody them throughout Burning Man {{eventYear}} and in all camp-related activities.`,
          required: true,
        },
        {
          id: "consent-and-boundaries",
          heading: "Consent & Boundaries",
          body: `Consent is affirmative, enthusiastic, and ongoing. This applies to physical contact, photography, entering personal spaces, and any other interaction where a person's autonomy is involved. If someone says no, or expresses hesitation, or removes consent previously given, that decision is final and must be respected immediately. Intoxication does not constitute consent and does not excuse a failure to obtain it.`,
          required: true,
        },
        {
          id: "zero-tolerance",
          heading: "Zero-Tolerance Behaviors",
          body: `The following behaviors will result in immediate removal from {{campName}} and may be reported to Burning Man Rangers or law enforcement: sexual assault or harassment, physical violence or threats of violence, theft from campmates or neighbors, deliberate destruction of community property, and any behavior that creates a reasonable fear for another person's safety. There are no second chances for zero-tolerance violations.`,
          required: true,
        },
        {
          id: "conflict-resolution",
          heading: "Conflict Resolution",
          body: `Conflicts happen in community. When they do, we handle them with honesty and respect. First, try to resolve the issue directly with the other person. If that's not possible or safe, bring it to camp leadership. Serious issues may involve Burning Man Rangers as neutral mediators. We do not tolerate public callouts designed to humiliate rather than resolve. The goal is community health, not punishment.`,
          required: true,
        },
        {
          id: "substance-policy",
          heading: "Substance Policy",
          body: `{{campName}} does not condone or facilitate illegal activity. What you do in your personal space is your own business — be safe, know your limits, and never leave an incapacitated person alone. Substances are never to be shared without explicit, informed consent. Anyone visibly impaired must not operate vehicles, power tools, or camp infrastructure. If you are concerned about a campmate's safety, contact camp leadership or Burning Man Medical immediately.`,
          required: true,
        },
      ],
    },
  },
  {
    slug: "medical-consent",
    name: "Medical Consent & Health Disclosure",
    description:
      "Emergency medical consent form and voluntary health information disclosure for camp safety coordination.",
    category: "medical_consent",
    content: {
      title: "Medical Consent & Health Disclosure — {{campName}} {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "emergency-consent",
          heading: "Emergency Medical Consent",
          body: `I authorize {{campName}} representatives to summon emergency medical services on my behalf if I am incapacitated or otherwise unable to request care myself. I consent to basic first aid being administered by camp members. For serious medical emergencies, I understand that {{campName}} will contact Burning Man Medical Services (BMS) and/or outside emergency responders as appropriate.`,
          required: true,
        },
        {
          id: "health-disclosure",
          heading: "Voluntary Health Disclosure",
          body: `The following information is entirely voluntary and will be kept confidential within camp leadership. Providing this information helps us respond effectively in an emergency. You may disclose: known allergies (medications, foods, environmental), current medications and conditions relevant to emergency response, emergency contact name and phone number, and any specific instructions for your care. Please share what you are comfortable sharing.`,
          required: false,
        },
        {
          id: "limitations-of-care",
          heading: "Limitations of Camp Care",
          body: `I understand that {{campName}} is not a medical facility. Camp members providing first aid are acting as Good Samaritans and are not licensed medical professionals unless individually credentialed. The harsh environment at Burning Man (extreme heat, dust, dehydration) can rapidly escalate medical conditions. I take responsibility for managing my own health, arriving with adequate medications and supplies, and seeking professional medical care when needed. The nearest professional medical care is at Burning Man Medical Services on-site.`,
          required: true,
        },
      ],
    },
  },
  {
    slug: "vehicle-rv-responsibility",
    name: "Vehicle & RV Responsibility Agreement",
    description:
      "Agreement covering vehicle/RV placement, power and utility hookups, liability, and strike commitment for camp infrastructure.",
    category: "vehicle_responsibility",
    content: {
      title: "Vehicle & RV Responsibility Agreement — {{campName}} {{eventYear}}",
      orgFields: { campName: "", eventYear: undefined },
      sections: [
        {
          id: "placement",
          heading: "Vehicle Placement",
          body: `I understand that vehicle and RV placement within {{campName}} is coordinated by the camp's infrastructure lead and must comply with Burning Man's vehicle placement rules. I agree to position my vehicle only in the assigned spot and not to move it without coordinating with camp leadership. Mutant vehicles and art cars are subject to Burning Man's separate DMV (Department of Mutant Vehicles) permitting requirements, which are my sole responsibility to obtain.`,
          required: true,
        },
        {
          id: "power-utilities",
          heading: "Power & Utilities",
          body: `If my RV or vehicle is connected to {{campName}}'s shared generator or electrical infrastructure, I agree to: use only the amperage allocation assigned to me, avoid running high-draw appliances (air conditioners, electric heaters, etc.) without prior approval from the infrastructure team, and immediately report any electrical issues or burning smells. I am responsible for my own grey water and black water management in compliance with Burning Man's environmental standards. No grey or black water may be discharged onto the playa or into camp drainage.`,
          required: true,
        },
        {
          id: "liability",
          heading: "Vehicle Liability",
          body: `I represent that my vehicle is properly registered, insured, and in safe operating condition. I acknowledge that {{campName}} is not responsible for any damage to, theft of, or liability arising from my vehicle or RV while on-site. I agree to indemnify and hold harmless {{campName}} and its organizers from any claims arising from the operation, parking, or presence of my vehicle at Burning Man {{eventYear}}.`,
          required: true,
        },
        {
          id: "strike-commitment",
          heading: "Strike Commitment",
          body: `I commit to keeping my vehicle on-site and available to assist with camp strike as needed. I will not depart the playa before camp strike is complete unless I have made prior written arrangements with camp leadership and have fulfilled my strike responsibilities in full. Early departure that leaves others to handle vehicle-related strike tasks is a violation of our community agreement.`,
          required: true,
        },
      ],
    },
  },
];
