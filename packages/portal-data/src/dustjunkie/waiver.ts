/**
 * DustJunkie's rental agreement + liability waiver, mirrored verbatim from the
 * DustJunkie booking app so a member accepts the exact same legal terms our
 * server-side `submit-reservation-request` call attests to (see
 * {@link ./reservation.ts}). DustJunkie no longer exposes a hosted checkout, so
 * the caller presents this agreement and forwards the member's acceptance to
 * DustJunkie with the request. DustJunkie remains the system of record for the
 * reservation; PlayaOS persists only a consent-audit row, not the request
 * (ADR-091, amending ADR-088 §7).
 *
 * Keep the text + version in lockstep with DustJunkie. Their app currently
 * hardcodes `waiver_version: "2026-v1"`; when they rotate it, update
 * DEFAULT_WAIVER_VERSION (or set DUSTJUNKIE_WAIVER_VERSION) AND replace the text
 * below so the consent DustJunkie records matches what the member actually saw.
 *
 * `dustjunkie/consent.ts` hashes this text at submit time (ADR-091) so a later
 * dispute can verify which version a member's stored consent row corresponds to.
 */

/** DustJunkie's current waiver version. Env override lets us track a rotation without a deploy. */
const DEFAULT_WAIVER_VERSION = "2026-v1";

// `||` (not `??`) so a blank/whitespace override (e.g. misconfigured in Vercel)
// falls back to the default instead of sending an empty waiver_version.
export const dustjunkieWaiverVersion = (): string =>
  process.env.DUSTJUNKIE_WAIVER_VERSION?.trim() || DEFAULT_WAIVER_VERSION;

/**
 * The three acceptance checkboxes DustJunkie's own booking page requires. Every
 * box must be checked to submit; together they set `agreement_checkboxes_confirmed`.
 * Order + wording mirror DustJunkie so consent is faithful.
 */
export const DUSTJUNKIE_WAIVER_CHECKBOXES: readonly string[] = [
  "I have read and agree to the Rental Agreement.",
  "I understand and accept the Liability Waiver, including the assumption of risk and release of liability provisions.",
  "I confirm that I am 18 years of age or older.",
] as const;

/** Full rental agreement + waiver text, verbatim from DustJunkie's booking app. */
export const DUSTJUNKIE_WAIVER_TEXT = `BICYCLE RENTAL AGREEMENT & LIABILITY WAIVER
Dust Junkie LLC

This Rental Agreement and Liability Waiver ("Agreement") is entered into between Dust Junkie LLC ("Company") and the person completing this rental reservation ("Renter"). By accepting this Agreement, Renter acknowledges reading, understanding, and agreeing to all terms.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. RENTAL PERIOD & EQUIPMENT
Renter agrees to rent the bicycle(s) selected during the reservation request for the duration of Black Rock City 2026 (Burning Man). The rental agreement and Renter's responsibility commence as soon as the bicycle(s) are picked up from our warehouse, whether picked up by the Renter directly or by a transport company on the Renter's behalf. The rental period ends upon return to Dust Junkie Bikes staff at the designated return location. Renter accepts full responsibility for the equipment from the moment of pickup until it is officially returned and inspected by Company staff.

2. RENTER RESPONSIBILITIES
Renter agrees to:
  a) Use the bicycle only for lawful purposes and in a safe, reasonable manner consistent with the conditions of Black Rock City.
  b) Not sublet, lend, transfer, sell, or otherwise allow any other person to use the rented bicycle without prior written consent from the Company.
  c) Not modify, alter, disassemble, or attempt to repair the bicycle without Company authorization.
  d) Return the bicycle in the same condition as received, accounting for reasonable wear. "Reasonable wear" means minor scuffs from normal use. It does not include bent frames, cracked components, flat tires from neglect, damage from crashes, or damage from exposure to water, chemicals, or fire.
  e) Immediately report any damage, theft, mechanical failure, or accident to Dust Junkie staff. Failure to report damage promptly may result in the Renter being held liable for additional costs.
  f) Keep the bicycle locked and secured when not in use. Dust Junkie provides a lock with each rental. Loss due to leaving a bike unsecured is the Renter's responsibility.
  g) Comply with all applicable rules, guidelines, and regulations of Black Rock City and Burning Man Project.

3. SECURITY DEPOSIT
A refundable security deposit may be required and will be finalized after the reservation request is reviewed and the rental is confirmed with Company staff. The full deposit will be returned after the bicycle is inspected and found to be in satisfactory condition upon return. Deductions may be made for:
  - Damage beyond normal wear and tear
  - Missing accessories (lock, lights, basket, charger, or other included items)
  - Excessive cleaning requirements (e.g., submersion in mud or water)
  - Loss or theft of the bicycle

The Company will provide a written explanation of any deposit deductions within 14 business days of the event's end.

4. DAMAGE, LOSS & THEFT
Renter accepts full financial responsibility for any damage to or loss of the rented bicycle(s) and all included accessories during the rental period. In the event of loss or theft, Renter agrees to pay the full replacement cost of the bicycle and all associated equipment. Replacement cost for e-bikes ranges from $1,200–$3,500; pedal bikes range from $300–$600. These values are determined solely by the Company based on current market rates and condition.

In the event of damage requiring repair, Renter agrees to pay all actual repair costs above and beyond what is covered by the security deposit.

5. CONDITION OF EQUIPMENT
Renter acknowledges that the bicycle will be made available in good working order and has been inspected prior to rental. Renter agrees to inspect the bicycle at the time of pickup from our warehouse and notify the Company immediately of any pre-existing damage or defects. Failure to report pre-existing issues at time of pickup constitutes acceptance of the bicycle in the described condition.

6. ELECTRIC BIKES — SPECIAL TERMS
For rentals of electric bicycles (e-bikes), Renter additionally agrees to:
  a) Charge the bicycle only using the Company-provided charger and only in approved charging conditions.
  b) Not submerge, expose to heavy rain, or leave the bike in standing water. Water damage to the electrical system is not covered and is the Renter's full financial responsibility.
  c) Not attempt to modify, tamper with, or bypass any electrical component, battery management system, or throttle mechanism.
  d) Return the battery and charger along with the bicycle. Loss of the battery or charger will result in a charge of up to $400 per unit.

7. ASSUMPTION OF RISK
Renter acknowledges and understands that cycling, including riding at Black Rock City, involves significant inherent risks. These risks include but are not limited to: falls, collisions with other riders or objects, mechanical failures, rough terrain, dust storms (whiteouts), low visibility, extreme heat, fatigue, and the actions of other participants. Renter voluntarily and knowingly assumes ALL such risks, whether foreseeable or unforeseeable.

8. RELEASE OF LIABILITY
TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, RENTER HEREBY RELEASES, WAIVES, DISCHARGES, AND COVENANTS NOT TO SUE DUST JUNKIE LLC, ITS MEMBERS, MANAGERS, OFFICERS, EMPLOYEES, VOLUNTEERS, CONTRACTORS, AND AGENTS (COLLECTIVELY "RELEASED PARTIES") FROM ANY AND ALL LIABILITY, CLAIMS, DEMANDS, ACTIONS, OR CAUSES OF ACTION WHATSOEVER ARISING OUT OF OR RELATED TO ANY LOSS, DAMAGE, INJURY, OR DEATH THAT MAY BE SUSTAINED BY RENTER OR TO ANY PROPERTY BELONGING TO RENTER, WHETHER CAUSED BY THE NEGLIGENCE OF THE RELEASED PARTIES OR OTHERWISE, WHILE PARTICIPATING IN THE RENTAL OR WHILE ON OR NEAR THE PREMISES WHERE THE RENTAL EQUIPMENT IS DELIVERED, USED, OR RETURNED.

9. INDEMNIFICATION
Renter agrees to indemnify, defend, and hold harmless the Released Parties from and against any and all claims, damages, losses, costs, and expenses (including reasonable attorney's fees) arising out of or resulting from: (a) Renter's use of the rented equipment; (b) Renter's breach of this Agreement; or (c) any injury or damage caused by Renter or the rented equipment to any third party.

10. MEDICAL AUTHORIZATION
In the event of an emergency, Renter authorizes the Company to seek emergency medical treatment on Renter's behalf if Renter is incapacitated. Renter accepts full financial responsibility for any such medical care.

11. PHOTO & MEDIA RELEASE
Renter grants Dust Junkie LLC a non-exclusive, royalty-free license to use any photographs or video taken of Renter using the rented equipment for marketing, social media, or promotional purposes, unless Renter expressly opts out in writing prior to the event.

12. DISPUTE RESOLUTION
Any dispute arising under this Agreement shall first be addressed through good-faith negotiation. If unresolved, disputes shall be submitted to binding arbitration in the state where the Company is registered, in accordance with applicable arbitration rules. Each party shall bear their own attorney's fees.

13. SEVERABILITY
If any provision of this Agreement is found to be unenforceable or invalid, the remaining provisions shall continue in full force and effect.

14. ENTIRE AGREEMENT
This Agreement constitutes the entire understanding between the parties regarding the rental of equipment and supersedes any prior representations or agreements, oral or written.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

BY CHECKING THE BOXES BELOW AND SUBMITTING A RESERVATION REQUEST, RENTER REPRESENTS THAT THEY HAVE READ THIS ENTIRE AGREEMENT, UNDERSTAND ITS CONTENTS, AND AGREE TO BE LEGALLY BOUND BY ALL OF ITS TERMS AND CONDITIONS.`;
