# Storyblok setup: Apply Step 0 (Before You Apply)

Use this when creating the **Apply Step 0** content in Storyblok. The app falls back to in-code copy when a field is empty.

## 1. Create nestable block types

In **Block Library** → **Create new** → **Block** (nestable), create each block below. **Technical name** (API key) must match exactly.

| Block technical name | Display name | Fields (key → type) |
|---------------------|--------------|----------------------|
| `apply_step0_hero` | Step 0 Hero | `title` (Text), `subtitle` (Text) |
| `apply_step0_what_we_do` | What We Do | `title` (Text), `body` (Richtext) |
| `apply_step0_commitments` | Your Commitments | `title` (Text), `summary` (Text), `requirements` (Blocks — allowed: `apply_step0_requirement` only) |
| `apply_step0_requirement` | Commitment Item | `name` (Text), `description` (Text) |
| `apply_step0_dues` | Camp Dues | `title` (Text), `body` (Richtext), `scholarship_note` (Richtext). Use `{{min}}` and `{{max}}` in body — app replaces with current dues amounts. If body is blank, app uses its own copy with current amounts. |
| `apply_step0_warning` | Self-Reliance Warning | `title` (Text), `body` (Richtext) |
| `apply_step0_acknowledgment` | Acknowledgment | `label` (Text), `description` (Richtext), `ready_message` (Text) |

### Field details

#### `apply_step0_hero`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `title` | Text | Before You Apply |
| `subtitle` | Text | Please read and acknowledge the following expectations before starting your application. |

#### `apply_step0_what_we_do`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `title` | Text | What We Do |
| `body` | Richtext | We make waffles, serve drinks, and throw epic morning dance parties! Waffles & House is a participatory camp — everyone contributes to make the magic happen. |

#### `apply_step0_commitments`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `title` | Text | Your Commitments |
| `summary` | Text | All camp members contribute to making the magic happen. |
| `requirements` | Blocks | 4 default items (Waffle Shift, Dinner Shift, Waffolympics, Strike) |

#### `apply_step0_requirement` (nestable, used inside commitments)
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `name` | Text | e.g. "Waffle Shift" |
| `description` | Text | e.g. "Help serve waffles to hungry burners" |

#### `apply_step0_dues`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `title` | Text | Camp Dues |
| `body` | Richtext | Camp dues are sliding scale from {{min}} to {{max}} per person. This covers power, water, meals, and all camp infrastructure. |
| `scholarship_note` | Richtext | Pay what you honestly can — if everyone does, it evens out. Scholarships are available if the base amount is out of reach. |

Template variables in `body`:
- `{{min}}` → formatted minimum dues (e.g. "$995")
- `{{max}}` → formatted maximum dues (e.g. "$3,747")

#### `apply_step0_warning`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `title` | Text | Self-Reliance Expected |
| `body` | Richtext | We are looking for self-reliant campers who are excited to participate. If you are a first-time burner, please be prepared to discuss your preparation plans during the interview. |

#### `apply_step0_acknowledgment`
| Field key | Type | Default (app fallback) |
|-----------|------|----------------------|
| `label` | Text | I understand the expectations |
| `description` | Richtext | I have read and understand the shift requirements, camp dues, and participation expectations. I'm excited to be part of a participatory camp! |
| `ready_message` | Text | Ready to continue to the application! |

## 2. Create the page content type

1. **Block Library** → **Create new** → **Content type**.
2. Name: **Apply Step 0**.
3. Add one field:
   - Key: `sections`
   - Type: **Blocks** (nestable)
   - Allowed block types: `apply_step0_hero`, `apply_step0_what_we_do`, `apply_step0_commitments`, `apply_step0_dues`, `apply_step0_warning`, `apply_step0_acknowledgment`
4. Save.

## 3. Create the story

1. **Content** → **Add new** → choose **Apply Step 0** content type.
2. Set the **slug** to: `apply-step-0`.
3. In the story's **Config** tab, set the **Real path** to `/apply` so the Visual Editor loads the correct page.
4. In **sections**, add blocks in order:
   - Step 0 Hero
   - What We Do
   - Your Commitments (add 4 Commitment Item blocks inside)
   - Camp Dues
   - Self-Reliance Warning
   - Acknowledgment
5. Fill in fields or leave blank for app defaults.
6. **Publish**.

## 4. Visual Editor

Set the preview URL in Storyblok space settings to your app URL. The story path `apply/step-0` matches the Next.js route, so the Visual Editor will load the correct page.

Draft vs published: when accessed via the Visual Editor (`?_storyblok` in URL), the app fetches draft content. Normal users always see published content.
