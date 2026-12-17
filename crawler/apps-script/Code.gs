/**
 * Crawler — Google Apps Script backend.
 * Receives a report from the Crawler extension and writes it to a titled
 * Google Doc in a "Crawler" folder in your Drive.
 *
 * Setup: Project Settings → Script Properties → add CRAWLER_TOKEN (any long
 * random string; paste the same value into the extension's settings).
 * Then Deploy → New deployment → Web app, Execute as: Me, Who has access: Anyone.
 */

const FOLDER_NAME = 'Crawler';
const MAX_APPENDIX_CHARS = 600000; // Google Docs tops out around 1M characters

function doGet() {
  return json({ ok: true, service: 'crawler' });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const expected = PropertiesService.getScriptProperties().getProperty('CRAWLER_TOKEN');
    if (!expected) return json({ ok: false, error: 'CRAWLER_TOKEN is not set in Script Properties.' });
    if (body.token !== expected) return json({ ok: false, error: 'Wrong shared secret.' });
    if (body.action === 'ping') return json({ ok: true });
    if (body.action === 'create') return json(createDoc(body));
    return json({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  }
}

function createDoc(body) {
  const r = body.report;
  const src = body.source || {};
  const when = new Date(body.crawledAt || Date.now());
  const dateLabel = Utilities.formatDate(when, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const title = (r.title || src.title || 'Untitled source') + ' — Crawler ' + dateLabel;

  const doc = DocumentApp.create(title);
  const b = doc.getBody();
  b.clear();
  const H = DocumentApp.ParagraphHeading;

  b.appendParagraph(r.title || src.title || 'Untitled source').setHeading(H.TITLE);
  const meta = b.appendParagraph('');
  if (src.url) {
    meta.appendText('Source: ');
    meta.appendText(src.url).setLinkUrl(src.url);
    meta.appendText('\n');
  } else if (src.title) {
    meta.appendText('Source: ' + src.title + '\n');
  }
  meta.appendText('Type: ' + (r.source_type || src.kind || '') +
    '   ·   Crawled: ' + Utilities.formatDate(when, Session.getScriptTimeZone(), 'MMM d, yyyy h:mm a') +
    (body.model ? '   ·   Model: ' + body.model : ''));
  meta.editAsText().setFontSize(9).setForegroundColor('#666666');

  if (r.one_line) b.appendParagraph(r.one_line).editAsText().setItalic(true).setFontSize(12);

  if (body.focus) {
    b.appendParagraph('Your question').setHeading(H.HEADING1);
    b.appendParagraph(body.focus).editAsText().setBold(true);
    b.appendParagraph(r.focus_answer || 'The source did not answer this.');
  }

  heading(b, 'Summary');
  String(r.executive_summary || '').split(/\n\s*\n/).forEach(function (p) {
    if (p.trim()) b.appendParagraph(p.trim());
  });

  if (has(r.key_points)) {
    heading(b, 'Key points');
    r.key_points.forEach(function (p) { b.appendListItem(p).setGlyphType(DocumentApp.GlyphType.BULLET); });
  }

  if (has(r.key_facts)) {
    heading(b, 'Key facts & figures');
    const rows = [['Fact', 'Value', 'Where']].concat(r.key_facts.map(function (f) { return [f.label, f.value, f.where]; }));
    const table = b.appendTable(rows);
    const headerRow = table.getRow(0);
    for (let i = 0; i < headerRow.getNumCells(); i++) {
      headerRow.getCell(i).setBackgroundColor('#eef1fb').editAsText().setBold(true);
    }
  }

  if (has(r.sections)) {
    heading(b, 'Section by section');
    r.sections.forEach(function (s) {
      b.appendParagraph(s.heading).setHeading(H.HEADING3);
      b.appendParagraph(s.summary);
    });
  }

  if (has(r.notable_quotes)) {
    heading(b, 'Notable quotes');
    r.notable_quotes.forEach(function (q) {
      const p = b.appendParagraph('“' + q.quote + '”' + (q.where ? '  (' + q.where + ')' : ''));
      p.setIndentStart(24).setIndentFirstLine(24).editAsText().setItalic(true);
    });
  }

  if (has(r.entities)) {
    heading(b, 'People, companies & things mentioned');
    r.entities.forEach(function (en) {
      const li = b.appendListItem('');
      li.appendText(en.name).setBold(true);
      li.appendText(' (' + en.type + ')' + (en.note ? ' — ' + en.note : '')).setBold(false);
      li.setGlyphType(DocumentApp.GlyphType.BULLET);
    });
  }

  if (has(r.open_questions)) {
    heading(b, 'Open questions / follow-ups');
    r.open_questions.forEach(function (q) { b.appendListItem(q).setGlyphType(DocumentApp.GlyphType.BULLET); });
  }

  if (body.fullText) {
    b.appendPageBreak();
    heading(b, 'Appendix: full extracted text');
    let text = String(body.fullText);
    if (text.length > MAX_APPENDIX_CHARS) {
      b.appendParagraph('(The text below stops at ' + MAX_APPENDIX_CHARS.toLocaleString() +
        ' of ' + text.length.toLocaleString() + ' characters; Google Docs cannot hold the whole thing.)')
        .editAsText().setItalic(true);
      text = text.slice(0, MAX_APPENDIX_CHARS);
    }
    b.appendParagraph(text).editAsText().setFontSize(9);
  }

  doc.saveAndClose();
  const file = DriveApp.getFileById(doc.getId());
  file.moveTo(getFolder());
  return { ok: true, id: doc.getId(), url: doc.getUrl(), title: title };
}

function heading(body, text) {
  body.appendParagraph(text).setHeading(DocumentApp.ParagraphHeading.HEADING1);
}

function has(list) {
  return Array.isArray(list) && list.length > 0;
}

function getFolder() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
