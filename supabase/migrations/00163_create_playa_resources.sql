-- Migration: Create playa resources table
-- Replaces dead CMS stub with DB-backed resources
-- Seeded from community CSV (Resources, Best Practices, Newbie Resources)

CREATE TABLE playa_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  summary TEXT,
  external_url TEXT,
  icon TEXT,
  category TEXT NOT NULL CHECK (category IN ('principles', 'guides', 'tips', 'newbie')),
  first_timer_only BOOLEAN DEFAULT false,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS
ALTER TABLE playa_resources ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read playa resources" ON playa_resources
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "Admins can manage playa resources" ON playa_resources
  FOR ALL USING (is_admin());

-- Seed data
INSERT INTO playa_resources (title, summary, external_url, icon, category, first_timer_only, sort_order) VALUES
  -- Principles
  ('Ten Principles of Burning Man', 'Know it, Learn it, Live it! The guiding philosophy of Burning Man.', 'https://burningman.org/about-us/10-principles/', '🔥', 'principles', false, 1),

  -- Guides
  ('First Timers Guide to Burning Man', 'A good idea to read every year just to refresh.', 'https://survival.burningman.org/', '🔰', 'guides', true, 2),
  ('Emotional Survival Guide to Burning Man', 'The environment will tax you emotionally and physically. This is an excellent guide to prepare yourself.', 'https://journal.burningman.org/2013/08/philosophical-center/tenprinciples/an-emotional-survival-guide-for-burning-man/', '❤️', 'guides', true, 3),
  ('How to deal with cops at Burning Man', 'Never consent to a search. Say "I do not consent to a search." Even if you have nothing to hide.', 'https://survival.burningman.org/rules-regulations/law-enforcement/', '⚖️', 'guides', false, 4),
  ('10 Tips for Staying Healthy at Burning Man', 'Essential health advice for surviving the playa.', NULL, '❤️', 'guides', false, 5),
  ('Rockstar Librarian Burning Man Music Guide', 'All your Burning Man music info in one place — sound camp schedules and events, available for download each year.', NULL, '🎵', 'guides', false, 6),
  ('Burning Man Information Radio (94.5 FM)', 'Essential information on the playa with close-to-accurate info about travel times and conditions.', NULL, '🎵', 'guides', false, 7),
  ('Resources for Lights, Electronics, Playa Gear, and Services', 'Links and info for all kinds of things you might need.', NULL, '📖', 'guides', false, 8),
  ('Burner Map', 'Free app to share camp info with friends and generate a personalized, printable map.', 'https://burnermap.com/', '🗺️', 'guides', false, 9),
  ('Food Gifting requires permits', 'Nevada State Health Department requires permits for food gifting at Burning Man. Camps giving out food — know the rules.', NULL, '🍽️', 'guides', false, 10),
  ('Law Enforcement recommendations', 'If law enforcement stops your vehicle and asks to search, the answer is a respectful "No, thank you." Do not bring cops to your camp.', 'https://survival.burningman.org/rules-regulations/law-enforcement/', '⚖️', 'guides', false, 11),

  -- Newbie
  ('Rebar 101', 'Read it and be prepared when it comes to rebar. Essential knowledge for camp setup.', NULL, '🔨', 'newbie', true, 12),
  ('Newbie Orientation Video (2 hrs)', 'A recording of the Burning Man Newbie Orientation. Lots of great details for first-timers.', NULL, '🔰', 'newbie', true, 13),

  -- Tips (Best Practices & Lessons Learned)
  ('Don''t bring anything you aren''t willing to lose', 'Including relationships and your life. Theft happens, things get misplaced, people change. If you don''t want to lose it, leave it home.', NULL, '💡', 'tips', false, 14),
  ('Be gentle with yourself and others', 'Everyone will be exhausted. Fuses run short. Don''t take it personally — remember they''re having a hard time too.', NULL, '💛', 'tips', false, 15),
  ('Remove all packaging before you go', 'Take everything out of the packaging so you won''t carry out tons of extra garbage. Label with sharpie if needed.', NULL, '♻️', 'tips', false, 16),
  ('Leave room in your vehicle for trash', 'Pack it in, Pack it out! Try to grab an extra bag from somewhere. Be a good citizen.', NULL, '♻️', 'tips', false, 17),
  ('Lock your car and close the windows', 'Theft happens on the playa just like everywhere else. Play it safe.', NULL, '🔒', 'tips', false, 18),
  ('Come with an open mind and open heart', 'Let go of any agenda or expectations. You will be right where you need to be.', NULL, '💛', 'tips', false, 19),
  ('Ask before taking someone''s picture', 'Not just people who are nude — anyone you are focusing on.', NULL, '📸', 'tips', false, 20),
  ('Bring something to the temple', 'If you''ve lost someone or have baggage to release, bring something that represents your struggle and put it in the temple to burn on Sunday night.', NULL, '🕯️', 'tips', false, 21),
  ('Be smart about substances', 'You are on federal land. State cannabis laws do not apply. Sting operations and entrapment happen. All prescription medication must be in its prescription bottle.', NULL, '⚠️', 'tips', false, 22),
  ('Be awesome to porta potty crews', 'Only single-ply TP in portos. Thank them for their work — consider gifting a cold beverage.', NULL, '🚽', 'tips', false, 23),
  ('Real life happens here too', 'Everything that can happen in normal life can happen at Burning Man — arrests, theft, assault, and accidents. Stay safe, especially driving to and from.', NULL, '⚠️', 'tips', false, 24),
  ('Embrace radical self-expression', 'Burners have all kinds of humor and personalities. Walk your own line, don''t take it personally, and enjoy the variety.', NULL, '🔥', 'tips', false, 25),
  ('Keep car key in one place', 'Stuff goes everywhere. Keep that car key in a safe place and don''t move it. Notify travel companions of the location.', NULL, '🔑', 'tips', false, 26),
  ('You get the burn you need', 'You don''t always get the burn you want. Whatever is natural for you, that''s the type of burn you will have.', NULL, '💡', 'tips', false, 27),
  ('Let yourself have the emotional release', 'Many burners have an emotional ''break down'' in the first couple of days — it''s part of the transition. Embrace it.', NULL, '🧠', 'tips', false, 28),
  ('Ask for help when you need it', 'Let others know if you are having a hard time. You don''t have to do this alone.', NULL, '💡', 'tips', false, 29),
  ('Howl at sunset', 'At sunset, take a moment and howl as it disappears behind the mountains!', NULL, '🌅', 'tips', false, 30),
  ('Try something that scares you', 'Anything you''ve ever been scared to do — give it a try, as long as it doesn''t harm anyone else.', NULL, '✨', 'tips', false, 31),
  ('Not everyone has a playa romance', 'And that''s perfectly fine. It''s different for everyone.', NULL, '💜', 'tips', false, 32);
