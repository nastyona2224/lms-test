# DVFU LMS Collector — Universal

## Desktop implementation
`extension/` contains a Manifest V3 Chrome extension with a full-page desktop interface. The toolbar action records the currently open LMS tab; the extension then reads visible page DOM and makes ordinary authenticated requests using the browser session. It does not read cookies, passwords, hidden APIs, or protected streams.

The signed-in LMS observed during development is served from `go.teachbase.ru`; `lms.dvfu.ru` is also accepted. Course and player routes are discovered from page links and from the session ID in the selected route. No course or material IDs are configured in the code.

## Implemented behavior
- Discover visible course links and de-duplicate the desktop/mobile copies of a course.
- Traverse same-session course/player pages, collecting visible material links and section headings in discovery order.
- Save HTML/text/assignment page snapshots and download same-origin original attachments when the browser session is authorized.
- Store collection state and each artifact in extension-local storage so a stopped run can resume.
- Capture an embedded PDF viewer as a separate page-by-page operation when its page counter and canvas are accessible.
- Export a ZIP with a JSON manifest and original files, plus a combined image-based PDF containing captured viewer pages and readable material text.
- Experimental local text extraction is implemented for DOCX, PPTX, and XLSX and included in the study PDF when parsing succeeds. The parser has been checked against synthetic fixtures, not representative LMS files. DOC, PPT, and XLS are preserved as originals only.
- Record video URLs without downloading the stream.

## Validation status
The current LMS home page and course overview were inspected in an authenticated browser. Observed routes include `/education/listener/course_sessions/{sessionId}` and `/education/listener/course_player/sessions/{sessionId}`. The direct player route returned a blank page in the inspection browser, so material-page selectors and PDF viewer behavior remain unverified against a live course.

Local smoke tests cover route/type handling, stored and deflated ZIP reading, DOCX/PPTX/XLSX text extraction on synthetic fixtures, and PDF structure. They do not establish that every course page, attachment, Office file, or viewer variant on the LMS is supported.

## Install
See `INSTALL.md` for loading the extension in Chrome. The extension requires access to `go.teachbase.ru` and `lms.dvfu.ru`, `tabs`, `scripting`, local storage, and downloads. It does not request cookie access.
