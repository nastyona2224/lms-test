# DVFU LMS Collector — Universal

Separate implementation track. The existing macroeconomics collector is preserved unchanged.

## User flow
1. Open the LMS while signed in.
2. Open the course list and select one discipline.
3. Start the collector in that course.
4. Discover sections and material records dynamically.
5. Collect accessible materials by type: original downloadable files, embedded PDFs, text/HTML, assignment prompts and attachments, and video metadata/URLs.
6. Export a manifest, original files, and a combined study PDF.

## Design constraints
- No hard-coded course or material IDs.
- Never bypass authentication, access controls, or DRM.
- Report unknown material types instead of silently skipping them.
- Preserve source order and original filenames where available.
- Use resumable local storage and report quota/storage errors.
- Treat course pages and material pages as separate discovery stages.

## Current stage
discovery.js scans the currently open LMS page and extracts visible course/material links and metadata. It does not yet download all material types.

## Integration limitation
The LMS session is authenticated in the user's browser and cannot be inspected remotely from this repository. DOM/API discovery must be validated on the actual LMS page. Earlier remote-script and long-inline-bookmarklet attempts failed; this implementation is not claimed to be runnable until delivery is validated.
