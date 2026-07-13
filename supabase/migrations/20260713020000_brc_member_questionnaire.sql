-- Configure the BRC Pickleball Club member onboarding questionnaire.
-- Answers are stored in profiles.custom_fields so this remains camp-specific and
-- does not require schema changes as the camp changes its questions.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

INSERT INTO public.camp_settings (org_id, key, value, description, updated_at)
SELECT
  organizations.id,
  'profile_custom_field_definitions',
  $$[
    {"key":"birthday_mmdd","label":"Birthday (MM/DD)","type":"text"},
    {"key":"ticket_status","label":"Do you already have a Burning Man ticket?","type":"select","required":true,"options":[{"value":"secured","label":"Yes, I have my ticket secured!"},{"value":"camp_ticket","label":"I do not have a ticket and am interested in purchasing one from camp ($675 plus taxes and fees)"},{"value":"working_on_it","label":"I am working on securing one (STEP, OMG sale, etc.)"}]},
    {"key":"needs_vehicle_pass","label":"Do you need a vehicle pass?","type":"boolean","required":true},
    {"key":"shelter_type","label":"What type of shelter are you bringing?","type":"select","required":true,"options":[{"value":"rv_group_leader","label":"I am the group leader and bringing an RV or trailer"},{"value":"rv_guest","label":"I am staying in an RV or trailer"},{"value":"tent","label":"Tent"},{"value":"shiftpod","label":"Shiftpod"},{"value":"vehicle","label":"Car, truck, van, or box truck camping"}]},
    {"key":"rv_type","label":"Specific shelter type","type":"select","required":true,"visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]},"options":[{"value":"driveable_rv","label":"Driveable RV"},{"value":"hitched_trailer","label":"Hitched trailer"}]},
    {"key":"shelter_length_feet","label":"Shelter length (in feet)","type":"text","required":true,"visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]}},
    {"key":"power_requirement","label":"Power requirement","type":"select","required":true,"visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]},"options":[{"value":"30_amp","label":"30 AMP"},{"value":"50_amp","label":"50 AMP"}]},
    {"key":"slide_out_count","label":"How many slide-outs does your shelter have?","type":"select","required":true,"visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]},"options":[{"value":"0","label":"0"},{"value":"1","label":"1"},{"value":"2","label":"2"},{"value":"3","label":"3"},{"value":"4_plus","label":"4+"}]},
    {"key":"slide_out_sides","label":"Which side(s) do the slide-outs extend?","type":"multiselect","required":true,"visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]},"options":[{"value":"driver","label":"Driver side"},{"value":"passenger","label":"Passenger side"},{"value":"rear","label":"Rear"},{"value":"na","label":"N/A"}]},
    {"key":"rv_delivery_details","label":"If your RV or trailer is being delivered, list Parker as the point of contact and share vendor details","type":"textarea","visibleWhen":{"key":"shelter_type","equals":["rv_group_leader","rv_guest"]}},
    {"key":"tent_dimensions","label":"Dimensions of your tent or shiftpod","type":"text","required":true,"visibleWhen":{"key":"shelter_type","equals":["tent","shiftpod"]}},
    {"key":"vehicle_length_feet","label":"What is the length of your vehicle in feet?","type":"text","required":true,"visibleWhen":{"key":"shelter_type","equals":"vehicle"}},
    {"key":"group_members","label":"Who is in your group? List the full names of everyone in your group.","type":"textarea","required":true},
    {"key":"arrival_departure_modes","label":"How are you arriving and departing?","type":"multiselect","required":true,"options":[{"value":"driving","label":"Driving"},{"value":"carpooling","label":"Carpooling"},{"value":"burner_bus","label":"Burner Express Bus"},{"value":"burner_air","label":"Burner Express Air"}]},
    {"key":"planned_arrival_date","label":"Planned arrival date to playa","type":"date","required":true},
    {"key":"planned_departure_date","label":"Planned departure date from playa","type":"date","required":true},
    {"key":"early_arrival_interest","label":"I am interested in an early arrival pass to help build.","type":"boolean","required":true},
    {"key":"strike_interest","label":"I am interested in staying past temple burn to help strike camp.","type":"boolean","required":true},
    {"key":"shirt_size","label":"What is your t-shirt size (in men's sizing)?","type":"select","required":true,"target":"profile.tshirtSize","options":[{"value":"xs","label":"XS"},{"value":"s","label":"S"},{"value":"m","label":"M"},{"value":"l","label":"L"},{"value":"xl","label":"XL"},{"value":"2xl","label":"2XL"},{"value":"3xl","label":"3XL"}]},
    {"key":"emergency_contact","label":"Emergency contact name and phone (someone who will not be on playa)","type":"text","required":true},
    {"key":"medical_conditions","label":"Medical conditions camp leaders should be aware of","type":"textarea","help":"This information is only shared with camp leaders Ellis and Parker."},
    {"key":"special_skills","label":"What special skills would you like to contribute?","type":"textarea","help":"Examples: electrical, construction, decor, teaching pickleball, and more."},
    {"key":"rental_interest","label":"I am interested in renting:","type":"multiselect","options":[{"value":"bicycle","label":"Bicycle"},{"value":"ebike","label":"E-bike"}]},
    {"key":"anything_else","label":"Anything else we should know?","type":"textarea"},
    {"key":"refund_policy_agreement","label":"I understand camp and RV dues are refundable until July 1, 2026, and after that a spot may only be transferred to another approved camper.","type":"boolean","required":true},
    {"key":"participation_agreements","label":"I agree to the following camp commitments:","type":"multiselect","required":true,"options":[{"value":"camp_shift","label":"Complete one 2-hour camp shift (bar and court support)"},{"value":"camp_activities","label":"Participate in camp activities"},{"value":"strike","label":"Contribute to strike (about 3 hours)"},{"value":"positive_member","label":"Show up as a positive, contributing member of camp"}]}
  ]$$,
  'BRC Pickleball Club member onboarding questionnaire',
  now()
FROM public.organizations AS organizations
WHERE organizations.id = '1a43c535-41c8-4a58-b12b-13da6bd04f3c'
ON CONFLICT (org_id, key) DO UPDATE
SET value = EXCLUDED.value,
    description = EXCLUDED.description,
    updated_at = now();
