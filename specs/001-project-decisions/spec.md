# Feature Specification: Project decisions for Tasking Manager managers

**Feature Branch**: `001-project-decisions`

**Created**: 2026-12-23

**Status**: Agreed on 2026-12-23

**Input**: User description: "Use spec kit, anti slop and design to improve this app. Make it strategic for HOT TM project managers to take a decision on their projects."

## Why

A project manager opens the page with one question: what should I do about my project now? Today's page answers a different one: which tasks look suspicious? A blind test on 23 December 2026 showed that it does not answer that one well either. In one project, none of the first 10 suspicious tasks had a visible problem, and 2 of 10 random tasks did.

Managers can really change only a few things: who maps, who validates, what the instructions say, and when the project ends. The page should lead to one of those.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See the next step for my project (Priority: P1)

A manager opens their project. At the top is one suggested next step, the reason in one sentence with real numbers, and what to do. Everything else on the page supports or questions that suggestion.

**Why this priority**: Without it, the page is a report that the manager has to interpret alone.

**Independent Test**: Show the page for five real projects to someone who manages projects. They can say what they would do next without scrolling.

The six possible next steps:

| Next step | Suggested when |
|---|---|
| Get more validators | Mapped tasks wait longer than the limit, or more tasks are mapped than validated for two weeks |
| Improve the instructions or train mappers | Validators describe the same kind of problem in many tasks |
| Answer people | Questions or comments on the project have no reply |
| Find mappers, or stop the project | Nobody has worked on an unfinished project for 30 days |
| Check a sample, then close the project | All tasks are mapped and validated |
| Keep going | None of the above |

**Acceptance Scenarios**:

1. **Given** a project where 59 tasks wait for validation and the oldest has waited 24 days, **When** the manager opens it, **Then** the first thing they read is "Get more validators", with those numbers.
2. **Given** a project where several next steps apply, **When** it opens, **Then** one is on top and the others are listed under it as "Also", in a fixed and explained order.
3. **Given** a finished project, **When** it opens, **Then** the page does not say it is good. It says to check a sample first.
4. **Given** a project that is not fully read yet, **When** it opens, **Then** the page says so and suggests nothing that needs the missing part.

---

### User Story 2 - Decide whether the project can be closed (Priority: P2)

All tasks are validated. The manager checks a small random sample against the imagery, marks each task Fine or Problem, and sees what the result means for the whole project.

**Why this priority**: Closing is the one decision that is hard to undo in practice. Mappers leave and a partner starts using the data.

**Independent Test**: Check a sample of 20 tasks and compare the page's statement with a hand calculation.

**Acceptance Scenarios**:

1. **Given** 20 random tasks checked and 0 problems, **When** the manager looks at the result, **Then** the page says how many tasks in the project could still have a problem, instead of "no problems".
2. **Given** 5 of 20 have a problem, **When** the manager looks at the result, **Then** the page suggests to validate the project again.
3. **Given** two people check the same project, **When** they open the sample, **Then** they see the same tasks.
4. **Given** a finished check, **When** the manager copies it, **Then** they get a short text with date, sample size, result and links that a partner can read.

---

### User Story 3 - See which of my projects needs me first (Priority: P2)

Someone who looks after several projects sees them in one list: name, next step, and the number behind it. The most urgent is on top.

**Why this priority**: Organisation managers and hubs rarely have one project. It also turns today's row of buttons into something useful.

**Independent Test**: Open the list with at least four projects in different states and name the one to open first.

**Acceptance Scenarios**:

1. **Given** four projects, **When** the page opens without a project chosen, **Then** each one shows its next step, and projects that can wait are at the bottom.
2. **Given** a project that could not be updated, **When** the list opens, **Then** it shows how old its information is.

---

### User Story 4 - Know what to teach (Priority: P3)

A manager or trainer sees the two or three most common problems validators describe, with real examples, and can use them for a training or better instructions.

**Why this priority**: It already works and only needs to become shorter and tied to the next step.

**Independent Test**: A trainer can write three points for a mapathon briefing from this part alone.

**Acceptance Scenarios**:

1. **Given** many comments about one kind of problem, **When** the manager reads this part, **Then** it comes first, with the number of tasks and up to three examples.
2. **Given** few or no comments, **When** they read it, **Then** the page says that this is not evidence of good mapping.

---

### Edge Cases

- Sandbox projects: their uploads are practice. The page suggests nothing about closing or quality.
- Very large projects are read in parts. The page shows how far it is.
- A few tasks that cannot be finished, for example because of bad imagery, must not block "close the project" for ever.
- Mapathons create a short peak: hundreds of tasks mapped in one day. One day alone must not trigger a suggestion.
- One person does nearly all validation. The page mentions it as a risk, without the name.
- The Tasking Manager or OSM does not answer. The last good information stays, with its age.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The page MUST show exactly one next step at the top, with its reason in one sentence and the numbers behind it.
- **FR-002**: Every suggestion MUST name something a manager can really do, and link to the place where they do it.
- **FR-003**: The rule behind each suggestion MUST be readable on the page in plain words.
- **FR-004**: The page MUST call its advice a suggestion. It MUST NOT give a grade, score or colour rating to a project.
- **FR-005**: The page MUST show how many tasks wait for validation, how long the oldest has waited, and how many were mapped and validated in the last 14 days.
- **FR-006**: The page MUST estimate how long validation will take at the current pace, and MUST leave the estimate out when there is too little recent work.
- **FR-007**: The random sample MUST be the way to judge quality. The result MUST say what it means for the whole project, including the uncertainty.
- **FR-008**: The list "Tasks to check again" MUST be removed, unless a new rule finds clearly more problems than random tasks in a blind test on at least two projects.
- **FR-009**: Tasks that a validator rejected MUST stay visible until the manager has seen that they were solved.
- **FR-010**: The project list MUST show each project's next step and put the most urgent first.
- **FR-011**: A manager MUST be able to copy a short message for validators, mappers or a partner that fits the next step.
- **FR-012**: No mapper or validator may be named or ranked in suggestions, lists or messages.
- **FR-013**: Alerts for a project MUST tell when its next step changes, not each time a single task looks doubtful.
- **FR-014**: A person MUST be able to check the whole sample on the page, with the imagery and what is drawn in OSM. "Can't tell" MUST be a possible answer and MUST NOT count.
- **FR-015**: The page MUST work on a phone, with a keyboard, and in light and dark mode.

### Key Entities

- **Project**: name, organisation, status, age of the information, tasks in each state.
- **Next step**: one of six, with its reason, numbers, action and rule.
- **Sample**: the random tasks of a project and one person's answers.
- **Training point**: a kind of problem, the number of tasks, examples.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At least 4 of 5 project managers can say within 30 seconds what the page suggests and why.
- **SC-002**: For 10 real projects, a manager agrees with the suggested next step in at least 8.
- **SC-003**: A sample of 20 tasks can be checked in under 30 minutes.
- **SC-004**: The next step and its reason are visible without scrolling, also on a phone.
- **SC-005**: No statement on the page about quality rests on a sign that failed the blind test.

## Assumptions

- The user is a manager in the HOT Tasking Manager, not a developer. English first.
- Limits to start with: 14 days of waiting for validation, 30 days without work, 14 days for the pace. They are written down in one place and easy to change.
- HOT's own guidance is the reference for closing: the project gardening guide of the HOT Quality Control and Assurance Working Group archives projects that are fully mapped and validated and are 12 months old or have outdated instructions or imagery.
- The page only reads public information. It never changes a project.
- The comments page stays as it is.

## Out of scope

- Judging single buildings automatically.
- Comparing organisations, projects or people.
- Changing anything in the Tasking Manager.
