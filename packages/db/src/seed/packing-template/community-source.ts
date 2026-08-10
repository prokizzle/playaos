/**
 * Frozen source data: "Burning Man Packing List" by Jessie Newburn (jessienewburnwriter.com),
 * classified into packable items vs tasks. Do not hand-edit or regenerate — any change needs a
 * fresh AUTO-GENERATED pass from the original.
 *
 * Two consumers depend on this exact data staying frozen and identical between them:
 *
 *   1. `generateCommunityTemplateRows()` (./generator.ts) seeds these as the opt-in
 *      'community' packing_template_items source (2026-08-09 packing-template-sources design)
 *      — less rigorously cited than the curated base, joinable per user via
 *      playaos_join_packing_source.
 *   2. `scripts/packing-dedupe-dry-run.ts` classifies existing camps' `packing_list_items`
 *      rows against these names, for the still-deferred camp-copy dedupe migration (PLA-1071)
 *      — it needs the exact list camps were originally seeded with, not a paraphrase of it.
 *
 * Both need the identical historical list, so one frozen copy is correct — a second copy
 * would drift the moment either consumer's needs diverged. Import it, don't duplicate it.
 */

export interface CommunityPackingItem {
  name: string;
  notes: string | null;
}

export interface CommunityPackingCategory {
  name: string;
  items: CommunityPackingItem[];
}

export const COMMUNITY_PACKING_LIST: CommunityPackingCategory[] = [
  {
    name: "Administrative Planning",
    items: [
      {
        name: "Burning Man ticket",
        notes: "* * * Pack your ticket in your day bag  * * *",
      },
      {
        name: "Early Arrival pass",
        notes:
          "If you are going in for Early Arrival, print your pass and keep it with your BM ticket in your day pack. You must have a physical, printed copy of your pass. I wouldn't recommend relying on your phone for an image or file to pull up.",
      },
      {
        name: "Color copy of your drivers license (3)",
        notes:
          "Laminated copies of your drivers license. I put one on my travel mug; one in the small pack I use day & night; last one attached to my bike basket. (I'm in my mid 50s and I still bring DL copies because some bars--and events--card everyone.)",
      },
      {
        name: 'Plastic "admin envelope"',
        notes: "For misc papers, receipts, important info. Bury it deep in your tent but always know where it is.",
      },
      {
        name: "Card, cash or phone for payments etc.",
        notes: "Ice sales at Arctica - $80-$120; cards are accepted now, too",
      },
    ],
  },
  {
    name: "Tent Setup",
    items: [
      {
        name: "Tent",
        notes:
          "People fuss about meshy tents; I have an REI Kingdom 6, which is a very meshy tent, and I've always been good at the playa, vis-a-vis dust. You can't escape all the dust and tent placement and location matter, too. You can also get a hardcore canvas tent. To me, one of the main things in selecting a tent is that I need to be able stand in it, move around in it, and have plenty of place to store and sort my gear. — This is the tent I've brought for quite a few years to BM and it has been just fine: an REI Kingdom 6 (plus the fly).",
      },
      {
        name: "Rebar or lag screws -- and a way to get them in and out",
        notes:
          "Candy cane rebar for your tent is kinder to your feet and the feet of others. If you're camping with a group, they may have a lot of candy cane or cut rebar. Ask around. — Some people say lag screws are infinitely better than rebar. I've yet to test it, but their reasoning sounds solid.",
      },
      {
        name: "No under-tent tarp",
        notes:
          "I leave my tarp at home; yes it can rain at burning man, but I don't bring a tarp. One fewer thing to bring.",
      },
      {
        name: "Shade for your tent",
        notes:
          "You'll probably want a shade cover to put over your tent. Shade allows you to sleep in later, or nap during the day; otherwise, once the sun is up beyond a certain point, forget about sleeping or hanging out in your tent. If you can afford it (and if you can have someone pick it up in SF and bring it to you; no, they don't ship), the shade structures from Blackrock Hardware Shade Kits are some of the best I've seen. Also, ask your camp if they provide shade for tents; many do. Pop-ups become kites in the wind. Those blue tarps get shredded. Shade cover -- and ways to anchor it -- are worthy investmenst to make. Cheap hacks don't work. Don't bother. — http://formandreform.com/blackrock-hardware-3/",
      },
      {
        name: "Afghan blankets to put on the floor",
        notes:
          "Wool afghans with large holes in them allow dust to fall to the floor of the tent while keeping your walking surface clean and comfy. Get them at thrift stores. Pro tip! If you can't find wool, acrylic is ok, but wool is, imo, preferable. Another reason I'm a big fan of people bringing wool afghan floor coverings is that in the event that conditions were very cold, you have an extra layer of warmth you can turn to. There are balmy years for sure with some chilly nights; and there are down-right chilly years with chilly days and super-cold nights. Things can go either way. Being cold in the desert sucks. — 100% wool afghans are the best! They're findable at thrift stores, especially in the fall and winter months. Bring at least one!",
      },
      {
        name: "Bathroom mat or towel at tent entrance",
        notes: "Helps capture the mega-dust on your shoes when you first walk in. I prefer a soft floor mat.",
      },
      {
        name: "Another floor towel or mat by the entrance",
        notes:
          "For placing all your shoes on it. Keep your shoes as close to the entrance as possible. Or use a shoe rack.",
      },
      {
        name: "A bin / flat surface item right outside your tent",
        notes:
          'Keep a bin or table by the front of your tent, on the outside, if you have a vestibule. Many times you\'ll want to "just drop something off" or "just put something down" without wanting to go into your tent. This exterior small table works great for such situations. Make sure it isn\'t located in the open though, as items in the open will blow away and become moop. — Make sure your table isn\'t located in the open, as exposed items will invariably blow away and become moop.',
      },
      {
        name: "A bin right at the opening of your tent, interior",
        notes:
          "I also find it useful to have a bin at the front *interior* of my tent for putting things I might want to grab or drop off without much fuss. — Car trunk organizers are perfect for this function.",
      },
      {
        name: "Shelves!",
        notes:
          "You need places to put *stuff* quickly and to find it quickly. I like the easy-set-up 3-tier shelves from Origami, though they are metal and heavy. One way or the other, get folding shelves. Trust me on this one. Trust me on this one!! — PRO TIP! Shelves are critical (or something that allows you to sort and organize your stuff into easy-to-see and -access spots.",
      },
      {
        name: "Open baskets/bins to put on the shelves",
        notes:
          "Clump like with like, e.g. quick access cups, plates and utensils, or quick-access lights and blinkies. I cannot overemphasize how much you will appreciate having open baskets for dropping items into. — Open baskets may not be a top-tier pro tip, but they're darn close. Bring some!",
      },
      {
        name: "A night stand / small plastic drawers",
        notes:
          'A small cheap 2-drawer unit will make a world of difference in finding things. Having 1) a nightstand and a place to put things "by your bed" and 2) a "misc." drawer below where you throw all the little things that you don\'t know where to put can make a huge difference in your experience. Having a semblance of order in your tent can help balance out the wildness and expansion of the open playa. — Even when I go weekend camping, I always make sure I have something to serve as a nightstand. I like these as an option.',
      },
      {
        name: "A place to put admin items / important papers / money / car keys / your purse or wallet",
        notes:
          "Pick an area in your tent, preferably one way out of the way of your everyday activities, and have some sort of container and place to put important stuff, such as your car keys, cash, drivers license, meds if you need them. Do this right away when you set up your tent. You really don't want to be searching for your car keys on packdown day. — I always pack a plastic (durable) envelope with a clasp, such as this.",
      },
      {
        name: "Drawers",
        notes:
          "Most people pack their bags and suitcases rather tightly. Finding your stuff once you've opened your bins and suitcases can be a challenge. Plus, if you've yet to go to The Event in the Desert, you cannot comprehend how same-same the dust makes everything appear ... even things inside your tent. Drawers allow you to reorganize your stuff, like with like, e.g. all day clothes, or all accessories, or all undergarments. Or all lights. Drawers are incredibly helpful. (Updated note: I don't use drawers for clothes anymore; I use the bins I ship my gear in and many cloth bags and ziploc bags for organizing, but I do use drawers for my toiletries and personal care products.) — Anything that replicates how you organize your items at home will provide order in your tent. And order in your tent in a an expansive space can be incredibly calming.",
      },
      {
        name: "Tackle box",
        notes:
          "This came as a suggestion from someone who saw my list. I have yet to use this approach, but I like it and probably will use it in the future. Make sure you get one that closes really, really well. — Make sure you get one that closes really, really well.",
      },
      {
        name: "Small open basket by bed, for daily toiletries",
        notes:
          "There are your extensive-care toiletries and there are your multiple-times-a-day toiletries. I keep what I need for brushing my teeth plus eye drops, nasal spray and Qtips (for cleaning my eyes and ears) accessible in a small bin by my nightstand. Easier to find; easier to use. All my other toiletries and personal care items are in a drawer and stored there.",
      },
      {
        name: "Dirty clothes hamper",
        notes:
          "Get a pop-up mesh hamper and use it to put your dirty clothes in it. It can also be helpful for allowing clothing items to air dry inside your tent. Some items you may want to wear again so you want them to dry but you may not want to put them back in with your clean clothes. — A hamper pack down and can be stuffed in your suitcase or bins easily. It'll be quite useful in your tent.",
      },
      {
        name: "Clothes rack & hangers",
        notes:
          "Having a place to hang a few things and a bar to throw a few items on is very helpful. It also helps get some items up off the floor and visible. Anything that replicates home living in terms of organization can be surprisingly helpful when everything you've packed is covered in dust. — Sometimes it's the little things...like being able to hang up your clothes rather than strewing them around your tent.",
      },
      {
        name: "Several small hand towels",
        notes: "Use cloth vs paper towels when and where you can to decrease the trash you have to haul out.",
      },
      {
        name: "Small trash can",
        notes:
          "It's helpful (order-making) to have a small trashcan in your tent, not a plastic bag, but an actual a trashcan. Line it with reused plastic shopping bags. — Did you know that even ants have garbage or dump areas in their colonies? You need a trashcan in your tent. Or something.",
      },
      {
        name: "Chair",
        notes:
          "Many people bring stadium chairs. Your camp may have a lot of them already. Ask around. If you're flying in, this is a hard thing to bring, though a relatively inexpensive item to purchase. If you're driving in, it's an easy enough item to pack in a car. — Before you buy one, ask your camp if there are extra chairs. They have a tendency to accumulate in camps that have been going to BM awhile.",
      },
    ],
  },
  {
    name: "Sleeping",
    items: [
      {
        name: "Cashmere/merino/fleece sweaters and tops",
        notes:
          "I pack tons of soft wool (merino and cashmere), along with some fleece, in many weights, layers and lengths to use for being out at night, for cool mornings and definitely for sleeping in! — I get a lot of my cashmere and merino items at thrift stores.",
      },
      {
        name: "Warm leggings, long underwear, wool leggings & wool tights",
        notes:
          "These are the items I bring; compile your own version ... do make sure you have a ridiculous amount of soft, warm clothes. You can always take clothes off if you're hot, but you can't put on warmth clothes that you didn't pack. :-) — It's easy enough to bring warm layers for your upper body. Wool tights helps keep your lower body warm too.",
      },
      {
        name: "Alpaca/soft wool mittens and ultra-thick, warm socks",
        notes:
          "You're getting the trend here, right? Pack soft warm clothes for sleeping in. Just as a visual to hold in your head, my cold-temp clothes take up about 3-4 times (at least) as much space as my hot-temp clothes in my suitcases and bins. — I love bringing super-warm mittens. On super-cold nights, I put them on and they help my body temp warm up quickly.",
      },
      {
        name: "Wool socks, lots, thickness variety",
        notes:
          "Various thickness from super light to super thick. — Variety in warmth and weights will serve you well in all your clothing, and especially with your socks.",
      },
      {
        name: "Neck wrap / scarf / gaiter",
        notes:
          "Great item to throw in your backpack for when you need quick warmth. Good also for covering your nose and mouth when trying to fall asleep inside a cold tent, or riding your bike on a cold night in deep playa. — I suggest getting several of these. YCNHE warm layers. Plus, they double as dust masks.",
      },
      {
        name: "Eye pillow",
        notes:
          "You may not always sleep during the night. An eye pillow can help when you need to sleep during the day. — Many people also find it helpful to have some light weight and pressure on their eyes when they're trying to fall asleep.",
      },
      {
        name: "Ear plugs",
        notes:
          "Do your best and accept your circumstances: you are at Burning Man. — Many people, self included, often sleep deeply and soundly with the playa sounds in the background. Still, bring earplugs.",
      },
      {
        name: "Foot and hand warmers",
        notes:
          "If you buy disposable hand/foot warmer packets, go for quality vs quanity. Seriously. — Quality over quantity with handwarmers. You'll appreciate that decision at 3 a.m.",
      },
      {
        name: "Hot water or nalgene bottle",
        notes:
          "If it's really a cold night, fill up a hot water bottle or nalgene bottle with near-boiling water and put that in the bottom of your sleeping bag by your tent. (Do make sure the lid is screwed on really well!) — If you put one of these inside your sleeping bag, do make sure the lid is screwed on really well!",
      },
      {
        name: "Zippo hand warmers and fuel",
        notes:
          "I attended Frostburn and these were a lifesaver. I'll be bringing them to the playa for cold nights. They can be temperamental, but when they work, they're awesome. — These butane-lighter handwarmers are amazing. Keep them in your pockets. Share them for a moment with a stranger you find late at night in deep playa and let them hold it for a few minutes. Bring extra fuel too.",
      },
      {
        name: "Sleeping pad / air mattress",
        notes:
          "You absolutely need some layers of thickness and warmth between your body and the playa. Depending on your packing and luggage space, you can choose from a blow up small mattress to a thick, luxurious memory foam pad to much more. — Always test your air mattress before packing it, and if you're bringing one requiring a pump, test that, too!",
      },
      {
        name: "Sleeping bag",
        notes:
          "Bring the coldest-temp sleeping bag you have, can afford or can borrow. — Go for quality. Go for warmth. You'll appreciate yourself later.",
      },
      {
        name: "Cot",
        notes:
          "If you have one, they can be very nice for creating more a normal \"bedroom\" feel (you're elevated off the ground, which probably replicates a closer feeling to your home. — Underneath your cot is a great place to store stuff that you don't need during the event, such as your out clothes, tent packing case, etc. The extra storage is sort of like a closet in a spare and rarely used bedroom.",
      },
      {
        name: "Flanel or cotton sheets, 3-4",
        notes:
          "I use one sheet below my sleeping bag and one on top, and I like to have an extra in case they get too dusty. — Your home or thrift store",
      },
      {
        name: "Pillow",
        notes:
          "Your pillow is one area where you may want to get extra homey and comfy. Bring something that makes you happy when you crawl into bed. — Lay your weary head to rest.",
      },
      {
        name: "Pillow cases, 2",
        notes: "Home supplies",
      },
      {
        name: "Wool blanket",
        notes:
          "A wool blanket helps with night time warmth (especially for covering your face and creating a warm, moist air area when you're first going to sleep), and it can be a great wrap and protector if it rains ... which, btw, it does. Three out of five events, I've experienced rain during the festival and/or build week. I bring a few wool afghan blankets: one or two for the tent floor as a carpet and one for my bed as an extra layer of warmth. They're bulky, but I've always been grateful I brought them. — thrift stores or home supplies",
      },
      {
        name: "Sheet/cloth to cover your bed during the day",
        notes:
          "Upon waking, make your bed and immediately cover your sleeping area and pillow with a cloth dedicated to this one purpose of covering your bed to keep dust off. Carefully remove and fold the cover before you go to sleep. — Home supplies",
      },
      {
        name: "Mylar space blanket",
        notes:
          "Put a mylar space blanket between your last bed layer and the ground. It makes a huge difference both day and night\nin keeping you comfortable. — I've yet to do bring one. Passing along a tip from someone who read my packing list and suggested this.",
      },
    ],
  },
  {
    name: "Body Care",
    items: [
      {
        name: "Hair cleanser / shampoo",
        notes:
          "Washing your hair with water on playa often makes mud-hair. Hair cleanser/shampoo is for the post-playa hotel if nothing else.",
      },
      {
        name: "Coconut/natural oil",
        notes:
          "Coconut oil is a wonderful hair detangler. Use a lot to get your hair coated in coconut oil and then detangle it. I mean, there's much to be said for playa hair, and it's crazy sexy on everyone, but in the event that you want to comb your hair or wash it, use generous amounts of coconut oil to detangle your hair first. Coconut oil is also a great body moisturizer. Do make sure that jar lid is on tight, and you might want to double/triple wrap the jar in ziplocs to keep it from leaking and getting on other items. Coconut oil will melt in the heat and be liquid on playa.",
      },
      {
        name: "Wide-toothed comb",
        notes:
          "Don't even think about getting a regular comb through your hair ... unless of course, you're using coconut oil. Still, a wide-toothed comb is better. — Leave your brush at home. Any narrow-tooth combs too. If you can even comb your hair by day 3, I'd be surprised.",
      },
      {
        name: "Eye moisture drops x 3",
        notes:
          "I keep them on me in my backpack and by my bed. — Test your eye drops before you bring them out. Bring several bottles.",
      },
      {
        name: "Eye drops, single-use packets",
        notes:
          "Great for keeping in your bag. You never know when you might get stuck in a dust storm. Also a nice thing to be able to gift someone. — The single-use eye drops are fantastic. Super easy to drop in a festival belt or small bag so that you can always hydrate your eyes.",
      },
      {
        name: "Goggles",
        notes:
          "My preference: the clear, definitely dorky, cheap Home Depot-like work goggles. Many choices abound. Remember, though, that if you get tinted goggles, you will probably want clear goggles for night time. VIsion and eye protection in the desert, especially at night, particularly when a dust storm comes up and particularly if you're farther out in deep playa is not to be underrated.",
      },
      {
        name: "Sunglasses",
        notes:
          "I don't use goggles during the day; I just use sunglasses, but I keep my dorky goggles on me (usually).",
      },
      {
        name: "If needed, Contact lenses - daily, disposable, 10 days",
        notes: "I use contact lenses; prescription glasses get covered with dust.",
      },
      {
        name: "If needed, Prescription glasses & cleaner",
        notes: "I do bring my glasses as a backup to my contacts in case something were to happen with my eyes.",
      },
      {
        name: "Small standing mirror",
        notes:
          "Keep this on your nightstand; especially important to have if you use contacts. — Best to bring a small table mirror rather than one you have to hold.",
      },
      {
        name: "Ear plugs",
        notes:
          "Get the best you can find ... and still ... you're at Burning Man; there's a high likelihood you'll be hearing music all night and all day long. — Personally, I find the sounds of the playa incredibly comforting and I often sleep better at Burning Man than elsewhere. Still, it's a good idea to have ear plugs.",
      },
      {
        name: "Q tips",
        notes: "For cleaning ears and eyes",
      },
      {
        name: "Very good quality saline nasal spray - 2",
        notes:
          "Buy a quality nasal spray; cheap nasal sprays can burn your tender mucous membranes. Best to test your sensitivity to the brand before heading out to the playa. Recommend Xlear and Similasan brands. Some people recommend Ayr Saline Gel. It's not worth the couple dollars you save to buy a generic or store-brand nasal spray. It's important for your health that you have a good nasal spray. — Test your saline nasal spray for a few days before you head out to the playa. Some of them burn and can be irritating.",
      },
      {
        name: "Essential oils",
        notes:
          "To open up and support breathing & airways. Optional, of course, but I really appreciate having them on hand and the bottle is small and takes up little space. — These essential oils are for inhaling to open your sinuses and airways.",
      },
      {
        name: "Tissues, travel pack - 4",
        notes:
          "YCNHE - You Can Never Have Enough. — I always have them on me. Dust storms require nose blowing afterward. Plus they work as emergency TP, if you forgot to bring some.",
      },
      {
        name: "Neck scarves - 100% silk or fine wool",
        notes:
          "Bring a couple/few scarves; use them in lieu of dust mask if you want. I've purchased many types of dust masks over the years and regardless of the circumstances I've been in, I find a light wool or silk scarf to work quite fine. To me, cotton scarves get gooey and icky; silk and wool breathe. — Thrift stores are great for finding fun, funky,  useful scarves. Light wool or silk!",
      },
      {
        name: "Stretchy dust mask",
        notes:
          "There are some great stretchy fabric dust masks, many of them made with an eye to playfulness in their design. I really like having one or two of these on hand. You need several dust masks throughout the week. Best to have a few on hand. Especially if this is your first year attending, try different kinds and see which ones you like best.",
      },
      {
        name: "Lip balm - YCNHE",
        notes:
          "Get lip balm with sunscreen. Go up a notch on your lip balm purchases and go beyond petroleum jelly-based products for your lip balm. My lips feel burned most every year, but that's from the alkaline playa dust and the chemical burn. — Carry lip balm with you always.",
      },
      {
        name: "Tea tree oil toothpicks, YCHNE",
        notes:
          "Use them. Gift them! They're one of the easiest things to carry and one of the more functional appreciated gifts to give. They function as an instant toothbrush and mouth freshener. Clean your teeth with them, chew the tip to make it splay and use it as a toothbrush on the fly; keep your mouth cleaner with the beneficial agents in tea tree oil. — IMO, YCNHE of these. (You can never have enough quality toothpicks; they're insta, on-the-fly toothbrushes.",
      },
      {
        name: "Toothbrush",
        notes: "Bring a spare just in case ...",
      },
      {
        name: "Toothpaste",
        notes:
          "People often ask about toothbrushing and grey water. I do not enjoy spitting a mouthful of used toothpaste into a grey water bin, and I doubt anyone wants to look at my spit. What I do is this: I spit my toothpaste into a paper towel. I use a paper towel as a first round of cleaning my toothbrush and then in a small cup with some water, I wash my toothbrush and, holding the paper towel over my trash can, I pour that rinse water onto my paper towel. Then I put it in the trash and the dry desert air dries the dirty paper towel. It works.",
      },
      {
        name: "Dental floss",
        notes: null,
      },
      {
        name: "Cup for toothbrush rinsing",
        notes: "I bring a small cup dedicated to washing/rinsing my toothbrush.",
      },
      {
        name: "Salt, Piran sel Gris (lots)",
        notes:
          "I do not believe the hype about drinking lots of water -- on playa, in daily life, anywhere. It doesn't jive with human history, and I genuinely believe the water craze is hype. I do understand **the importance of hydration,** and in order to be hydrated, one needs intracellular and extracellular hydration ... and for that one needs electrolytes; quality artisanal salt can have up to 70+ electrolytes. My recommendation: Purchase QUALITY SALT, let it dissolve in your mouth, share salt crystals with others, consume it many times a day ... and drink less water. I VERY SPECIFICALLY recommend the Piran Sel Gris salt from The Meadow dot com. Not all piran sel gris salts taste so great (I know), but this one is magnficent; and you need your salt to taste good in order to want to consume it. — It is THE tastiest salt I've ever had. I've often given people salt when their nauseous, feeling faint or dehydrated. Several large crystals work wonders ... and quickly. — https://themeadow.com/products/sel-gris-de-llle-de-re-french-gros-sel-sea-salt?_pos=2&_sid=96140009e&_ss=r",
      },
      {
        name: "Ricola cough drops and/or sour candy",
        notes: "Anything that helps activate salivation is good. **Saliva is a precious body fluid!** — Riiiiicola!",
      },
      {
        name: "Xylitol mints/candy",
        notes:
          "Xylitol  helps create a cooling sensation in the mouth which produces saliva which keeps your mouth and throat more hydrated. Not too much xylitol in a given day as some people get crampy on it. — Look for products with xylitol to promote salivation",
      },
      {
        name: "Gold Bond lotion",
        notes: "Recommended by a pro and long-time burner. Just passin' on the wisdom.",
      },
      {
        name: "Body oil",
        notes:
          "No matter how much lotion I put on, I still like to drench my skin with a body oil. After a full-body sponge bath, I usually do a double dose of body oil followed by lotion. — I have found that lotion isn't enough. I need to drench my skin at least once a day in a moisturizing oil.",
      },
      {
        name: "Sun screen",
        notes:
          "I don't use or like sunscreen, but some people do. If I feel I'm getting burned, or could get burned, I cover my skin with fabric (long-sleeved linen shirts are great) or I've been known to put a thick coat of playa dust on my skin to protect it.",
      },
      {
        name: "Wood nail cleaners",
        notes:
          "Your cuticles are going to take a beating. A wood nail cleaner is gentler on your nails and cuticles. — Not sure how much nail cleaning you'll bother to do on playa, but if the urge strikes, these soft-wood nail cleaners are great.",
      },
      {
        name: "Nail clippers",
        notes:
          "Make sure to clip your toenails before coming out. A toenail that is too long and hitting your shoes/boots can make for rather sore feet over the course of a week.",
      },
      {
        name: "Work gloves",
        notes:
          "Label them well. Bring an extra pair. Bright bold colors are a good choice for work gloves. You'll definitely need them for camp set up and pack down. — Bright-colored work gloves are easier to find among the dust. Just sayin'.",
      },
      {
        name: "Liquid skin",
        notes:
          "Tip from a friend that I'm totally going to do in future years: Get liquid skin and apply it to your cuticles, pre-playa. Your cuticles are going to get torn up. This helps them get less torn up. — Liquid skin keeps your cuticles from getting totally trashed and (often) painfully shredded.",
      },
      {
        name: "Band-aid blister patches",
        notes:
          "Just in case! A blister on your foot could put a damper on your mobility (never on your burn, but definitely on your mobility). — You're going to be walking a lot. In the event that you get a blister, walking could become a miserable affair. Bring these blister bandaids just in case.",
      },
      {
        name: "Razor & shaving creams",
        notes: "For post-playa if nothing else ...",
      },
      {
        name: "Gold Bond foot lotion",
        notes:
          "For feet and hands. — This tip was passed on to me by a long-time burner. I concur. This stuff is great!",
      },
      {
        name: "Care and Aid Kit",
        notes: "Whatever you need for your personal care and first aid.",
      },
      {
        name: "Something to keep your bowels moving healthfully.",
        notes:
          "I got this as a tip about keeping your bowels moving from a long-time burner and I'm passing it on. We may call the playa \"home,\" but it's our bodies where we live 24-7. This solution to keep your bowels moving could be as simple as a jar of prunes, or maybe you need something to support deeper peristaltic movement. Whatever it is, pick something and take care of this aspect of your body at the burn. — Prunes, pills ... whatever you need. Just don't get blocked up. You're here to have fun. Keep your bowels flowing at your level of normal.",
      },
      {
        name: "Hydro Flask and other containers",
        notes:
          "Invest in Hydro Flask flasks if you've the money to spend and are in need of a good flask. Personally, I like the Hydro Flasks that have the top with a little handle for carrying them. — Get a Hydro Flask or better. You won't be dissappointed.",
      },
      {
        name: "Flavored concentrates",
        notes:
          "E.g. ginger-honey crystals, various flavors. Pro Tip: Keep your juice bottle purchases to a minimum: they're bulky going in and coming out as empty trash/recycling. Plus, if you're flying out of Reno, you because you can't take them with you (and there is a 98.2% likelihood that you'll buy too much juice/drinks/flavored liquids). Water, however, is flexible: you can cook with it, sponge bathe with it, wash dishes with it, drink it straight or drink it as tea, coffee or a flavored drink ... but juice is juice. Bringing more water and mixers and less juice and pre-made drinks gives you more options and flexibility. — Water has many uses; juice has one. Bring flavored concentrates rather than a lot of drinks.",
      },
      {
        name: "Tea, lots -- flavors that blend and meld well together",
        notes:
          "People have different orientations toward hot and cold food and drink; I understand that. For me, I drink hot and/or warm tea day *and* night, whether it's 100 or 40 degrees out. Drinking warmed drinks means I drink less volume of water, but the warm liquid is more soothing to my throat. Plus, eschewing black tea (which doesn't resteep well) and favoring green tea, runa, matte etc., I can keep adding to my thermos hot water, different teas, flavors, ginger, lemon, honey, sangria, etc. to the same thermos and have an ongoing mixture of awesomeness. — I like to bring teas that meld well together as I tend to keep adding hot water and more tea bags to my Hydro Flask throughout the day and night.",
      },
      {
        name: "Cooling Towels",
        notes: "These things are remarkable. And cheap, and small and so, so wonderful to use.",
      },
      {
        name: "Cool-down towels - YCNHE",
        notes:
          "This $5-$10 purchase could save your life, or that of another. Consider keeping one in your camp's medical kit too, and make sure it's pre-soaked and kept ready to use. You can cool someone down who is close to heat stroke. (Witnessed!) And even if you don't have an extreme situation, they are just so darn awesome and cooling, especially in the high afternoon (2-4 pm) time. Plus, you can share it with others and help people out who are suffering with the heat. These things are remarkable. And cheap, and small and so, so wonderful to use. — Definitely write your name with a sharpie on your cool-down towels. You may see them again. You may not.",
      },
      {
        name: "20 washcloths - PRO TIP",
        notes:
          "Bring two or three washcloths for each day you'll be on playa. I use baby wipes for nether regions and feet and sometimes to do a first-round of dust removal with baby wipes. But the feeling of a warm cotton washcloth on skin is infinitely more luxurious to me. I have a bowl in my tent dedicated to being my wash bowl, I keep water in my tent (that usually warms up during the day, or, if need be, I'll heat up some water with my JetBoil) and I add a very small amount of already diluted Dr Bronner's soap. Then I wash myself with the washcloth, top to bottom ... and when I'm done, that washcloth is done: into the dirty clothes hamper. Small investment, great result. Trust me on this one! Thinner washcloths are better than thicker ones here. Cheaper washcloths are better for this purpose than plush ones. — This is a PRO TIP! Cheaper washcloths are better than thick ones for this purpose.",
      },
      {
        name: "Dr. Bronner's soap",
        notes:
          "A small amount; dilute it. — If you've never used Dr B, note that it's meant to be used diluted. I dilute mine about 20:1 and that works fine.",
      },
      {
        name: "Larger bottle to dilute Dr Bronner's soap",
        notes:
          "I don't like to get soaped up at the playa, and being soapy requires more water to rinse it off. No bueno. I use a very diluted amount of Dr Bronners added to my warm sponge bath water and this works really well for me. Plus, the playa dust keeps us all remarkably clean. This might be hard to believe, but you'll come to understand it experientially. The dust pulls oil and sweat off of you and leaves you clean ... in a dusty sort of way.",
      },
      {
        name: "Bowl for sponge baths",
        notes:
          "Every day, I do at least one full-body sponge bath. To do this, I bring a bowl that is dedicated exclusively to my sponge baths and washing my face. The bowl needs to be big enough to accomodate about a pint of water, a washcloth and both my hands in it without spilling over. Also a good flat bottom helps stabilize the bowl in my tent.",
      },
      {
        name: "In-tent water container",
        notes:
          "The camps I have been with provide water for the whole group and seriously discourage people from bringing their own water in disposable 1-gal plastic jugs. Still, I need to have my own water supply at the ready. My solution: I bring a 1/2-gal water container that I fill up from the camp source. This way I always have my own in-tent water supply for sponge baths, tooth brushing and making a quick cup of tea or some soup.",
      },
      {
        name: "Plain white vinegar",
        notes:
          "Many people use vinegar to wipe down their skin and neutralize the alkaline (and burning) properties of playa dust. Cheap white vinegar is fine in this case. Some people put it on their baby wipes and use it that way. I personally don't use a lot of it as I favor a sponge bath with warm water, a fresh wash cloth, a dash of diluted Dr Bronner's soap and just a splash of vinegar for cleaning. Some people prefer witch hazel over vinegar and say it works better — grocery stores in Reno",
      },
      {
        name: "Empty spritz bottle for vinegar solution",
        notes:
          "Vinegar full strength just smells like lots of vinegar to me, and while I drink vinegar (enthusiastically and regularly), I don't like the smell of vinegar all over my body. I like to spritz it on my skin and wipe it off or, better yet, mix a little it in with my sponge bath water. Some people prefer lemon juice. — For those of us who don't want to smell like vinegar ...",
      },
      {
        name: "A camping and/or regular towel",
        notes:
          "You may be so lucky to have in your camp--or have a generous neighbor who has--a shower. Showers are great. Being wet and cold with the wind whipping about you (yes, it's windy there) is not. Bring a towel. Drying in the sun may sound lovely, but it really can be windy; and wind on your wet body will probably mean that you're cold. — Even if your camp doesn't have a shower, bring a towel anyway. You never know if a neighbor might be generous with their shower.",
      },
      {
        name: "Solar shower bag",
        notes:
          "I hesitate to add this item, and I personally have yet to bring a solar shower bag because 1) my camp has usually provided showers or 2) I didn't  shower while on playa, choosing instead to sponge bathe once or twice a day (which I find quite refreshing.) The most important thing you need to know is your camp's policy regarding showers, water use and grey water disposal. E.g. YOU might be thinking of taking a shower a day, but the camp might be allotting you and everyone else 1 gallon of personal water use per day. So your desire to shower could impact your camp's total water supply and your camp's ability to handle grey water. You have to ask about this issue. And you have to get permission about your water consumption and grey water creation. This is very important. Do not make ANY assumptions about how much water you can use, nor about how much grey water you can personally generate by a solar shower. (Same goes for electricity and any appliances you are bringing. You've got to ask about your intended uses and loads on the system and camp's resources.) — Remember, showers equal greywater. How is GW being handled at your camp? Don't assume it's okay to shower. Ask first.",
      },
      {
        name: "Hand sanitizer, travel size x3",
        notes:
          "I use hand sanitizer only at festivals and with porta potties, and even then, sporadically. Having a small sample size on hand in your bag can be helpful. Adjust your purchases and use according to your comfort and values around this product.",
      },
      {
        name: "Wipes, travel packets",
        notes:
          "I don't care for the smell of general baby wipes generally, so I get a cucumber scented one. If you're a guy or a bigger-bodied person, get the extra large baby wipes, the adult-sized ones. — Wipes are a product where quality counts. Whether you're using them for general cleansing or for the portos, go for the better quality ones.",
      },
      {
        name: "Extra roll of toilet paper",
        notes:
          "Sometimes some portos have the TP replenished through the night; sometimes they don't. Especially for women, always carrying extra TP can be quite useful. — Home supplies",
      },
      {
        name: "Pee jar for your tent",
        notes:
          "Your call, but colored (not clear) plastic is preferable for my tastes when it comes to pee jars. :-) This may not sound appealing, or something you think you'll need, but bring one anyway. And, seriously, if you're really cold at night and have to pee, pee! Too many nights I stayed in my sleeping bag and didn't want to get out of my warm bag to pee. From what I understand, your body has to work harder (and it loses heat) when it has to keep extra urine inside of you warm. So, get it out of you. And then get back in your warm bed. For women, I recommend a pee jar with a large opening that you can squat over. (And I recommend putting a pee-jar dedicated towel or cloth down before using it. Just sayin') The type of pee jar I've been using over the last few years is this coffee jar in the \"sources\" column. (I know someone who drinks this coffee, and I ask her to save a jar for me each year.) Guys, the large Tropicana-like juice jars seem to work well for this purpose. — Ladies, these Maxwell House plastic jars work great. Find someone who drinks this coffee and have them save the jars for you.",
      },
      {
        name: "Small ziploc bags",
        notes:
          "You can't drop your baby wipes in the portos. Many people carry small ziplock baggies in their bag in which to put used wipes. I'm one of them, and I recommend getting small colored plastic ziploc-like bags in which to put used wipes. — These colored ziplock bags are great for your used wipes when at the portos.",
      },
      {
        name: "Ready-to-go porto/toilet kits",
        notes:
          "One thing I do is create ready-to-go toilet/porto kits, consisting of a small ziploc bag, toilet paper, and a baby wipe in a small colored ziplock bag. I make up a bunch of these right before heading out to the playa. While the portos are refilled with TP often, they aren't always refilled. I can dispose of any used wipes in the ziploc bag it was first in. I like to grab one or two and toss them in my backpack or bag when I head out. Make extras to gift deep into the night at the portos. And, really, if it didn't come from your body, don't put it in the potty. #Seriously!",
      },
      {
        name: "Emergency toilet",
        notes:
          "Bio-gel emergency toilets for extensive rain storms and/or what alpha conditions. I haven't purchased one yet, but it sounds like a good idea. I have been at the playa when it has rained for a brief time. All vehicle movement is shut down and your bike becomes useless in a matter of minutes. An extended rain would mean the trucks couldn't get in to service the portos or that you couldn't travel to the portos (as the \"dust\" turns to a cement-like, sticky, clumpy substance that adheres to your shoes, millimeter by millimeter. — What do you do if you can't get to the portos? Rain shuts the city down.",
      },
      {
        name: "Sunscreen",
        notes: "I don't use sunscreen. If you want it, bring it.",
      },
      {
        name: "Face lotion / oil",
        notes: null,
      },
      {
        name: "Bring other items you need for your bits! And your pleasure.",
        notes: "Life, sex, whatever you need ...",
      },
    ],
  },
  {
    name: "Day Clothes",
    items: [
      {
        name: "Cargo pants/cropped or shorts ... with pockets - 3",
        notes:
          'You\'ll wear many clothes once, twice, three times. Don\'t think "day = outfit;" instead, think "pieces = layers = outfits."',
      },
      {
        name: "Summer tops / T-shirts",
        notes: null,
      },
      {
        name: "Skirts",
        notes: "Men, adjust per your needs ... or get a utilikilt. Great options abound on etsy.",
      },
      {
        name: "Summer dresses",
        notes:
          "Ladies (and men wearing dresses), make sure you can get on and off a bike with ease and that your inner thighs will be protected when riding your bike. Chafing is no fun.",
      },
      {
        name: "Linen shirts, long sleeves",
        notes:
          "Long sleeve linen shirts over a tank or tee. Great for keeping the sun and dust off! One of the best day-time outfits to wear, imo. Also, if you cover your arms or legs with linen, you probably don't need sunscreen there, which means your skin can breath better.",
      },
      {
        name: "Something easy for mornings / in camp",
        notes:
          "It can be cold in the morning but then it warms up quickly. A soft robe or an easy layer of warmth for the mornings is nice to have around.",
      },
      {
        name: "Long necklace, chain or belt for attaching items / retractable reels / clips / large safety pins / carabiners",
        notes:
          "I like to carry some small items I need often around my neck, e.g. clip-on lip balm, carabiner, a small LED light, a pen knife. You might be a utility belt or festival belt kind of person and therefore might find this approach redundant. One way or the other, there are items you'll want quick access to on a regular basis (without having to dig in your backpack or bag).",
      },
      {
        name: "Hat",
        notes:
          "Be certain your hat can stay on your head in a dust storm ... without you holding on to it. If you're riding your bike, or even just walking, a gust of wind comes through, your hat could be off and rolling. (I no longer bring a day hat, personally.) If you burn easily, you may wish to figure this one out. Don't underestimate the gusts of wind. Chin straps, while perhaps not as sexy, are certainly sexier than chasing your hat as it rolls away in open playa. A lost hat is MOOP ... and it's a lost hat.",
      },
      {
        name: "Shade umbrella (if you're super sensitive to sun)",
        notes:
          "I've yet to bring one myself, but I'm always happy to stand underneath someone else's when they have one! These things are great, though perhaps a bit cumbersome. Depending on your ability to handle heat and sun, you may or may not want one of these.",
      },
      {
        name: "Jewelry",
        notes:
          "I never/rarely/hardly ever wear jewelry, so I have nothing to offer hear other than this: If something is sentimental and/or of value to you, you're probably best leaving that jewelry or item at home. Plus, I usually get gifted so many necklaces and other jewelry on playa that I rarely get around to even finding the bag of jewelry I packed. You'll probably receive a lot of bling too.",
      },
      {
        name: "100% silk, cotton or a light wool, several",
        notes:
          "Some people advocate for dust masks and I've tried all sorts of options. I like using a silk scarf or light wool scarf, though I've recently become a fan of the stretchy cloth dust masks found on Etsy and other places. The scarves I usually pick up at thrift stores.",
      },
    ],
  },
  {
    name: "Night Clothes",
    items: [
      {
        name: "Wool pants, stretchy",
        notes:
          "I have a pair of thick stretch wool leggings. I bring them every year and wear them at night, for sleeping in, around in the morning when it's cold. And it gets cold. Folks fear the heat. I say fear the cold. — Soft, thick wool pants. Yum. You can sleep in them, wear them on chilly mornings when you rise early to see the sunrise, and more.",
      },
      {
        name: "Skirts - soft, lush, comfy",
        notes: "I love wearing skirts on the playa. Take note: they make for easier use of the portos, too!",
      },
      {
        name: "Leggings; knee-highs, tights",
        notes:
          "Various types for warmth, layers, fashion. Skimp not on your merino wool and base layers! — I like wool leggings or tights for an extra layer of warmth that isn't so bulky.",
      },
      {
        name: "Whatever you want for your bottom layer",
        notes: null,
      },
      {
        name: "Hat(s)",
        notes:
          "Think warmth, decor, lights and visibility from a distance. And if you plan on being on a bike, your hat also needs to be able to handle a gust of wind and stay on your head! Day or night.",
      },
      {
        name: "Gloves and wrist warmers",
        notes:
          "Fingerless gloves are great. Wrist warmers, especially at night and when riding a bike, are great! You can buy them or make them. Sometimes I buy gloves at thrift stores and cut them to make fingerless gloves. — Wristwarmers are one of my secret weapons for staying warm. These long ones are extra toasty.",
      },
      {
        name: "Jewelry & accessories",
        notes:
          "I aim to bring only jewelry items and accessories that I know go with an outfit, but I'm not a big costumer and I don't accessorize much in the default world, so take my advice with a grain of salt. Accessorize as fits your personality. Some people pack specific accessories with specific outfits and put everything for one outfit in one ziploc bag; that way everything is together and they don't have to think as much -- or search through their tent -- to find what they want.",
      },
      {
        name: "Heavier coat",
        notes:
          "Check the weather forecasts before you go. You always need layers, warmth and a coat ... beyond what you could even possibly imagine. Some years (and nights) it's frightfully cold at night; other years (and nights) it can be balmy and warm. You can't put on what you didn't pack. Bulky coats can be a challenge though to take on and off, and on and off, and on and off. Many people get \"spirit hoods\" and other hooded items to help keep their necks and heads warm. I am still searching for the perfect playa coat, but I won't be bringing anything super bulky anymore. I aim more for layers and wool to stay warm rather than a big heavy coat.",
      },
      {
        name: "Vest / Chest Layer",
        notes: "I don't bring vests, but many people do. They can help with layers and warmth.",
      },
      {
        name: "Light coat",
        notes:
          "Aim to bring layers of different weights and warmth value. Try not to bring too many items that are in the same fabric weight. A light coat is a good thing to pack. If it's fuzzy, cozy and comfy, all the better.",
      },
      {
        name: "A bathrobe",
        notes:
          "Some people swear by a super-luxe soft bathrobe as their night-time and cold weather wrap. Get one at a thift store and bling it out with some faux-fur trim if you want. This item could also function as your light coat option.",
      },
    ],
  },
  {
    name: "Footwear",
    items: [
      {
        name: "Uggs boots (or boots with real wool inside)",
        notes:
          'Highly recommended! Great for many uses; it\'s always good to have warm, warm options for your feet, and as Uggs are woo on the insidel, you can actually wear them in the day, too, as they "breathe." — Your closet if you have an older pair. They will get playa-ified, so bringing a brand new pair is risky, unless, of course, you want playa-colored, brand new Uggs.',
      },
      {
        name: "Doc Martens, hiking boots, or similar",
        notes:
          "I bring a pair of Docs or hiking boots for sturdy support, and especially for camp build and packdown days. — Make sure they're well-molded to your feet and worn in.",
      },
      {
        name: "Slip-on shoes with support",
        notes:
          "Having shoes that come on and off with ease yet have support is a big plus. Crocs are great here, too Laced up shoes require a lot of commitment and many camps and interactive spaces will be no-shoes-zones that require taking your shoes on and off.",
      },
      {
        name: "Flip flops",
        notes:
          "Nice to have. Some people live in them. Not me. They don't have nearly enough support. I feel exhausted wearing flip flops all day long on playa.",
      },
      {
        name: "Night outfit shoes or boots",
        notes:
          "They still need to pass the biking and long-distance walking tests. Err on the side of comfort and walkability would be my advice when it comes to footwear.",
      },
      {
        name: "Bare feet",
        notes:
          'I love-love-love the feel of playa dust on my feet and often walk barefoot during the day, especially inside my camp or village. I tend to do this more toward the end of the week when the playa "crust" is pulverized and turns into soft dust. If you do the same, wash your feet very well before putting on shoes.',
      },
      {
        name: "Socks, variety",
        notes:
          "Socks are a very important part of playa outfits. Not just for style but because they provide extra cushions for your feet and they protect your lower legs from chemical burns from the alkaline dust. I like to bring light-weight, tall, cute socks; smart wool socks (or similar) in several layers and heights, thick warm wool socks for sleeping and cold nights out (alpaca); and thinner wool socks. Remember, wool breathes. I don't bring many cotton socks. — Remember, wool breathes.",
      },
      {
        name: "Tights & fishnet hose",
        notes:
          "Tights can provide an extra layer of warmth, especially fine merino wool tights. Some people love wearing fishnets; they're certainly not a necessity, though they are functional and sexy ... and that counts for something! — Fishnet hose can help create a layer of protection on your skin when you're sitting, especially during the heat of the day.",
      },
      {
        name: "Leg warmers, thigh highs",
        notes:
          "Lower leg warmers, furry leg coverings and such are more functional than you might think. They provide warmth for your legs and feet, protect your legs from too much dust and cover tennis shoes that make for easier and more comfortable travel, all while looking stylish. I don't own a pair and have never had a pair of furry leg coverings, but I'm kind of talking myself into getting a pair. Maybe. — https://www.etsy.com/listing/91132126/customizable-furry-leg-warmers-fluffies?ga_order=most_relevant&ga_search_type=handmade&ga_view_type=gallery&ga_search_query=furry%20leg%20warmers&ref=sr_gallery_5",
      },
    ],
  },
  {
    name: "Transportation",
    items: [
      {
        name: "Distinct large labels for bins & bulky gear",
        notes:
          "Large, color-paper labels with your name, playa name, phone #, camp name and address printed on them. Labels are attached to the top and two sides of each bin. If all the labels are visually distinct and consistent with each other, it makes it easier to clump and lump them if they're being pulled off -- or put on -- a truck. — I label my bins also as, e.g 1 of 4, 2 of 4, etc.",
      },
      {
        name: "Extra duffel bag",
        notes:
          "An extra duffel bag makes packing out easier so that you don't have to pack your suitcases and bins so tightly and neatly as you might have done on the way in. Pre-label it with your name and phone number. — Pre-label your extra duffel bag with your name and phone number.",
      },
      {
        name: "Bike",
        notes:
          "You need a bike. Especially if you're a virgin. If you're been to BM in recent years and choose not to have a bike, that's an informed choice. As a virgin, you MUST have a bike. Get a fat tire, if you can swing it. No need for gears. Upright riding (beach cruisers) are often more enjoyable to ride on the playa. — Rentals are easier, imo. Some people like to get their own bike.",
      },
      {
        name: "Word lock (cable and lock)",
        notes:
          "Combination locks are best; never use a key lock on playa! Your lock is less about preventing theft and it's more about preventing accidental confusion of your bike and another's bike. — Using your bike lock consistently is key.",
      },
      {
        name: "Front light",
        notes:
          "You need a good front bike light for when out in less populated areas where there is less light, especially deep playa. — Leave any high-end bike gear and lights at home. (Playa dust corrodes electronics.) You need the light for deep playa riding.",
      },
      {
        name: "Decoration",
        notes:
          "It helps to make your bike visually distinct from a distance; both day and night. — Home, thrift stores, whatever you want to create. I often get a small stuffed animal from a thrift store and adhere it to the front handle bars.",
      },
      {
        name: "Lights",
        notes:
          "Bring lots, lots, lots ... and backup. It can seem a better choice to go with cheap lights, but the desert in harsh on electronics and gear. Cheap stuff often breaks, falls off your bike or doesn't work. Bring back-ups or get better-than-the-cheapest lights. — Quality lights last. Cheap lights don't.",
      },
      {
        name: "Durable label for bike",
        notes:
          "On your bike tag, put your playa name and/or your name, your camp name and your camp location, e.g. 7:40 & A. Put your tag in an easy-to-see location on your bike. It may be the thing that helps a lost bike get returned to you. — DIY",
      },
      {
        name: "Basket",
        notes:
          "A deep basket with smaller holes is better than a shallow basket with large holes (the playa can be bumpy). — These collapsible fabric baskets are a great idea.",
      },
      {
        name: "Bike seat cushion or wide, supportive seat",
        notes:
          "The playa can be bumpy, see above. The add-on cushions don't work that great in my experience. Get the most comfortable and widest bike seat possible. — This is a bit overkill for some. For others, it may be a butt saver.",
      },
      {
        name: "Small bags/purses to clip on to bike basket",
        notes:
          "I like to bring small purses/bags and clip them on to my bike basket for easy access to small items that can get buried in a backpack. — Thrift stores are great for finding these small bags. So many options!",
      },
    ],
  },
  {
    name: "Bags",
    items: [
      {
        name: "Festival belt with pockets, carabiner connections, retractable cords, etc.",
        notes:
          "Check out the many varieties. Especially during the day when carrying a backpack means having something against your skin, a festival belt can be quite useful. At night, too, they're great for being less-burdened by a backpack. I lean toward overpacking, so I usually have a backpack with me. :-) Personally, after attending dozens of regionals and The Event in the Desert, I find that I don't use festival belts, and I've probably purchased and later gifted at least half a dozen of them. It's not a look I like on me, though it's a look I like on a lot of other people (women and men), and they can be really useful and practical. I use a small over-the-shoulder bag and pockets, which is not as useful and practical, but I feel more comfortable with it. There are many options in this category.",
      },
      {
        name: "Carabiners",
        notes: "In miscellaneous sizes. — I always pack a few of these carabiners.",
      },
      {
        name: "Retractable reels",
        notes:
          "Great for lip balms, small hand sanitizers, lighters and anything small that you need to access often. — Retractable reels can be quite useful to help keep you from losing small items you often pull out of your bag .",
      },
      {
        name: "Backpack/stuff sack",
        notes:
          "People have very different relationships to their stuff, bags, provisioning and what they carry on them. It's all good. I like to bring to the playa a span of options of sizes and types of bags.",
      },
      {
        name: "Backpack with pockets/zones",
        notes: "I like options.",
      },
      {
        name: "Small over-the-shoulder bag",
        notes:
          "I find having a small over-the-shoulder bag with my most-accessed items quite helpful. I then use a backpack for larger and/or less-accessed items.",
      },
      {
        name: "Small texturally distinct small bags",
        notes: "... so that I can find things by feel in my backpack. — Home supplies and thrift stores.",
      },
      {
        name: "Extra ziplocs in the full range of sizes",
        notes:
          "Sandwich, quart, gallon, XL, XXL, XXXL etc. - explore the world of ziploc bags! These types of bags are, imo, a product category where brand reputation vs generics can make a big difference. Quality counts here. — FTW!",
      },
      {
        name: "Extra duffel bag for packing out",
        notes:
          "Packing down your belongings might be happening during a hurried or exhausted time and all the care that went into carefully packing your bags to go to Burning Man might not be available for pack down. An extra duffel bag can help here! Make sure it's pre-labeled with your info! — An extra duffel bag can make pack down so much less stressful.",
      },
      {
        name: "Sturdy MOOP bag",
        notes:
          "You will find MOOP and you will pick it up (why wouldn't you!). Putting MOOP in your backpack or pocket may not always work out, so consider a dedicated MOOP bag or always having a ziploc bag on hand for MOOP. I think the Earth Guardians camp still gives out MOOP bags. They also have a DIY site if you want to make your own. — http://earthguardians.net/2017/06/10/make-your-own-moop-bag/",
      },
      {
        name: "Lip balm",
        notes: "Day and night! — YCNHE - You can never have enough.",
      },
      {
        name: "Baby wipes and a small ziploc with toilet paper",
        notes: "Use the ziploc baggie to put your used wipes in and bring them back to your camp for proper disposal.",
      },
      {
        name: "Goggles",
        notes:
          'Never leave camp without goggles or sunglasses ... regardless of the current weather conditions. While dust storms usually happen later in the day, I\'ve encountered them at sunrise, at 10 am, and all hours of the day. There really is no "usual" for a landscape as hostile and challenging as the Black Rock Desert. — Never, ever leave camp without eye protection. — https://www.amazon.com/gp/product/B000XYP8O6/',
      },
      {
        name: "Bandana/neck scarf",
        notes: "To cover your nose and mouth in a (sudden or ongoing) dust storm",
      },
      {
        name: "Sour or xylitol candy, artistinal salt or Riccola cough drops",
        notes:
          "Something to get your saliva going to moisturize your throat. Saliva is critical to your health. Keep it flowing. — How can you go wrong with Ricooooola cough drops? — http://www.amazon.com/gp/product/B002T5EUQY/",
      },
      {
        name: "A cup on a carabiner",
        notes:
          "People will offer you drinks, more 'n likely. But they won't offer you red plastic cups, a dish they have to wash or trash that could become moopy. Always carry an extra cup on you. It's hospitable to accept the drink when the offer feels right, and who knows who you might meet and what fascinating conversations you might have when you do.",
      },
      {
        name: "A small or collapsible mug/bowl",
        notes:
          "You never know who is going to offer you food. You should assume they won't have a plate or bowl for you. — These squishy bowls pack well and are super useful. They could be used for food or drink. — http://www.amazon.com/gp/product/B001G6WBB8/",
      },
      {
        name: "A spork or small utensils",
        notes:
          "You could eat gifted food with your fingers, and that's cool. A spork is a nice alternative to fingers, if that's more your speed. — I like to keep a spork in my out-and-about bag, though I use real utensils when back at camp. — https://www.amazon.com/gp/product/B00L29FLC0/",
      },
      {
        name: "One layer for warmth",
        notes:
          "Could be a scarf, a hat, gloves, a neck warmer/gator, wrist warmers ... just have something on you that in case you're out when the sun starts to dip or if there is a temp dip during the day, you have something to help warm you up.",
      },
      {
        name: "A little something to eat",
        notes:
          "A pack of almonds, a fruit cup, some jerky, a single-packet of olives ... bring something. It's unwise to assume you'll only be gone from camp for a little while. Even the simplest trip to do the simplest errand can end up becoming a day-long adventure on playa. Be prepared. — I like these single-pack olive snacks. Lots of people pack carby snacks. Think of savory snacks, too!. — https://www.amazon.com/gp/product/B0727WG6W2/",
      },
      {
        name: "Lights on your backpack or festival belt",
        notes:
          "You never know how long you'll actually be gone from camp. Always have some light on you. — Small, effective, clip-on lights that are durable. These are winners. — https://amzn.to/2KTnsdP",
      },
      {
        name: "Water or tea",
        notes:
          "Something to keep you hydrated always, all ways, ALWAYS. Never leave camp without something hydrating to drink. Well, maybe for a quick trip to the portos, but even then... You might want to venture off to hear some nearby live music or dance at an afternoon disco. Best to be prepared.",
      },
    ],
  },
  {
    name: "Food & Drink",
    items: [
      {
        name: "Plate with curved edges to keep any food liquid from spilling on the playa.",
        notes:
          "I often use a chip-and-dip plate for eating meals when camping. Any food that is soupy or wet goes in the dip area, and the lipped plate keeps food from spilling onto the precious playa.",
      },
      {
        name: "Paper plates",
        notes:
          "It's also totally ok to bring paper plates, though for the love of god, no plastic utensils please. (Real utensils are easy enough to wash ... and they are so much more civilized!). Grey water is a nasty aspect of life on the playa and the fewer dishes washed, the less grey water, theoretically. — It's not a sin to bring paper plates.",
      },
      {
        name: "Distinct silverware - fork, knife, spoon",
        notes:
          "Because sometimes you may put your utensils down and forget where you left them, put your name on your personal silverware too! — It is a sin to bring plastic cutlery, though.",
      },
      {
        name: "Several small well-marked cups & bowls",
        notes:
          'Around camp, I keep some cups and bowls for my personal use, both for meals and to use inside my tent. I mark all of my gear with my name and with a splash of irridescent colored prism tape so that my stuff has "a look." — I love these little dipping bowls as my smaller bowls and bring a few. They work for so many things.',
      },
      {
        name: "Cloth napkin(s)",
        notes:
          "Less trash to pack out. And that's always a good thing! — If you don't have any, they're easy enough to find at a thrift store.",
      },
      {
        name: "Multipurpose spoon-fork",
        notes: null,
      },
      {
        name: "Mug on a carabiner",
        notes: "Some people use a mug with a screwtop lid plus a handle for a carabiner.",
      },
      {
        name: "Small bowl",
        notes: null,
      },
      {
        name: "Single-serving snacks",
        notes:
          'E.g. nuts, olives, "canned" peaches. Single serving foods are easy to throw in a back pack. — I love these little nut-butter single serve packs. They\'re great for a bit of fat, carbs and protein any time of the day.',
      },
      {
        name: "Some form of hydration",
        notes:
          "Warm tea, water, flavored water ... I'm less a fan of drinking lots of water (as it supporst extracellular but not much intracellular hydration) and more a fan of 1) quality salt,  2) warm teas and 3) reduced alchohol consumption.",
      },
      {
        name: "Jetboil (or similar) & sufficient fuel",
        notes:
          "I always want to be able to make my own hot water. Unencumbered. Not waiting for anyone or a stove burner to open up in the camp's kitchen. I use warm water daily for sponge baths and hot water for tea. I also make pho often. So, for me, a Jetboil is a critcal item. And I'd offer that for the warm water for your sponge bath, that alone makes this an essential item to pack. — Love my JetBoil!",
      },
      {
        name: "Small pan for cooking",
        notes:
          "Sometimes I simply want to heat something up quickly without going into the camp kitchen. — Home supplies",
      },
      {
        name: "Cooler",
        notes:
          "Some people bring both a food cooler and drink cooler. I rarely drink cold beverages and find the bit of melted ice water at the bottom of my cooler sufficient for my ice-cold drinks, so a second cooler isn't my schtick. Whatever you do: invest in best quality cooler you can afford. — A marine cooler is what you're looking for, if you can afford it. It's probably worth it's weight in saved ice-bag sales",
      },
      {
        name: "Cooler for dry ice -- requires research and knowledge to use",
        notes:
          "Getting ice, while an adventure, can be a hassle. And if you arrive for build week, no ice is for sale for the first few days. One option to reduce your need to purchase ice is this: Use one cooler for dry ice. Get some empty plastic bottles, fill them partially with water and put them in the dry-ice cooler. Once these bottles are frozen, place them in your food cooler. You can rotate the bottles of melted ice back into the dry ice cooler and keep the cycle going.",
      },
      {
        name: "Bike basket or cart for when you purchase ice from Arctica and have to carry/cart it back to your camp.",
        notes:
          "If you're with a camp of any size, there will probably be a cart or wagon of some sort that people use for doing ice runs to purchase many bags of ice for people back in your camp. You may be out and about and just get a bag or two for yourself. One way or the other, you have to carry this ice back to your camp and cooler. Bike baskets sometimes kinda sorta work. Carrying ice by hand is tough! (Not fun to have that much ice against your skin. You can use a large bath towel to wrap a couple/few bags.) And, you may well have a wagon, like I said. But if you have a wagon and can bring it with ease, do so. — These carts are becoming festival must-haves.",
      },
      {
        name: "Rack to elevate food in your cooler",
        notes:
          "I use a plastic-covered wire rack to elevate food that I don't want smooshed on the bottom of my cooler or drowned in cooler water. — Make sure your rack fits in your cooler!",
      },
      {
        name: "Clean/unused 3-gal ziplock bags",
        notes:
          "I put my ice in these super-large ziploc bags to minimize the melted water at the bottom of my cooler. Plus the melted water in the bags is pretty clean and it's friggin' cold, so it can be great for a cool-water sponge bath in the heat of the afternoon. — It's so great to have most of your ice melt into this bag rather than into the bottom of your cooler!",
      },
      {
        name: "Blocks to raise up cooler off the ground",
        notes:
          "I got this tip from HP Logsdon: I would suggest adding a couple 2x4 blocks (e.g., common wall studs) to that. Wood is a great insulator, and it can have a number of other uses in different situations. If one goes to Lowes or Home Depot, a typical 8ft long 2x4 should only cost a few dollars, and they are more than willing to cut them down to length in store.",
      },
      {
        name: "Cloth cover for cooler if outside a vestibule and not protected",
        notes: "If your cooler is outside a vestibule or is not covered in a shaded area all day, cover it with cloth.",
      },
      {
        name: "Water-tight containers, e.g. Tupperware",
        notes:
          "They're bulky for packing but good-quality water-tight containers are great for storing lettuce and other tender veggies and fruit I might bring ... though I don't bring much food that is tender. Just sayin'. (I do bring romaine lettuce for sure!) — Make sure the lids fit on really well!",
      },
      {
        name: "Clips to close opened food bags",
        notes: "Various sizes and strengths. Clippy things have multiple uses.",
      },
      {
        name: "Plastic bin for dry and canned food, and drinks not yet placed in the cooler",
        notes:
          'I use my shipping bins for storing my dry food. After I take my items out of the bins, I use them for dry food storage, drink storage and as a table in my tent. Reorganize your gear as soon as you can to place **like with like** inside your tent. You\'ll appreciate yourself as the week goes on. — These 27-gal black bins with yellow lids are fondly called "Burner Bins" in my neck of the woods.',
      },
      {
        name: "Apples, 5-7",
        notes:
          "Know your apples. Buy a few apples you love rather than a bag of crappy apples you don't love. Me? I love honeycrips, fujis and galas!",
      },
      {
        name: "Clementines , a bag",
        notes:
          "They peel easily, don't have seeds and have little pith. Tasty, refreshing and not very moopy. Chill them in your melted cooler water at the bottom of your cooler for extra deliciousness.",
      },
      {
        name: "Red radishes, x2",
        notes:
          "I get two packs and cut the greens and wash them in Reno. Radishes are hardy and can be thrown into a backpack inside a ziploc. They have a lot of water content and they're spicy so they have some punch! Add a little artisanal salt and they're even better. They can get banged up and they're still edible at the end of the week.",
      },
      {
        name: "Romaine lettuce, 3-pack",
        notes:
          "Oak leaf and other lettuces bruise too easily. Romaine is great, especially if you get the three packs that are mostly deMooped and don't have all the extra leaves on them. If I can swing it, I'll put this lettuce inside a tupperware-like container in my cooler.",
      },
      {
        name: "Plums - several",
        notes: "Hardy enough to handle a cooler, juicy, flavorful; and they create only a little moop.",
      },
      {
        name: "Smoked fish, 3-4 sealed packages",
        notes:
          "I bring several packs of smoked fish such as mackeral and trout; and my latest discovery is pickled (not salted) anchovies in the refrigerated fish section. Fabulous. For me, the fish provides tasty protein without requiring any cooking. Anything that takes time to cook probably isn't going to happen when I'm on playa. (Other people are very into cooking and meal prep.) My camp collaborates to provide a warm dinner each night, though one year I missed almost every single meal and I was fine. I do keep cooking to a minimum (other than heating water for pho!).",
      },
      {
        name: "Pickles",
        notes:
          "Several jars, different flavors. Save the juice to drink. If you don't want the liquid, someone else most certainly will!",
      },
      {
        name: "Pickled & fermented vegetables, a couple jars",
        notes:
          "Okra, sauerkraut ... anything pickled or fermented is good and very satisfying on playa. Drink the liquid when done or offer it to someone else.",
      },
      {
        name: "Hard salami, 2",
        notes:
          "If you want to bring this item, which I always do, you'll want to purchase it in a hermetically sealed package, or you have to place salami in an airtight container, as cooler ice melts and water ruins meat. Sad. — The Olli brand works well because the packaging doesn't allow water to seep in. They now have this super-cute pack with \"bite-size\" salami bits.",
      },
      {
        name: "SALT",
        notes:
          "Quality salt = electrolytes. Tasty salt = easier to consume. Tasty, quality salt --> happier, healthier you. Piran sel gris from themeadow dot com. — https://themeadow.com/collections/our-salt?filter.p.m.custom.bytype=Sel+Gris",
      },
      {
        name: "Prunes",
        notes:
          "You need to keep your bowels moving to be comfortable for over a week. Festivals, stress, using a portopotty and a change in diet can affect you. Bring something that you know will keep your bowels moving in a healthy way. Whatever that is for you -- prunes, a certain supplement or pill, or some other food -- bring it. And don't wait until you're slowed down or blocked up. Start using this elimination aid the first day you're on the playa, or sooner, depending on your body and needs. — Use what works for you, though neglect not this tip!",
      },
      {
        name: "Coconut oil",
        notes:
          "Mostly for your hair and body; you can also add it to drinks for healthy fats and energy. Coconut oil applied in ridiculous quantities can actually make playa hair smooth, silky and combable, though playa hair is much sexier than smooth, straight hair. (Use the coconut oil for when you're back at the hotel in Reno, showering and removing a week's worth of dust from your hair.) — Use the coconut oil for when you're back at the hotel in Reno, showering and removing a week's worth of dust from your hair.",
      },
      {
        name: "Phố or miso soup, lots",
        notes:
          "I love the Mama Phố soups. With the big bowl, I'll often go around and offer people sips. Just a bit of salty, warm soup can be very satisfying. I eat/drink phố morning, noon and night when I'm on playa. — I eat/drink phố morning, noon and night when I'm on playa.",
      },
      {
        name: "Potato chips, 2",
        notes:
          "Salty, satisfying, love 'em. Great quick snack. — Close that bag up real tight when done. Bring bag clips",
      },
      {
        name: "Fruit cups with liquid, two 6-packs",
        notes:
          "Fruit cups -- canned peaches, mandarine oranges, etc. -- are something I would never eat 50 weeks out of the year. But on playa ... they can be the perfect thing at the perfect time! I pack them in my backpack too! — Keep some in your cooler for an amazing little something at those moments when you desperately need to eat something but don't know what to eat and have no energy to do anything requiring much thinking.",
      },
      {
        name: "Olives, single packets, 6",
        notes:
          "Wee bits of tastiness in a single-serving. I like Oloves; they have many tasty options. — Fat, salt, flavor. What's not to love?",
      },
      {
        name: "Nuts, trail mix - single packets, 20",
        notes:
          "I love the single-serving, ready-to-go packs of nuts from Trader Joes. I bring a lot of them to the playa! A lot! They're super-easy to toss into a bag or pocket and are often just enough to tide me over, plus the fat content of the nuts helps satiate hunger. — Trader Joe's has great single-pack nut snacks. There's a TJs in Reno.",
      },
      {
        name: "Jerky",
        notes:
          "I often buy the jerkey ahead of time, pack pieces of it in small ziploc bags and have them at the ready for \"single-serving\" snack pack. — I don't buy too much jerky as dried meat isn't that enjoyable day in and day out. A couple packs, yes.",
      },
      {
        name: "Sour candy packs or xylitol candy/gum",
        notes:
          "Salivation. Sour food and xylitol create salivation in different ways, but they both help your body produce this precious fluid that you need to keep your mouth and throat moist. — Xylitol helps with salvation. Too much and you might get crampy or get diarrhea.",
      },
      {
        name: "Honey",
        notes:
          "Quality, small-farm honey makes anything taste better, imo. It's also just a nice source of sugar and something to put in your mouth when you know you need something but eating seems way too complex an activity to undertake. — It's also a great addition to either hot or cold drinks for those of us who aren't big fans of drinking Just.Water.",
      },
      {
        name: "Flavored vinegar (top shelf; ultra gourmet)",
        notes:
          "Mix excellent quality flavored vinegars with great honey and some water for a very refreshing drink! Vinegar, pickled food, etc. can be tremendously satisfying when you're feeling hot and dehydrated. Obviously, only bring this is you like vinegar-y foods. — If you like vinegar, I'd call this tip a PRO Tip. Go for quality!",
      },
      {
        name: "Seaweed snacks",
        notes:
          "The combination of salt, crisp, oil and flavor can be magical, especially on the playa. Eating this snack provides nutrients and flavor without a big committment to cooking or eating. If you like this already, bring lots! And share them. — There will be times you don't know what to eat, but you need to eat something. These packs are great!",
      },
      {
        name: "Alcohol, as desired",
        notes:
          "If you're a beer drinker, aim to purchase beer in cans rather than in glass. 'Tis a better choice for general safety (less glass) and for pack out, as aluminum also weighs less and packs down and out more easily than glass. Whole Foods and many other liquor stores in Reno go all out with displaying canned beer for Burners and wine in milk-carton-like containers. The Reno area store managers know to prepare for an onslaught of consumers provisioning for the Burn, and they know glass reduction is one of the goals of many a burner. — The Reno Walmart sells hard liquor (and everything else), fwiw.",
      },
      {
        name: "Franzia Sangria",
        notes:
          "Don't judge. Cheap sangria is a miracle drink. Add it to your thermos (hot or cold) and sip on it. It has a depth of flavor that awakens your taste buds beyond just water or just flavored drinks, and the low levels of red wine over time do a nice job of keeping a super gentle buzz without drinking too much. Many people testify to the strategy of drinking small amounts of cheap sangria or Carlo Rossi jug wine at festivals. Don't get drunk. BM isn't a drunk-fest. Nobody thinks you're funny when you're drunk. Seriously. Not a soul. — Liquor store, which includes grocery stores in Reno",
      },
      {
        name: "Goya juice cans",
        notes:
          "I like tamarind, peach, strawberry. They're really nice kept at the bottom of my cooler in the cold melted ice water there. (Obviously, bring what you prefer. I'm sharing my grocery shopping list that I use year after year.) — Reno grocery stores.",
      },
      {
        name: "Simple syrup",
        notes:
          "Nice for adding to drinks, day and night. I am not a fan of purchasing a lot of juice and flavored drinks. I bring water (which can be used for many purposes) and then I flavor my water. Bring too much juice and you have a lot of weight and bulk to bring both in (and usually out). — I love having flavored simple syrups on hand for making my drink concoctions!",
      },
      {
        name: "Herbal teas",
        notes:
          "I really like the Yogi teas for flavor and mixing; I continue adding to my thermos hot water and different tea bags for a mix of flavors. I genuinely feel that small amounts of hot/warm tea is better than lots and lots of cold water. I don't have to pee as much, the hot/warm water soothes my throat and it's pleasant. I mostly drink hot herbal tea or tea plus flavors (simple syrup, sangria and such) on playa. Plus, tea is also nice cold. Just add some ice cubes after making sun tea. — Gifting someone a sip of a hot beverage, even in the heat of the day (or the cold of the night) can be divine, imo.",
      },
      {
        name: "Green tea, runa, matcha",
        notes:
          "Stimulant teas provide a nice lift all day vs the fast slam (and fall) from coffee ... Plus coffee makes some people have to pee more urgently, which can be more of an issue when you're far away from a porto-potty or when there is a wait to use one. Remember that! Coffee = a more urgent need to urinate for many, which isn't always so with green tea. — Know yourself. Know your body. Pick your stimulants wisely.",
      },
      {
        name: "Red Bull, matcha, small energy drink shots",
        notes:
          "Energy drinks. Pick your faves: all chemical, herbal varieties, the brand of your choice ... they're good to have on hand. There will be times when you need to rally. — I bring a mix of chemical drink and natural herb stimulant drinks.",
      },
    ],
  },
  {
    name: "Lights",
    items: [
      {
        name: "Head lamp",
        notes:
          "It's helpful to have a headlamp with a redlight and/or greenlight option; better for night vision. — Bring two!",
      },
      {
        name: "Small flashlight",
        notes: "I like to bring a flash light along too.",
      },
      {
        name: "Lots and lots of decorative lights for body, bags and bike",
        notes:
          "Many cheap lights break, don't work from day one or fall off and get lost. Personally, I'm not a fan of cheap lights for BM. I'm going up a notch or two in quality. Tip: Anything made for a dog or a jogger is going to be more durable. — They're not glamorous, but they work, meaning they stay lit and don't fall off!",
      },
      {
        name: "Bracelets, LED jewelry, blinkie rings - lots",
        notes:
          "Secure any connection points with extra tape; these things can fall apart and off of you, and become MOOP. — I like these jelly rings and jewelry; the electronics seem to last longer inside of them.",
      },
      {
        name: "More lights ...",
        notes:
          "I like LED foam tubes for putting on bikes, backpacks and more. They don't break as easily as so, so, so many other blinkie lights do. — Beware of small parts and connections that can break and render your lights useless/trash.",
      },
      {
        name: "Unique-ish lights / distinguishers",
        notes:
          "You need lights; more than you can imagine. And as everyone is more lit as batteries and LEDs become cheaper, it can help to have a distinguishing light or something a littlle different — Aim for unique shapes and sizes with your lights. In a sea of light, how will you stand out?",
      },
      {
        name: "Front light, clip on",
        notes:
          "For when you're out in deep playa and need to be visible and shoot a beam of light in front of you. Remember to turn this off when closer in to the city and near more people as the bright light can be a bit much there. — I keep my more expensive bike lights at home. Electronics get corroded with playa dust.",
      },
      {
        name: "More lights and distinct shapes",
        notes:
          "You'll want to be able to distinguish your bike in the distance at night. Check out these collapsible silicone solar lights. You could keep several of these attached and deflated on your bike during the day so that the batteries charge, and then open them up and turn them on at night. A great way to add BULK light to your bike. (Trust me: among hundreds or thousands of lit bikes, what you think is your cool lighting scheme may be like a drop of water in an ocean of lights.) — These silicone lights are what I'm planning on using on my bike next time I go to Burning Man.",
      },
      {
        name: "Rim lights or monkey electric lights",
        notes:
          "For bike wheels. If you're with a group, it's a great idea to get the same colored lights and decorate your bikes in a light color theme. Clumps of similar colored lights are easier to spot in the distance than, e.g. six independently decorated and lit bikes. — Rim lights used to be unique-ish (more rare), though are more common now. They're very effective when everyone in your group has them. Don't get blue.",
      },
      {
        name: "Lantern, for a table top",
        notes:
          "You need to see and find your stuff at night. I like a table top lantern light that I put on my night stand or on my shelves. Works great. — I love the Black Diamond Moji lanterns. So cute. So compact. So functional.",
      },
      {
        name: "Tent interior lights for mood/gentle light",
        notes:
          "Often times, at night, I'll keep these gentle lights going in my tent, especially when I'm around camp. While bright lights are useful, soft lights are gentle. If I need to pop into my tent to get something, the soft light seems more home-y than glaring bright LED lights.",
      },
      {
        name: "Solar exterior light at entrance",
        notes:
          "I use the Luci inflatable lanterns and like them for many reasons. They also last for years (or have for me). — Luci solar-powered lights (and others) are great. I've had mine for years.",
      },
      {
        name: "AA, AAA",
        notes:
          "Whatever batteries you need, bring them! — It's always nice to have extras. Someone is going to forget to bring theirs.",
      },
      {
        name: "Any extra batteries or power needed",
        notes: null,
      },
      {
        name: "A power bank",
        notes: null,
      },
    ],
  },
  {
    name: "Electronics",
    items: [
      {
        name: "Phone",
        notes:
          "Keep in a ziploc bag. Give yourself the gift of unplugging. You don't need your phone to find friends. Just flow. Seriously. There is so much magic happening and -- I offer -- technology and trying to plug into others disrupts that. Let things flow.",
      },
      {
        name: "USB cord and wall charger",
        notes: "keep in a ziploc bag",
      },
      {
        name: "Laptop and charger",
        notes:
          "keep in the car, in ziploc; do not access when at the event; the playa dust can/will corrode electronics",
      },
      {
        name: "Alarm clock",
        notes:
          "I often need an alarm clock to wake for morning shifts for my camp. You might have a night-time shift or afternoon shift. Showing up for a scheduled shift is important ...",
      },
      {
        name: "Watch - cheap",
        notes:
          "Oddly, many people who never wear a watch in the default world, wear one at BM, especially if you've got shifts for a camp or volunteer activity. You needn't wear a watch on your wrist, per se, but do keep one on you if you've agreed to do a shift somewhere. (And, of course, you know, make no plans to meet up with anyone, anyone, at any time, for any reason.) But signing up for a shift is different.",
      },
      {
        name: "Wireless door bell chime for bike plus D batteries",
        notes:
          "Finding your bike -- day or night -- in a dust storm, or amidst hundreds of other bikes, can be more challening than you might possible be able to envision. A remote doorbell chimer can help here!",
      },
    ],
  },
  {
    name: "Misc",
    items: [
      {
        name: "Ballpoint pens, a few",
        notes: "The kind that click on/off (no tops to lose).",
      },
      {
        name: "Black sharpies / permanent markers, a dozen",
        notes:
          "Each of them labeled with my name (because they get borrowed a lot). I buy generic markers. YCNHE sharpies. — There are brands much cheaper than Sharpies and sold by the box, the large box.",
      },
      {
        name: "Small notepad",
        notes:
          "For events, for names and numbers, for writing down shifts and commitments you've made ... for ideas for next year. :-)",
      },
      {
        name: "Ball bungees, cords and rubber bands",
        notes: "Always handy to have some of these around.",
      },
      {
        name: "Safety pins",
        notes: "Assorted sizes, including these fabulous big ones!",
      },
      {
        name: "Lots of clippy things",
        notes: "Chip bag clips, laundry clips, paper clips, big clips, small clips",
      },
      {
        name: "Rope, string, assorted",
        notes: "A variety, different types of string types and strength",
      },
      {
        name: "Fabric tape",
        notes:
          "For repairing or adjusting outfits/costumes. This tape gives you more options with your outfits and provides a quick fix when needed.",
      },
      {
        name: "Cable ties",
        notes: "Misc sizes",
      },
      {
        name: "Assorted tape",
        notes: "Gaffer, electrical, duct and velcro tapes.",
      },
      {
        name: "Matches, lighter",
        notes: null,
      },
      {
        name: "Ziploc bags, miscellaneous sizes",
        notes: "tons, S, M, L, XL, XXL, XXXL. I have Ziploc bags in all sizes. They can be reused from year to year.",
      },
      {
        name: "Pen knife",
        notes: null,
      },
      {
        name: "Scissors",
        notes: null,
      },
      {
        name: "Carabiners",
        notes: null,
      },
      {
        name: "White gaffers tape for labeling",
        notes:
          "I highly recommend the 3/4\" white gaffers tape to be among the tape you bring. It's excellent for labeling your stuff. I get mine from this company - — Pro-Gaff is a good brand to get. The quality of gaffer tape matters.",
      },
      {
        name: "Roll of paper towels",
        notes:
          "Because... you will need some, and your camp may not have brought enough for everyone to have a roll in their tents.",
      },
    ],
  },
  {
    name: "Post-playa Exodus",
    items: [
      {
        name: "Food & drink",
        notes: "Exodus can easily be a 6- to 12-hour drive out. You'll need food and drink for that ride.",
      },
      {
        name: "Jacket & layers",
        notes: "You may arrive in Reno at night; it may be cold.",
      },
      {
        name: "Gentler clothing for your ride out.",
        notes:
          "It'll be obvious enough when you arrive in Reno that you've been at Burning Man. Your hair, shoes, clothes and bags will all be covered in dust. Be yourself and be respectful of the other guests at the hotel. Consider dressing more gently when back in the town/hotel.",
      },
      {
        name: "Outfits for a day or two in Reno",
        notes:
          'I pack my full outfits  (including undergarments) in ziploc bags that are clearly marked OUT CLOTHES, and I don\'t open the bags while on playa, and I certainly never "borrow" an item from these bags. I want these clothes to be clean and dust-free for my post-playa days at the hotel and for my flight home. Showering and getting into dust-free clothing is quite luxurioius in its own way.',
      },
      {
        name: "Jeans and clothes for 40-50 degrees.",
        notes: "It can be windy in Reno and cold at night; bring layers.",
      },
      {
        name: "Clean Jacket/sweater",
        notes:
          "While I love-love-love playa dust, it's really nice to put on a fresh sweater at night (after showering at the hotel) vs one that is caked in playa dust.",
      },
      {
        name: "Shoes & socks",
        notes: null,
      },
      {
        name: "Undergarments",
        notes: 'Packed in your "out-clothes" bag.',
      },
      {
        name: "Bathing suit for post-playa pooltime",
        notes: "For when at the hotel; there will likely be post-playa poolside parties.",
      },
      {
        name: "Clean PJs!",
        notes: 'Packed as "out clothes" in a ziploc so that you have clean clothes for sleeping.',
      },
      {
        name: "Toothbrush, etc.",
        notes: null,
      },
      {
        name: "Shampoo & conditioner",
        notes: null,
      },
      {
        name: "Coconut oil",
        notes:
          "Depending on the length of your hair, I recommend having some coconut oil for your first shower back at the hotel. Drench your hair in coconut oil and comb it with a wide-toothed comb to get the many knots out. Then wash your hair once or twice (or thrice) to get the dust and coconut oil rinsed out. #MiracleDetangler",
      },
      {
        name: "Nail kit",
        notes:
          "Your nails will be a mess. Make sure your nail kit, clippers and whatever you need here makes it into your out bag. (For those of us who ship gear back to our homes on a container, it's important to distinguish what goes on the container and will arrive home in a couple weeks vs what we need for the next few days of our journey and post-playa trip.)",
      },
      {
        name: "Shaving needs",
        notes: null,
      },
      {
        name: "Whatever else you need ...",
        notes: null,
      },
      {
        name: "Leftover snacks for your hotel days and your trip home",
        notes:
          "Don't gift all your leftover food to DPW right away. Pack food and drink for Exodus, your days in Reno and your drive/flight home. Your exodus can easily be eight hours (or sometimes MUCH more). You need food and drink for that trip. And it's probably a good idea to have some snacks and easy-to-grab food at your hotel, too.",
      },
      {
        name: "Tea / drinks / water / juice",
        notes:
          "It's a long ride out and a lot of that ride might be hot and dusty. Make sure you have plenty of hydration for Exodus.",
      },
      {
        name: "Travel mug",
        notes:
          "You should know by now after a week or so at TTitD: Keep a MUG on you as people might well be gifting all sorts of lovely libations during the Exodus pulse breaks.",
      },
      {
        name: "Phone",
        notes:
          "Pack your phone and charger accessibly in your backpack for your trip out. You don't want to have to unpack your suitcase or rifle through your duffle bag to find your phone and charger during Exodus.",
      },
      {
        name: "Cel phone wall and car charger",
        notes: null,
      },
      {
        name: "Paper and pen",
        notes:
          "Start debriefing yourself. Take notes for future years while your thoughts are fresh. I recommend printing out this packing list and brining it along. Debrief yourself on your customized version of this packing list and then update your notes and spreadsheet when you get back home.",
      },
      {
        name: "Cash, small bills too",
        notes:
          "Remember to tip the hotel cleaning crew. With your dust-infused clothes and bags, you'll be leaving a messier-than-usual room. TIP DAILY as the cleaning crew changes each day.",
      },
      {
        name: "Purse / bag / wallet / whatever",
        notes: "Important docs, drivers license, passport, cash, keys, phone, chargers",
      },
      {
        name: "Hotel info / admin",
        notes: "I like to have my hotel info and reservation printed out.",
      },
    ],
  },
];
