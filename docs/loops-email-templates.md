# Loops Email Templates - Implementation Guide

## Overview
This guide contains all email templates for Waffles & House marketing loops. Each template is organized by category with subject lines and body copy ready to paste into Loops.

---

## ONBOARDING SEQUENCES

### 1. Welcome (Post-Approval)
**Loop Name:** Onboarding - Welcome
**Trigger Event:** `application_approved`
**Trigger Frequency:** One time per contact

**Subject Line:**
```
Welcome to Waffles & House! 🎉
```

**Email Body:**
```
Hi {{firstName}},

🎉 Welcome to Waffles & House! We're so excited to have you as part of the family! This year's Burn is shaping up to be the sweetest one yet, and we can't wait to butter you up with all the fun!

To secure your spot on the roster, please complete the following steps ASAP:

Step 1: Pay Your Dues
Camp dues are sliding scale. This covers power, showers, meals, and our epic camp infrastructure. Don't forget to include the RV/trailer fee if you're bringing one!

Step 2: Join Camp WhatsApp
This is where you'll chat with campmates, share resources, and get all the important details about camping with us this year!

Step 3: Read the Meownual
Our operations guide has everything you need to know about shifts, events, and camp life.

Reminders:
• You are required to work 1 Waffle Shift and 1 Dinner Shift
• Participation in the Waffolympics (Friday) and Strike is mandatory
• Everyone helps leave no trace!

We can't wait to see you in the dust!
See you on the playa! 🌵
```

---

### 2. Join WhatsApp (3 days after approval)
**Loop Step:** Add after Welcome email with 3-day delay
**Step Type:** Send Email → Timer (3 days) → Send Email

**Subject Line:**
```
Join the Waffles & House WhatsApp group!
```

**Email Body:**
```
Hi {{firstName}},

Don't miss out on the camp buzz! Our WhatsApp group is where all the important info, resources, and camp vibes are shared.

👉 Join the group now

This is where you'll find:
• Shift schedules and logistics updates
• Campmate introductions
• Resource sharing (rides, gear, etc.)
• Last-minute announcements
• The fun pre-burn countdown!

See you on the playa! 🌵
```

---

### 3. Read the Meownual (7 days after approval)
**Loop Step:** Add after WhatsApp email with 4-day delay (total 7 days from approval)

**Subject Line:**
```
Everything you need to know: The Meownual 📖
```

**Email Body:**
```
Hi {{firstName}},

Your success at Waffles & House starts with the Meownual—our comprehensive operations guide. It covers everything from shift expectations to camp logistics.

📖 Read the Meownual

Key sections to review:
• Shift rotations and roles (Waffle Shifts, Dinner Shifts, etc.)
• Waffolympics (Friday) - mandatory participation
• Strike (Sunday/Monday) - mandatory participation
• Camp infrastructure and amenities
• Leave No Trace principles
• Emergency procedures

Pro tip: Bookmark it and reference it often!

We can't wait to see you in the dust!
See you on the playa! 🌵
```

---

### 4. Set Travel Dates (14 days after approval)
**Loop Step:** Add after Meownual email with 7-day delay (total 14 days from approval)

**Subject Line:**
```
Help us plan: Confirm your arrival and departure dates
```

**Email Body:**
```
Hi {{firstName}},

We need one more piece of info from you: your arrival and departure dates for Burning Man {{year}}.

📅 Update your travel dates

Knowing when everyone arrives and leaves helps us:
• Schedule your shifts appropriately
• Plan meals and camp logistics
• Coordinate camp activities
• Ensure camp coverage throughout the event

If you're still figuring out your plans, no worries—just update when you can. We can adjust shifts as needed!

See you on the playa! 🌵
```

---

## RETENTION / PAYMENT REMINDER SEQUENCES

### 5. Dues Reminder - Gentle
**Loop Name:** Retention - Dues Gentle Reminder
**Trigger:** When `hasPaidBaseDues = false` AND `attending = true` (approved members)
**Trigger Frequency:** One time per contact

**Subject Line:**
```
Payment reminder: ${{amountOwed}} due {{dueDate}}
```

**Email Body:**
```
Hi {{firstName}},

We wanted to give you a friendly reminder that your Waffles & House camp dues are coming up!

💰 Amount Due: ${{amountOwed}}
📅 Due Date: {{dueDate}}

Your dues help us provide:
• Power and infrastructure
• Meals and water
• Showers and facilities
• Our epic camp experience

📱 Pay your dues now

If you've already made a payment, thank you! Payments can take a few days to process.

Questions? Just reply to this email.

See you on the playa! 🌵
```

---

### 6. Dues Reminder - Firm
**Loop Step:** Add 14 days after gentle reminder with 14-day delay

**Subject Line:**
```
Reminder: {{amountOwed}} payment due for Waffles & House
```

**Email Body:**
```
Hi {{firstName}},

Your Waffles & House dues payment is now overdue. We need to hear from you to confirm your spot.

💰 Amount Due: ${{amountOwed}}
📅 Original Due Date: {{dueDate}}

To maintain your camp spot, please submit payment as soon as possible:

📱 Pay Now

If there's an issue or you need to discuss payment options, please let us know right away.

See you on the playa! 🌵
```

---

### 7. Dues Reminder - Final
**Loop Step:** Add 14 days after firm reminder with 14-day delay

**Subject Line:**
```
Final notice: {{amountOwed}} payment required to secure your spot
```

**Email Body:**
```
Hi {{firstName}},

This is your final reminder regarding your Waffles & House camp dues.

💰 Amount Due: ${{amountOwed}}
📅 Original Due Date: {{dueDate}}

Your camp spot depends on receiving payment. If we don't hear from you soon, we may need to open your spot to someone else.

📱 Pay Now

If there's an issue or you need to work something out, please contact us immediately. We want to have you at camp!

See you on the playa! 🌵
```

---

## COUNTDOWN SEQUENCES

### 8. Burn Countdown - 30 Days
**Loop Name:** Retention - Burn Countdown 30d
**Trigger:** Date-based (30 days before Burn start date)
**Trigger Frequency:** One time per contact (attending members)

**Subject Line:**
```
🔥 30 days until the Burn! Get ready.
```

**Email Body:**
```
Hi {{firstName}},

The countdown is real! Burning Man starts in 30 days, and Waffles & House is ready to make it the best year yet.

🎉 Here's what to do now:

□ Confirm your gear and check the essentials list
□ Review your shift schedule
□ Connect with campmates in our WhatsApp group
□ Plan your transportation and rides
□ Check out the PlayaOS marketplace for last-minute supplies
□ Review the Meownual one more time

The energy is building. See you on the playa soon!

🌵
```

---

### 9. Burn Countdown - 14 Days
**Loop Step:** Add 16 days after 30-day countdown with 16-day delay

**Subject Line:**
```
🔥 14 days until Burning Man! Final prep.
```

**Email Body:**
```
Hi {{firstName}},

Two weeks out! Time to finalize everything.

✅ Final checklist:
□ Gear packed and ready
□ Shift schedule confirmed
□ Transportation arranged
□ Essentials gathered
□ Camping spot confirmed with the camp

Everything you need to know is in the Meownual. Questions? Hit up the WhatsApp group!

We can't wait to see you!

🌵
```

---

### 10. Burn Countdown - 7 Days
**Loop Step:** Add 7 days after 14-day countdown

**Subject Line:**
```
🔥 1 week until the Burn! We're getting close.
```

**Email Body:**
```
Hi {{firstName}},

Seven days! The dust is calling.

🏕️ Last-minute reminders:
• Double-check the weather forecast
• Remember to bring extra water and sunscreen
• Charge all your devices
• Confirm your ride details
• Let the camp know if anything has changed

See the WhatsApp group for final logistics and meetup details.

We're so ready for this!

🌵
```

---

### 11. Burn Countdown - 1 Day
**Loop Step:** Add 6 days after 7-day countdown

**Subject Line:**
```
🔥 Tomorrow! See you on the playa!
```

**Email Body:**
```
Hi {{firstName}},

It's tomorrow! The Burn is finally here.

🎉 Final details:
• Check the WhatsApp group for last-minute updates
• Confirm your ride and departure time
• Pack anything you might have forgotten
• Get some good sleep!

We'll see you at camp. Get ready for an incredible week!

See you in the dust!
🌵
```

---

## IMPLEMENTATION STEPS IN LOOPS

### How to Create Each Loop:

1. **Create Loop**
   - Go to Loops → New Loop
   - Name: (use names provided above)
   - Trigger: Event received (custom event name provided above)

2. **Add Event Trigger**
   - Select "Event received"
   - Enter custom event: (as specified for each template)
   - Set "Trigger frequency" to "One time"

3. **Add Email Steps**
   - Click "+" after trigger
   - Select "Send email"
   - Click "New email"
   - Copy subject line and body from this guide
   - Paste into Loops editor
   - Click "Return to builder"

4. **Add Delays Between Emails**
   - Click "+" after each email
   - Select "Timer"
   - Set number of days
   - Click outside to confirm

5. **Name and Save**
   - Click "Untitled Loop" at top
   - Name your loop
   - Click "Start" to activate

### Event Names to Use in Your Web App:
- `application_approved` - When applicant is approved
- `payment_overdue` - When payment is due
- `burn_countdown_30` - 30 days before Burn
- `burn_countdown_14` - 14 days before Burn
- `burn_countdown_7` - 7 days before Burn
- `burn_countdown_1` - 1 day before Burn

---

## Integration with Your Web App

From your codebase, you'll need to send these events to Loops. The basic pattern is:

```javascript
// Example: Sending application_approved event
await loops.sendEvent({
  email: member.email,
  event: 'application_approved',
  data: {
    firstName: member.firstName,
    amountOwed: dues.amount,
    dueDate: dues.dueDate
  }
});
```

---

## Tips for Success

1. **Test before launching** - Create one loop completely, test it, then use it as a template for others
2. **Use consistent event names** - Make sure your web app sends the exact event names defined here
3. **Segment your audience** - Use Loops' audience filters to target specific groups if needed
4. **Track performance** - Monitor open rates, click rates, and unsubscribe rates
5. **Update as needed** - You can edit loop emails without restarting the loop

---

## Next Steps

1. Copy this guide and keep it handy
2. Create loops one at a time, testing each
3. Once working, set up event sending from your web app
4. Monitor performance and optimize

Good luck with your Loops setup! 🎉
