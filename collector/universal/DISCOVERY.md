# Discovery validation

## Scanner behavior
- Reads only the currently open page on lms.dvfu.ru.
- Extracts visible same-origin anchors to course sessions, material pages, and obvious file/attachment URLs.
- Inspects visible React-driven cards for explicit course/material identifiers in their attributes.
- Exports a JSON report containing page URL, capture time, counts, titles, IDs, and destinations.

## Not implemented yet
- Automatic traversal to other pages.
- Download of PDFs, Office documents, or video streams.
- Private API inspection or access-control bypass.
- A validated bookmarklet delivery mechanism.

## Required validation on the authenticated LMS
Run the scanner on the discipline list, a selected course overview/material list, an embedded-PDF material, and a non-PDF material if available. Compare the JSON report with visible LMS content. Final selectors and type-specific handlers must be based on those observations.
