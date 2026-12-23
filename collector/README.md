# DVFU LMS collector

This folder contains the browser-side course-material collector.

## Target course

- Course session: `1472957`
- LMS base: `https://lms.dvfu.ru/education/listener/`

## Required behavior

1. Visit the known material IDs in course order.
2. Detect the actual page count for each PDF viewer; do not assume 20 pages.
3. Capture rendered PDF pages and persist them as `Blob` records in IndexedDB.
4. Persist the current material/page and resume state across navigation.
5. Export the collected pages into one combined PDF, with the final export step compatible with mobile Chrome.

## Validation notes

The LMS PDF viewer has been observed to use `input.pdf-controls__value` and `canvas.react-pdf__Page__canvas`. A previous test observed three canvas elements on a material page; this is not evidence that the PDF has three pages. The viewer's actual page-count indicator must be inspected.

A bookmarklet cannot keep executing through a full page navigation. A user-triggered restart on each material page, or a separately installed userscript/extension, is required unless a reliable page-load bootstrap is available.

## Status

Implementation and mobile-browser validation are pending.