# Discovery validation

## Observed authenticated LMS structure
- The signed-in UI was served from `https://go.teachbase.ru`; a link in the interface also referenced `lms.dvfu.ru`.
- The home page exposed course links at `/education/listener/course_sessions/{sessionId}` and `/education/listener/course_player/sessions/{sessionId}`. A visible course list also appeared under `/education/listener/assigned_contents/course_sessions/active`.
- A course overview exposed navigation links to its content, discussions, and information routes under `/education/listener/course_sessions/{sessionId}`.
- Duplicate desktop/mobile links point to the same course. Discovery de-duplicates by session ID and prefers the overview route.
- Directly opening the observed course-player route in the inspection browser produced a blank page. No material-specific selector or actual PDF viewer was confirmed on that route.

## Implementation response
The extension accepts both observed LMS origins, inspects visible DOM links, traverses pages that retain the selected course's session ID, and never embeds a preselected ID. It does not call private APIs or read browser cookies. PDF viewer capture is limited to a visible page input and canvas that the page exposes.

## Remaining live validation
Confirm the selected course's material list and section ordering on a working course-player page, then compare the discovered records with visible LMS content. Confirm one embedded PDF and one non-PDF item before making broader format-support claims. Local tests cover only the pure format, archive, and PDF-writing helpers.
