# UX_GUIDELINES.md — Calm Intelligence Design System & UI Guidelines

This document details the user experience philosophy, design system tokens, color budgets, typography, and accessibility standards implemented across the Salvus platform.

---

## 1. Core Philosophy: CALM INTELLIGENCE DURING CHAOS

Disaster interfaces operate under extreme environmental stress:

- **For Citizens:** Experiencing acute danger, panic, low battery, and cognitive overload. Every extra button or cluttered card increases confusion.
- **For Dispatchers:** Managing multiple simultaneous crises over 8-to-12-hour shifts. Visual fatigue and false alarm noise impair life-safety decision-making.

**Guiding Rule:** _When everything is highlighted, nothing is urgent._ Salvus enforces strict visual hierarchy, progressive disclosure, and restrained semantic color budgets.

---

## 2. Citizen UX: Low-Bandwidth Reassurance & Progressive Disclosure

### 2.1 Design Principles:

1. **2-Second Comprehension:** Citizens must understand their current safety tier and advisory level within 2 seconds of landing on `/citizen`.
2. **Large Tactile Targets:** All primary buttons and emergency triggers have minimum tap dimensions of $48\text{px} \times 48\text{px}$ to accommodate shaking or wet hands.
3. **Continuous Reassurance:** During network drops or server reconnects, the interface prominently displays comforting status banners (_"Emergency request remains active in dispatcher queue"_).
4. **Full Width on Laptops:** Pages use the whole screen (limited only above 1760 px). The room beside the main action holds real information: a map, nearby alerts, weather. Phones keep one column and load no extra map.
5. **State-Focused Progressive Disclosure:** Only the single most actionable component is elevated per lifecycle state:

```
[SOS_ACTIVE] ──► Focus: Distress Telemetry + Ticket ID + High-Ground Protocol
[TRIAGING]   ──► Focus: AI Triage In-Progress + Urgency Classification Breakdown
[VERIFIED]   ──► Focus: Central Command Verification Stamp + Dispatcher Identity
[ASSIGNED]   ──► Focus: Allocated Unit Profile + VHF Radio Link + Craft Class
[EN_ROUTE]   ──► Focus: Tactical Rescue Radar + Animated Vessel + Real-Time ETA
[NEARBY]     ──► Focus: Urgent Amber Proximity Beacon ("Wave Torch / Whistle")
[ON_SCENE]   ──► Focus: Arrival Confirmation & Safe Evacuation Handoff Protocol
[RESOLVED]   ──► Focus: Resolution Summary (Response Time) + Shelter Reception Info
```

---

## 3. Authority UX: One List, One Map, One Next Step

### 3.1 Screens

A top bar (a bottom bar on phones) links five screens, each with its own URL. `/authority` is Incidents; the others are `/authority/units`, `/shelters`, `/hazards` and `/team`.

The Incidents screen answers "what needs me first?":

1. **List:** Needs action, In progress, Closed. The most urgent report is on top.
2. **Map:** incidents are round pins, units and shelters are square. The Layers menu turns kinds on and off.
3. **Details:** open only when an incident is selected (`?incident=ID`). They show what happened, where, who is affected and one next step: Review, Send, Track, Resolve.

AI reasoning, unit scores, photos and history sit behind "Show details". A person verifies every report and confirms every unit that is sent.

| Width           | Layout                                         |
| :-------------- | :--------------------------------------------- |
| 1280px and more | List, map, details                             |
| 1024 to 1279px  | List or details, plus the map                  |
| Below 1024px    | List or Map (`?view=map`), details full screen |

### 3.2 Colour

Every colour is a token in `src/index.css`, with a light and a dark value. The theme follows the device until the user picks one.

| Colour  | Use                                                    |
| :------ | :----------------------------------------------------- |
| Neutral | Surfaces, text, closed incidents                       |
| Teal    | The main button, the selected item, units on a mission |
| Red     | Danger to life only                                    |
| Amber   | Needs a person's review, high severity, simulated data |
| Green   | Free units, open shelters, finished actions            |

A colour always comes with a word, and on the map with an icon.

---

## 4. Typography & Layout

- **Font:** Inter. Numbers that change use `tabular-nums`.
- **Size:** 14px or more for text in the main interface, 12px for badges only.
- **Labels:** sentence case. No all-capital labels and no emoji as icons.
- **Boxes:** no card inside a card. Use space or a divider line first.
- **Buttons:** one main (teal) button per step. Its text names the action: "Send unit", not "Confirm".
- **Touch:** controls that are used on a phone are at least 44px high.
- **Every data area has four states:** loading, empty, failed and filled.

---

## 5. Accessibility

1. **Contrast:** 4.5:1 or more for text, in both themes.
2. **Keyboard:** every action works without a mouse. The focus ring shows at once, and dialogs keep the focus inside.
3. **Map:** everything on the map can also be reached from a list.
4. **Live updates:** a new report is announced once with `role="status"`. It never moves the focus or opens by itself.
5. **Windows contrast themes:** the current choice gets an outline, because backgrounds are removed there.
6. **Motion:** only when something changes, and none with `prefers-reduced-motion`.
7. **Dark Reader:** switched off with `darkreader-lock`, because repainted colours lose their meaning.
