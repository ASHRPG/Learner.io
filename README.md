# Learner.io — PS 20: Personalised Adaptive Learning Roadmap

A roadmap.sh-style learning path generator with a **weekly tracker**, built for the 4-hour hackathon MVP. Pick a skill, weeks and hours/day — get a realistic week-by-week plan with explained topics, notes, practice tasks and quizzes. Glassmorphism UI.

## Run it
```bash
python3 -m http.server 8000
# open http://localhost:8000
```
No build step, no dependencies. Progress saves automatically in your browser (localStorage).

## Features
- **Roadmap generator** — 7 preloaded curricula (Python, JavaScript, Java, C++, Go, SQL, React) + custom-skill starter path
- **Deterministic scheduling engine** (`app.js`) — topological sort by prerequisites, topics packed into weeks respecting `hours/day × days/week` capacity; large topics split across weeks; hours scale to fit your timeline
- **Level adaptation** — Intermediate/Advanced skip beginner basics
- **Weekly tracker** — study-day checkboxes, actual-hours log, per-week progress bars, week pills, streak counter, milestones
- **Explained topics** — every topic has a plain-English explanation, key points, example code, practice checklist
- **Notes** — per-topic personal notes (saved locally)
- **Practice quizzes** — 3 MCQs per topic with instant feedback, explanations and saved scores
- **Adaptive rescheduling** — "Missed a week?" shifts unfinished work forward, keeping completed progress
- **Print / Save PDF** — clean print stylesheet exports the roadmap
- **Search & filter** — find topics, filter by current/completed/remaining weeks

## Files
| File | Purpose |
|---|---|
| `index.html` | Layout: hero, generator, roadmap, tracker, quiz modal |
| `style.css` | Glassmorphism theme, timeline path, print styles |
| `data.js` | Preloaded curricula + generic custom-skill generator |
| `app.js` | Scheduling engine, progress tracking, quiz & notes logic |

## How the engine works
1. Topics are ordered by prerequisites (topological sort).
2. Weekly capacity = `hoursPerDay × daysPerWeek`.
3. Topic hours are scaled so total planned hours fit `weeks × capacity`.
4. Topics are greedily packed week-by-week; a topic that doesn't fit splits into the next week.
5. Progress % = completed workload ÷ total workload (not just weeks passed).

## Roadmap to full PS 20 spec
The full spec (auth, admin review, Gemini generation, PDF via ReportLab, Django) is documented in `Personalised_Adaptive_Learning_Roadmap_Final_v2.md`. This MVP implements the core learner loop — generate → track → learn → adapt — without the auth/admin/AI layers, per the "don't make it complex" 4-hour scope. Gemini/manual-builder/admin workflows can be layered on top of the same validation + scheduling engine.
