# Storyblok setup: Member Pay Dues page

Use this when creating the **Pay Dues** content in Storyblok. The app falls back to in-code copy when a field is empty.

## 1. Create the content type (if you don’t have it)

1. In Storyblok: **Block Library** → **Create new** → **Content type**.
2. Name: **Pay Dues Page** (or **Member Pay Dues**).
3. Add the following fields (all optional; type **Text** or **Textarea** as below).

| Field key | Type   | Tab (optional) | Example / note |
|-----------|--------|----------------|----------------|
| `title` | Text | Hero | Pay Camp Dues |
| `subtitle` | Text | Hero | Complete your payment to secure your spot at Waffles & House. (Year is added in the app.) |
| `scholarship_banner_title` | Text | Scholarship | Scholarship Applied! |
| `scholarship_banner_body` | Richtext | Scholarship | You have a ${{amount}} scholarship. Use the promo code below at checkout. ({{amount}} is replaced by the app.) |
| `dues_cover_title` | Text | Dues cover | What Your Dues Cover |
| `dues_cover_intro` | Richtext | Dues cover | Your contribution makes camp possible. Here's what we provide: |
| `dues_cover_items` | Textarea | Dues cover | One item per line (see default list below). |
| `paid_message_prefix` | Text | Paid state | Your camp dues are paid |
| `paid_message_suffix` | Text | Paid state | . Thank you! |
| `choose_tier_title` | Text | Tier | Choose Your Tier |
| `choose_tier_intro` | Richtext | Tier | Dues are sliding scale — pay what you honestly can... |
| `complete_payment_title` | Text | Payment | Complete Payment |
| `nonprofit_note` | Richtext | Payment | W&H 501(c)(3) note. |
| `min_tier_reason` | Text | Tier | Your transport mode (air travel) requires a minimum Supporter tier. |
| `financial_assistance_title` | Text | Financial aid | Need Financial Assistance? |
| `financial_assistance_body` | Richtext | Financial aid | If $XXX is out of reach... (XXX is replaced with min amount; editors can add mailto link in the Richtext field.) |
| `rv_title` | Text | RV | Have an RV? |
| `rv_body` | Richtext | RV | RV placement fees are now paid separately. Editors can add the RV fee link in the Richtext field. |
| `partner_title` | Text | Partner | Paying for Your Partner? |
| `partner_body` | Richtext | Partner | Select 2 tickets... |
| `checkout_help_title` | Text | Checkout help | Before You Pay: Understanding Your Checkout |
| `checkout_help_steps` | Richtext | Checkout help | Use an ordered list for checkout steps. |
| `checkout_help_scholarship_reminder` | Richtext | Checkout help | Don't forget to enter your promo code at checkout... |

**Default “What your dues cover” items (one per line for `dues_cover_items`):**

```
Full Power Grid
Heated Showers
Porta Potties
Camp Meals
Waffle Supplies
Sound System
Chilly Kitchen
Shade Structures
W&H Swag
Storage & Transport
```

Save the content type.

## 2. Create the story

1. **Content** → **Add new** → choose **Pay Dues Page** (or your content type name).
2. Set the **slug** to: **pay-dues-page** (required; the app fetches by this slug).
3. Fill in the fields you want to override; leave others blank to use app defaults.
4. **Publish** the story.

After that, the app will use your Storyblok content when available and fall back to the built-in copy otherwise.

---

## Option B: Block-based (Visual Editor + reorder)

Use this if you want per-section editing and drag-and-drop reordering in the Visual Editor.

### 1. Create nestable block types

In **Block Library** → **Create new** → **Block** (nestable), create each block below. **Technical name** (API key) must match exactly.

| Block technical name | Display name | Fields (key → type) |
|---------------------|--------------|----------------------|
| `pay_dues_hero` | Pay Dues Hero | `title` (Text), `subtitle` (Text) |
| `pay_dues_scholarship_banner` | Scholarship Banner | `title` (Text), `body` (Richtext). Use `{{amount}}` in body; app replaces with scholarship amount. |
| `pay_dues_dues_cover` | Dues Cover | `title` (Text), `intro` (Richtext), `items` (either **Blocks** with `pay_dues_dues_cover_item` only, or legacy Textarea with one label per line). See **Dues cover items** below. |
| `pay_dues_dues_cover_item` | Dues Cover Item | Nestable block for one “what we provide” item. Fields: `title` (Text), `icon` (Option/single select — see icon keys below). Use inside Dues Cover **items** (Blocks). |
| `pay_dues_paid_message` | Paid Message | `prefix` (Text), `suffix` (Text). Shown only when member has paid. |
| `pay_dues_tier_section` | Tier Section | Same as choose_tier + complete_payment fields; plus optional **per-tier copy**: `tier_base_title`, `tier_base_subtitle`, `tier_base_body`, and same for `tier_standard_*`, `tier_supporter_*`, `tier_patron_*`. **Combined** tier selector + payment widget. |
| `pay_dues_choose_tier` | Choose Tier | `choose_tier_title` (Text), `choose_tier_intro` (Richtext), `min_tier_reason` (Text). **Per-tier copy** (optional): `tier_base_title`, `tier_base_subtitle`, `tier_base_body`, `tier_standard_title`, `tier_standard_subtitle`, `tier_standard_body`, `tier_supporter_title`, `tier_supporter_subtitle`, `tier_supporter_body`, `tier_patron_title`, `tier_patron_subtitle`, `tier_patron_body` (each Text/Textarea). Title = tier name, subtitle = guideline line, body = description. Tier selector card only. Order separately from Complete Payment. |
| `pay_dues_complete_payment` | Complete Payment | `complete_payment_title` (Text), `nonprofit_note` (Richtext). Givebutter payment widget card only. Order separately from Choose Tier. |
| `pay_dues_financial_assistance` | Financial Assistance | `title` (Text), `body` (Richtext). Editors can add mailto link in the Richtext field. |
| `pay_dues_rv` | RV | `title` (Text), `body` (Richtext). Editors can add the RV fee link in the Richtext field. |
| `pay_dues_partner` | Partner | `title` (Text), `body` (Richtext) |
| `pay_dues_checkout_help` | Checkout Help | `title` (Text), `steps` (Richtext — use an ordered list), `scholarship_reminder` (Richtext) |

**Per-tier copy (optional)** — On `pay_dues_choose_tier` and `pay_dues_tier_section` you can override the **title** (tier name), **subtitle** (guideline), and **body** (description) for each tier. Add these fields to those blocks in the Block Library:

| Field key | App usage |
|-----------|-----------|
| `tier_base_title`, `tier_base_subtitle`, `tier_base_body` | Base tier card |
| `tier_standard_title`, `tier_standard_subtitle`, `tier_standard_body` | Standard tier card |
| `tier_supporter_title`, `tier_supporter_subtitle`, `tier_supporter_body` | Supporter tier card |
| `tier_patron_title`, `tier_patron_subtitle`, `tier_patron_body` | Patron tier card |

Leave any field blank to use the app default. Amounts are always from the app.

**Dues cover items (add/remove, icon + title)** — You can manage “What your dues cover” items in two ways:

1. **Legacy:** On `pay_dues_dues_cover`, set `items` to a **Textarea** with one label per line. Icons are fixed by order (first line = first icon, etc.). You can only reword, not add/remove.
2. **Nested blocks (recommended):** Change `items` to type **Blocks** (nestable), allowed block: `pay_dues_dues_cover_item` only. Create a nestable block **Dues Cover Item** with:
   - `title` (Text) — e.g. "Full Power Grid"
   - `icon` (Single option / Dropdown) — use one of these **exact** keys:

| Icon key (value in Storyblok) | Display |
|-------------------------------|--------|
| `battery_charging` | Power |
| `shower_head` | Showers |
| `door_open` | Portos |
| `utensils` | Meals |
| `waffle` | Waffle (emoji) |
| `music` | Sound |
| `refrigerator` | Kitchen |
| `umbrella` | Shade |
| `gift` | Swag |
| `package` | Storage |

Editors can add, remove, and reorder item blocks and pick an icon per item. If `items` is empty or left as Textarea, the app falls back to default items and icons.

### 2. Create the page content type (block-based)

1. **Block Library** → **Create new** → **Content type** (or add a second content type).
2. Name: e.g. **Pay Dues Page (Blocks)**.
3. Add **one** field:
   - Key: `sections`
   - Type: **Blocks** (nestable)
   - Allowed block types: the blocks above (`pay_dues_hero`, `pay_dues_scholarship_banner`, `pay_dues_dues_cover`, `pay_dues_paid_message`, `pay_dues_tier_section`, `pay_dues_choose_tier`, `pay_dues_complete_payment`, …).
4. Save. Set this as the content type that can be used for **Stories** (root).

### 3. Create the story

1. **Content** → **Add new** → choose the block-based Pay Dues Page content type.
2. **Slug:** **pay-dues-page** (required).
3. In **sections**, add blocks in the order you want (e.g. Hero → Dues Cover → Tier Section → …). Reorder by drag-and-drop.
4. Fill in fields per block; leave blank for app defaults.
5. **Publish**.

The app will use `content.sections` when present. If the story still has the old flat fields (no `sections`), the app falls back to the legacy layout (Option A above). To fully switch to Option B, create the new content type and story with `sections` only.
