import { type ApplicationInput, submitApplication } from "./applications";
import type { DuesWidget, OrgConfig } from "./config";
import {
  type DirectoryMember,
  type DirectoryScope,
  getDirectory,
  getMemberDetail,
  isEventRequiredError,
} from "./directory";
import { getMyDuesStatus } from "./dues-status";
import { PlayaosElement } from "./playaos-element";

export {
  clearAuth,
  ensureFreshToken,
  getAuthState,
  getToken,
  isExpired,
  isExpiring,
  openAuthPopup,
  refreshAuth,
  setToken,
} from "./auth";
export { fetchConfig } from "./config";
export {
  type DirectoryMember,
  type DirectoryMemberDetail,
  type DirectoryQuery,
  type DirectoryScope,
  EmbedDirectoryError,
  getDirectory,
  getMemberDetail,
  isEventRequiredError,
} from "./directory";
export { PlayaosElement };

// ── Placeholder elements (sub-class as features are built) ────────

// Helper: build a widget container with safe property setters to avoid
// innerHTML string interpolation of config values.
function _widgetContainer(widget: string, fontFamily: string | null): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-widget", widget);
  el.style.fontFamily = fontFamily ?? "system-ui, sans-serif";
  return el;
}

function _disabledP(): HTMLParagraphElement {
  const p = document.createElement("p");
  const em = document.createElement("em");
  em.textContent = "Feature is disabled.";
  p.appendChild(em);
  return p;
}

// Givebutter hosted-widget loader. The script registers the <givebutter-widget>
// custom element globally; once defined it upgrades any such element, including
// ones inside our shadow root. Loaded once, lazily, only when a widget mounts.
// Marker attribute for locating our injected script — a simple presence selector
// avoids escaping the query-param-laden src URL in querySelector.
const GIVEBUTTER_SCRIPT_MARKER = "data-playaos-givebutter";

function ensureGivebutterScript(accountId: string, onError: () => void): void {
  const existing = [...document.querySelectorAll<HTMLScriptElement>(`script[${GIVEBUTTER_SCRIPT_MARKER}]`)].find(
    (script) => script.dataset.givebutterAccountId === accountId,
  );
  if (existing) {
    if (existing.dataset.failed === "true") {
      // Already failed — surface immediately for this mount.
      onError();
    } else {
      // Multiple <playaos-dues> on one page share the single script, so every
      // mount registers its own error handler (no-op if the script loads fine).
      existing.addEventListener("error", onError, { once: true });
    }
    return;
  }
  const script = document.createElement("script");
  script.setAttribute(GIVEBUTTER_SCRIPT_MARKER, "");
  script.dataset.givebutterAccountId = accountId;
  const url = new URL("https://widgets.givebutter.com/latest.umd.cjs");
  url.searchParams.set("acct", accountId);
  url.searchParams.set("p", "other");
  script.src = url.toString();
  script.async = true;
  script.addEventListener(
    "error",
    () => {
      script.dataset.failed = "true";
    },
    { once: true },
  );
  script.addEventListener("error", onError, { once: true });
  document.head.appendChild(script);
}

// Givebutter is commonly blocked by content blockers on third-party sites; show
// a recoverable message instead of a silently-empty widget (mirrors the portal).
function showWidgetLoadError(mount: HTMLElement): void {
  const p = document.createElement("p");
  p.setAttribute("role", "alert");
  p.textContent = "Payment widget failed to load. Try disabling content blockers and refreshing.";
  mount.replaceChildren(p);
}

function showWidgetConfigError(mount: HTMLElement): void {
  const p = document.createElement("p");
  p.setAttribute("role", "alert");
  p.textContent = "Givebutter is not configured for this camp yet.";
  mount.replaceChildren(p);
}

// Givebutter widget ids are short alphanumeric slugs; strip anything else so the
// id is safe as an attribute (defense-in-depth — the config API already controls it).
function sanitizeWidgetId(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, "");
}

function mountGivebutterWidget(mount: HTMLElement, widget: DuesWidget, accountId: string | null): void {
  const id = sanitizeWidgetId(widget.widgetId);
  if (!id) return;
  if (!accountId) {
    showWidgetConfigError(mount);
    return;
  }
  const el = document.createElement("givebutter-widget");
  el.setAttribute("id", id);
  el.style.display = "block";
  el.style.width = "100%";
  el.style.minHeight = "600px";
  mount.replaceChildren(el);
  ensureGivebutterScript(accountId, () => showWidgetLoadError(mount));
}

class PlayaosDuesElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("dues", config.theme.fontFamily);

    if (!config.features.dues) {
      root.appendChild(_disabledP());
      this.shadow.appendChild(root);
      return;
    }

    const widgets = (config.dues?.widgets ?? []).filter((w) => sanitizeWidgetId(w.widgetId).length > 0);

    if (widgets.length === 0) {
      const p = document.createElement("p");
      p.textContent = `Dues payment isn't set up yet for ${config.org.name}.`;
      root.appendChild(p);
      this.shadow.appendChild(root);
      return;
    }

    // Wrap the Givebutter widget (and optional tier selector) in a group so it
    // can be hidden as a unit when the member's dues are confirmed paid.
    const widgetGroup = document.createElement("div");
    widgetGroup.setAttribute("data-testid", "dues-widget-group");

    const mount = document.createElement("div");
    mount.setAttribute("data-widget-mount", "");

    if (widgets.length === 1) {
      mountGivebutterWidget(mount, widgets[0], config.dues?.accountId ?? null);
    } else {
      // Multiple tiers → let the member pick before loading the hosted widget.
      // A plain button group (role="group"), not a tabs pattern — these buttons
      // swap the mounted widget; they aren't tabs with panels/keyboard nav.
      const tierGroup = document.createElement("div");
      tierGroup.setAttribute("role", "group");
      tierGroup.setAttribute("aria-label", "Choose a dues tier");
      tierGroup.setAttribute("data-dues-tiers", "");
      for (const widget of widgets) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = widget.label ?? widget.tierKey;
        button.setAttribute("data-tier-key", widget.tierKey);
        button.addEventListener("click", () => {
          mountGivebutterWidget(mount, widget, config.dues?.accountId ?? null);
        });
        tierGroup.appendChild(button);
      }
      widgetGroup.appendChild(tierGroup);
    }

    widgetGroup.appendChild(mount);
    root.appendChild(widgetGroup);

    // Auth-gated dues status section — always rendered alongside the widget.
    // The Givebutter widget is anonymous (no login required); this section lets
    // signed-in members confirm their status and, when paid, hides the widget.
    const statusSection = document.createElement("div");
    statusSection.className = "playaos-dues-status";

    const signInBtn = document.createElement("button");
    signInBtn.type = "button";
    signInBtn.setAttribute("data-testid", "dues-status-signin");
    signInBtn.textContent = "Sign in to check your dues status";

    const result = document.createElement("div");
    result.setAttribute("data-testid", "dues-status-result");
    result.setAttribute("aria-live", "polite");

    // Capture campKey at render time from the element attribute.
    const campKey = this.getAttribute("camp-key") ?? "";

    signInBtn.addEventListener("click", async () => {
      if (!campKey) {
        result.textContent = "Couldn't load your status — please try again";
        return;
      }
      signInBtn.disabled = true;
      const prev = signInBtn.textContent;
      signInBtn.textContent = "Checking…";
      try {
        const s = await getMyDuesStatus(campKey);
        if (s.paymentStatus === "paid") {
          result.textContent = "Paid ✓";
          widgetGroup.setAttribute("hidden", "");
        } else if (s.paymentStatus === "partial") {
          result.textContent = `You've paid $${s.amountPaid ?? "0"} of $${s.amountOwed ?? "0"} — $${s.balance ?? "0"} remaining`;
        } else if (s.paymentStatus === "unpaid") {
          result.textContent = `You owe $${s.amountOwed ?? "0"}`;
        } else {
          result.textContent = "No dues on file for your account";
        }
        signInBtn.hidden = true;
      } catch {
        result.textContent = "Couldn't load your status — please try again";
        signInBtn.disabled = false;
        signInBtn.textContent = prev;
      }
    });

    statusSection.appendChild(signInBtn);
    statusSection.appendChild(result);
    root.appendChild(statusSection);

    this.shadow.appendChild(root);
  }
}

/** Shown instead of a retry when the camp year has several events and the embed names none. */
const DIRECTORY_EVENT_REQUIRED =
  "This camp has more than one event this year. The site owner needs to set the event-id attribute on <playaos-directory> to choose one.";

class PlayaosDirectoryElement extends PlayaosElement {
  static override readonly observedAttributes: readonly string[] = ["camp-key", "event-id", "year"];

  /** Re-fetches a loaded directory with the current scope attributes; set by `render`. */
  private reloadDirectory: (() => void) | null = null;

  override attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    super.attributeChangedCallback(name, oldValue, newValue);
    if ((name === "event-id" || name === "year") && newValue !== oldValue) this.reloadDirectory?.();
  }

  /** The `event-id` / `year` attributes, read at request time so a change applies to the next fetch. */
  private directoryScope(): DirectoryScope {
    const eventId = this.getAttribute("event-id")?.trim() || undefined;
    const rawYear = this.getAttribute("year")?.trim();
    const year = rawYear && /^\d{4}$/.test(rawYear) ? Number(rawYear) : undefined;
    return { eventId, year };
  }

  render(config: OrgConfig): void {
    this.reloadDirectory = null;
    const root = _widgetContainer("directory", config.theme.fontFamily);

    if (!config.features.directory) {
      root.appendChild(_disabledP());
      this.shadow.appendChild(root);
      return;
    }

    const list = document.createElement("div");
    list.setAttribute("data-testid", "directory-list");
    list.setAttribute("aria-live", "polite");

    const campKey = this.getAttribute("camp-key") ?? "";

    // Filter controls (Slice 2) — hidden until the member signs in, since they
    // only apply to a loaded directory.
    const controls = document.createElement("div");
    controls.hidden = true;
    controls.setAttribute("data-testid", "directory-controls");

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.placeholder = "Search by name";
    searchInput.setAttribute("aria-label", "Search the directory by name");
    searchInput.setAttribute("data-testid", "directory-search");

    const attendingLabel = document.createElement("label");
    const attendingCheckbox = document.createElement("input");
    attendingCheckbox.type = "checkbox";
    attendingCheckbox.setAttribute("data-testid", "directory-attending");
    attendingLabel.append(attendingCheckbox, document.createTextNode(" Attending this year"));

    controls.append(searchInput, attendingLabel);

    const signInBtn = document.createElement("button");
    signInBtn.type = "button";
    signInBtn.setAttribute("data-testid", "directory-signin");
    signInBtn.textContent = "Sign in to view the directory";

    // Detail view (Slice 3) — hidden until a member card is opened.
    const detail = document.createElement("div");
    detail.hidden = true;
    detail.setAttribute("data-testid", "directory-detail");

    // Build a safe outbound link for a social handle. A value that is already an
    // http(s) URL is used as-is (non-http(s) like javascript: is rejected → null);
    // otherwise a known platform maps to a canonical profile URL. When this returns
    // null the caller renders the handle as plain text.
    const socialUrl = (platform: string, handle: string): string | null => {
      const h = handle.trim().replace(/^@/, "");
      if (!h) return null;
      if (/^https?:\/\//i.test(h)) return h;
      switch (platform) {
        case "instagram":
          return `https://instagram.com/${encodeURIComponent(h)}`;
        case "twitter":
          return `https://twitter.com/${encodeURIComponent(h)}`;
        case "tiktok":
          return `https://tiktok.com/@${encodeURIComponent(h)}`;
        case "facebook":
          return `https://facebook.com/${encodeURIComponent(h)}`;
        default:
          return null;
      }
    };

    let detailSeq = 0;
    const showDetail = async (memberId: string, trigger?: HTMLElement): Promise<void> => {
      // Guard against out-of-order responses when cards are opened in quick
      // succession (mirrors loadDirectory's loadSeq).
      const seq = ++detailSeq;
      detail.textContent = "";
      detail.hidden = false;
      list.hidden = true;
      controls.hidden = true;

      const back = document.createElement("button");
      back.type = "button";
      back.setAttribute("data-testid", "directory-detail-back");
      back.textContent = "← Back";
      back.addEventListener("click", () => {
        // Invalidate any still-loading detail so its response is dropped instead
        // of writing into the now-hidden panel.
        detailSeq++;
        detail.hidden = true;
        list.hidden = false;
        controls.hidden = false;
        // Return focus to the card that opened the panel (not the now-hidden Back).
        trigger?.focus();
      });
      const body = document.createElement("div");
      body.setAttribute("aria-live", "polite");
      body.textContent = "Loading…";
      detail.append(back, body);
      // Move focus into the panel so keyboard users who opened a card via
      // Enter/Space don't stay on the now-hidden card.
      back.focus();

      try {
        const d = await getMemberDetail(campKey, memberId, this.directoryScope());
        if (seq !== detailSeq) return;
        body.textContent = "";

        const name = document.createElement("h3");
        name.setAttribute("data-testid", "directory-detail-name");
        name.textContent = d.displayName;
        const meta = document.createElement("div");
        meta.textContent = [d.adminTitle ?? d.role, d.homeCity].filter(Boolean).join(" · ");
        body.append(name, meta);

        if (d.bio) {
          const bio = document.createElement("p");
          bio.setAttribute("data-testid", "directory-detail-bio");
          bio.textContent = d.bio;
          body.appendChild(bio);
        }

        if (d.arrivalDate || d.departureDate) {
          const dates = document.createElement("div");
          dates.setAttribute("data-testid", "directory-detail-dates");
          dates.textContent = `Arrives ${d.arrivalDate ?? "—"} · Departs ${d.departureDate ?? "—"}`;
          body.appendChild(dates);
        }

        if (d.yearsAttended.length > 0) {
          const years = document.createElement("div");
          years.setAttribute("data-testid", "directory-detail-years");
          for (const y of d.yearsAttended) {
            const badge = document.createElement("span");
            badge.textContent = String(y);
            years.appendChild(badge);
          }
          body.appendChild(years);
        }

        // socialMedia is null when the member hides socials or has none — nothing rendered.
        if (d.socialMedia) {
          const socials = document.createElement("div");
          socials.setAttribute("data-testid", "directory-detail-socials");
          for (const [platform, handle] of Object.entries(d.socialMedia)) {
            if (!handle) continue;
            const url = socialUrl(platform, handle);
            if (url) {
              const a = document.createElement("a");
              a.textContent = platform;
              a.href = url;
              a.target = "_blank";
              a.rel = "noopener noreferrer";
              socials.appendChild(a);
            } else {
              const span = document.createElement("span");
              span.textContent = `${platform}: ${handle}`;
              socials.appendChild(span);
            }
          }
          if (socials.childElementCount > 0) body.appendChild(socials);
        }
      } catch (err) {
        if (seq !== detailSeq) return;
        body.textContent = isEventRequiredError(err)
          ? DIRECTORY_EVENT_REQUIRED
          : "Couldn't load this member — please try again";
      }
    };

    const renderMembers = (members: DirectoryMember[]): void => {
      list.textContent = "";
      if (members.length === 0) {
        list.textContent = "No members to show.";
        return;
      }
      for (const m of members) {
        const card = document.createElement("div");
        card.setAttribute("data-testid", "directory-card");
        // Open the member's detail view (Slice 3).
        card.setAttribute("role", "button");
        card.tabIndex = 0;
        card.addEventListener("click", () => void showDetail(m.id, card));
        card.addEventListener("keydown", (e) => {
          // Ignore auto-repeat so holding Enter/Space opens the detail once.
          if (e.repeat) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void showDetail(m.id, card);
          }
        });
        if (m.photoUrl) {
          const avatar = document.createElement("img");
          avatar.src = m.photoUrl;
          avatar.alt = "";
          card.appendChild(avatar);
        } else {
          const avatar = document.createElement("div");
          avatar.setAttribute("aria-hidden", "true");
          avatar.textContent = (m.displayName.trim()[0] ?? "?").toUpperCase();
          card.appendChild(avatar);
        }
        const name = document.createElement("div");
        name.textContent = m.displayName;
        const meta = document.createElement("div");
        meta.textContent = [m.adminTitle ?? m.role, m.homeCity].filter(Boolean).join(" · ");
        card.append(name, meta);
        if (m.is747) {
          const badge = document.createElement("span");
          badge.textContent = "747";
          card.appendChild(badge);
        }
        list.appendChild(card);
      }
    };

    const SIGN_IN_LABEL = signInBtn.textContent;
    const LOAD_ERROR = "Couldn't load the directory — please try again";

    // A signed-in load failed for a reason a retry can fix: keep the controls as
    // they are and offer a retry that re-reads the current scope and filters.
    const showLoadError = (): void => {
      list.textContent = "";
      const message = document.createElement("p");
      message.textContent = LOAD_ERROR;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.setAttribute("data-testid", "directory-retry");
      retry.textContent = "Try again";
      retry.addEventListener("click", () => void loadDirectory());
      list.append(message, retry);
    };

    // Every directory fetch (the sign-in load, filters, retries and scope changes)
    // runs here. A monotonic sequence drops out-of-order responses: a stale one
    // resolving last, for an old filter or an old event-id/year, must not render.
    // Before sign-in completes the sign-in button is the retry; after, `showLoadError`.
    let loadSeq = 0;
    const loadDirectory = async (): Promise<void> => {
      const seq = ++loadSeq;
      const signedIn = signInBtn.hidden;
      const query = signedIn
        ? { ...this.directoryScope(), search: searchInput.value, attending: attendingCheckbox.checked }
        : this.directoryScope();
      try {
        const members = await getDirectory(campKey, query);
        if (seq !== loadSeq) return;
        signInBtn.hidden = true;
        controls.hidden = false;
        renderMembers(members);
      } catch (err) {
        if (seq !== loadSeq) return;
        if (isEventRequiredError(err)) {
          // Retrying cannot help until the embedder names an event.
          signInBtn.hidden = true;
          controls.hidden = true;
          list.textContent = DIRECTORY_EVENT_REQUIRED;
          return;
        }
        if (!signInBtn.hidden) {
          signInBtn.disabled = false;
          signInBtn.textContent = SIGN_IN_LABEL;
          list.textContent = LOAD_ERROR;
          return;
        }
        showLoadError();
      }
    };

    // A changed event-id/year restarts a pending sign-in load or re-fetches a
    // signed-in directory (closing an open detail). Before sign-in it does nothing.
    this.reloadDirectory = () => {
      const signInPending = !signInBtn.hidden && signInBtn.disabled;
      if (!signInBtn.hidden && !signInPending) return;
      detailSeq++;
      detail.hidden = true;
      list.hidden = false;
      void loadDirectory();
    };

    signInBtn.addEventListener("click", () => {
      if (!campKey) {
        list.textContent = LOAD_ERROR;
        return;
      }
      signInBtn.disabled = true;
      signInBtn.textContent = "Loading…";
      void loadDirectory();
    });

    // Debounce the name search; the attending toggle re-fetches immediately.
    let searchTimer: ReturnType<typeof setTimeout> | undefined;
    searchInput.addEventListener("input", () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => void loadDirectory(), 300);
    });
    attendingCheckbox.addEventListener("change", () => void loadDirectory());

    root.append(signInBtn, controls, list, detail);
    this.shadow.appendChild(root);
  }
}

// A single field in the apply form: bound to a snake_case ApplicationInput key.
const APPLY_FIELDS: ReadonlyArray<{
  name: keyof ApplicationInput;
  label: string;
  type?: string;
  required?: boolean;
  textarea?: boolean;
}> = [
  { name: "first_name", label: "First name", type: "text", required: true },
  { name: "last_name", label: "Last name", type: "text", required: true },
  { name: "email", label: "Email", type: "email", required: true },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "hometown", label: "Where are you from?", type: "text" },
  { name: "about_yourself", label: "Why do you want to join?", textarea: true },
];

class PlayaosApplyElement extends PlayaosElement {
  render(config: OrgConfig): void {
    const root = _widgetContainer("apply", config.theme.fontFamily);

    if (!config.features.apply) {
      root.appendChild(_disabledP());
      this.shadow.appendChild(root);
      return;
    }

    // Anonymous submission — the camp key alone authorizes it (no member sign-in).
    const campKey = this.getAttribute("camp-key") ?? "";
    const form = document.createElement("form");
    form.setAttribute("data-testid", "apply-form");
    // Native constraint validation is disabled so our JS validation runs consistently
    // for both click and Enter submits, with friendly in-widget error messages.
    form.noValidate = true;

    const inputs = new Map<keyof ApplicationInput, HTMLInputElement | HTMLTextAreaElement>();
    for (const field of APPLY_FIELDS) {
      const label = document.createElement("label");
      label.textContent = field.required ? `${field.label} *` : field.label;
      const input = field.textarea ? document.createElement("textarea") : document.createElement("input");
      if (input instanceof HTMLInputElement) input.type = field.type ?? "text";
      input.name = field.name;
      input.setAttribute("data-testid", `apply-${field.name.replace(/_/g, "-")}`);
      if (field.required) input.required = true;
      label.appendChild(input);
      form.appendChild(label);
      inputs.set(field.name, input);
    }

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.setAttribute("data-testid", "apply-submit");
    submitBtn.textContent = "Submit application";
    form.appendChild(submitBtn);

    const result = document.createElement("div");
    result.setAttribute("data-testid", "apply-result");
    result.setAttribute("role", "status");
    result.setAttribute("aria-live", "polite");

    const readField = (name: keyof ApplicationInput) => (inputs.get(name)?.value ?? "").trim();
    // One key per set of answers: a retry with the same answers replays the accepted submit. The
    // server answers a reused key with different answers with 409 submission_conflict, so edited
    // answers after a failed attempt get a fresh key (playa-0i3qp.11.76).
    let submissionId = crypto.randomUUID();
    let lastSentAnswers: string | null = null;

    const handleSubmit = async () => {
      if (submitBtn.disabled) return;
      const firstName = readField("first_name");
      const lastName = readField("last_name");
      const emailInput = inputs.get("email");
      const email = (emailInput?.value ?? "").trim();
      // type="email" gives us format validation via checkValidity(); combine with a
      // non-empty check since an empty non-submitted value can still read as valid.
      if (!campKey) {
        // Missing camp-key is a widget misconfiguration, not a user input error.
        result.textContent = "This form isn't configured correctly (missing camp key).";
        return;
      }
      if (!firstName || !lastName || !email || !emailInput?.checkValidity()) {
        result.textContent = "Please fill in your name and a valid email.";
        return;
      }

      const payload: ApplicationInput = {
        first_name: firstName,
        last_name: lastName,
        email,
      };
      const phone = readField("phone");
      const hometown = readField("hometown");
      const about = readField("about_yourself");
      if (phone) payload.phone = phone;
      if (hometown) payload.hometown = hometown;
      if (about) payload.about_yourself = about;
      // Read referral-code fresh at submit time so a late attribute change isn't stale.
      const referralCode = this.getAttribute("referral-code");
      if (referralCode) payload.referral_code = referralCode;
      // The event applied to (ADR-132): required when the camp has several events in the configured
      // year, where a submit without it answers 409 EVENT_REQUIRED. Read fresh like referral-code.
      const eventId = this.getAttribute("event-id")?.trim();
      if (eventId) payload.event_id = eventId;
      const answers = JSON.stringify(payload);
      if (lastSentAnswers !== null && answers !== lastSentAnswers) submissionId = crypto.randomUUID();
      lastSentAnswers = answers;
      payload.submission_id = submissionId;

      submitBtn.disabled = true;
      const prev = submitBtn.textContent;
      submitBtn.textContent = "Submitting…";
      try {
        await submitApplication(campKey, payload);
        form.hidden = true;
        result.textContent = "Thanks! Your application has been submitted.";
        // Form is now hidden — move focus to the status so it's reliably announced.
        result.tabIndex = -1;
        result.focus();
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 409) {
          // Anonymous submits never 409 for an existing email (playa-0i3qp.11.76); a 409 here is a
          // state change mid-submit, so ask for a retry rather than claim the person already applied.
          result.textContent = "Your application couldn't be submitted. Please refresh and try again.";
        } else if (status === 400) {
          result.textContent = "Please check your details and try again.";
        } else {
          result.textContent = "Couldn't submit your application — please try again.";
        }
        submitBtn.disabled = false;
        submitBtn.textContent = prev;
      }
    };

    // Submit on click and on Enter (native form submit); both prevent default
    // navigation. The disabled guard makes any double-invocation a no-op.
    submitBtn.addEventListener("click", (event) => {
      event.preventDefault();
      void handleSubmit();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void handleSubmit();
    });

    root.appendChild(form);
    root.appendChild(result);
    this.shadow.appendChild(root);
  }
}

// ── Registration (idempotent) ─────────────────────────────────────

const ELEMENTS: Array<[string, CustomElementConstructor]> = [
  ["playaos-dues", PlayaosDuesElement],
  ["playaos-directory", PlayaosDirectoryElement],
  ["playaos-apply", PlayaosApplyElement],
];

for (const [tag, ctor] of ELEMENTS) {
  if (!customElements.get(tag)) {
    customElements.define(tag, ctor);
  }
}
