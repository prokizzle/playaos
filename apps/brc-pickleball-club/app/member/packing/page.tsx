// app/member/packing/page.tsx

export default function PackingPage() {
  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Packing List
      </h1>
      <p className="mt-2 text-base-content/60 text-sm">
        What to bring, what not to bring, and what the camp provides.
      </p>

      {/* Camp provides */}
      <Section title="Camp provides">
        <ul className="list-disc pl-5 space-y-1 text-sm text-base-content/80">
          <li>Shade structure over lounge, bar, dining, and sleeping areas</li>
          <li>Generator power grid — standard outlets for device charging</li>
          <li>Kitchen: stove, propane, prep space, dishwashing station</li>
          <li>Drinking water (allocation per camper)</li>
          <li>Outdoor showers (cold water only)</li>
          <li>Serviced portos</li>
          <li>Pickleball court: paddles, balls, nets</li>
          <li>Pickleback bar: whiskey + pickle brine</li>
          <li>Small fleet of camp bikes (shared)</li>
        </ul>
      </Section>

      {/* Must bring */}
      <Section title="Must bring">
        <ul className="list-disc pl-5 space-y-1 text-sm text-base-content/80">
          <li>Burning Man ticket + vehicle pass (separate from camp dues)</li>
          <li>Tent, sleeping bag, sleeping pad</li>
          <li>Reusable cup, plate, bowl, utensils (labeled with your name)</li>
          <li>Cooler for your personal food + drinks</li>
          <li>Headlamp + spare batteries</li>
          <li>Sunscreen, lip balm, moisturizer (playa is DRY)</li>
          <li>Dust mask or goggles for whiteouts</li>
          <li>Warm layers — nights get cold on the playa</li>
          <li>Sturdy, closed-toe shoes (flip-flops won&apos;t cut it)</li>
          <li>Water bottle (refill at camp)</li>
          <li>Any medications + basic first aid</li>
          <li>Trash bags (pack it in, pack it out — MOOP policy)</li>
          <li>Bike + lock (if you want your own, or use camp bikes)</li>
        </ul>
      </Section>

      {/* Do NOT bring */}
      <Section title="Do NOT bring">
        <ul className="list-disc pl-5 space-y-1 text-sm text-base-content/80">
          <li>Illegal substances — camp is placed, visible, and subject to BRC rules</li>
          <li>Space heaters, A/C units, hair dryers (overload the generator)</li>
          <li>Large sound systems (we&apos;re a pickleball camp, not a sound camp)</li>
          <li>Firearms or weapons</li>
          <li>Fireworks or explosives</li>
          <li>Glass containers (playa hazard)</li>
          <li>Feathers, sequins, or anything that sheds (MOOP nightmare)</li>
          <li>Drones (restricted at Burning Man unless registered)</li>
          <li>Pets (not allowed at Burning Man)</li>
        </ul>
      </Section>

      {/* Pro tips */}
      <Section title="Pro tips">
        <ul className="list-disc pl-5 space-y-1 text-sm text-base-content/80">
          <li>Label everything with your name. Everything.</li>
          <li>Bring a small daypack for water + essentials when you&apos;re away from camp.</li>
          <li>Baby wipes are your best friend between showers.</li>
          <li>Bring your pickleball paddle if you have one — camp has extras but yours is better.</li>
          <li>Costumes encouraged. Pickleball-themed costumes encouraged more.</li>
          <li>Electrolyte packets — you&apos;re playing sports in a desert.</li>
        </ul>
      </Section>

      {/* Checklist */}
      <Section title="Quick checklist">
        <div className="grid gap-1 text-sm text-base-content/80">
          {[
            "BM ticket + vehicle pass",
            "Dues paid",
            "Waivers signed",
            "Shift signed up",
            "Tent + sleeping gear",
            "Clothes for extreme temps",
            "Dust mask + goggles",
            "Sunscreen + lip balm",
            "Headlamp",
            "Water bottle",
            "Cup + plate + utensils",
            "Cooler + food",
            "Trash bags",
            "Pickleball paddle (optional)",
            "Costume (encouraged)",
            "Good attitude",
          ].map((item) => (
            <label key={item} className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" className="checkbox checkbox-xs" />
              {item}
            </label>
          ))}
        </div>
      </Section>
    </section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-8">
      <h2 className="font-display text-lg uppercase tracking-tight text-base-content">{title}</h2>
      <div className="mt-3">{children}</div>
    </div>
  );
}
